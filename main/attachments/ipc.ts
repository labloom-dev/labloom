import { basename } from "node:path";
import { dialog, type BrowserWindow } from "electron";
import { TransformStream, type WritableStreamDefaultWriter } from "node:stream/web";
import typia from "typia";
import { attachmentProgress, attachmentsChannels, type AttachmentsAPI } from "../../shared/attachments/ipc";
import { validUUID } from "../../shared/attrs/values";
import { type MediaFile } from "../../shared/content/media";
import { LabloomError, toFailureInfo } from "../../shared/failure";
import { queueOperation } from "../operations";
import { invalid, register, route, type Routes } from "../ipc";
import { t } from "../ui/i18n";
import { selectPDF } from "../ui/fileDialogs";
import * as workspace from "../workspaceState";
import { extensionsFor } from "./metadata";
import * as service from "./service";

export function registerAttachmentIPCs(window: BrowserWindow): void {
    type Args<K extends keyof AttachmentsAPI> = Parameters<AttachmentsAPI[K]>;
    type Operation = ReturnType<typeof queueOperation>;
    type Reporter = { progress(bytes: number, total?: number): void; writing(): void };
    type Upload = { writer: WritableStreamDefaultWriter<Uint8Array>; result: Promise<MediaFile>; report: (bytes: number) => void };
    const tasks = new Map<string, { cancel: AbortController; upload?: Upload; operation?: Operation }>();
    function start(id: string): AbortController {
        if (!validUUID(id) || tasks.has(id)) throw new LabloomError({ kind: "invalid-argument" });
        const cancel = new AbortController();
        tasks.set(id, { cancel });
        return cancel;
    }
    function cancelTransfer(id: string): void {
        const task = tasks.get(id);
        task?.operation?.cancel();
        task?.cancel.abort(new LabloomError({ kind: "attachment-transfer-ended" }));
        if (task?.upload) tasks.delete(id);
    }
    window.webContents.once("destroyed", () => {
        for (const id of tasks.keys()) cancelTransfer(id);
    });
    function reporter(id: string, operation?: Operation): Reporter {
        let last = -Infinity, bytes = 0, total: number | undefined;
        function send(writing = false): void {
            const now = performance.now();
            if (!writing && now - last < 80 && bytes !== total || window.isDestroyed()) return;
            last = now;
            window.webContents.send(attachmentProgress, { id, bytes, total, ...(writing ? { writing } : {}) });
        }
        return {
            progress: (value, length) => {
                bytes = value;
                total = length;
                operation?.progress(bytes, total);
                send();
            },
            writing: () => {
                operation?.writing();
                send(true);
            }
        };
    }
    async function track<T>(id: string, kind: "attachmentImport" | "attachmentDownload", name: string, registered: boolean,
        action: (signal: AbortSignal, reporter: Reporter) => Promise<T>): Promise<T> {
        const cancel = start(id);
        const operation = registered ? undefined : queueOperation(kind, name);
        const signal = operation ? AbortSignal.any([cancel.signal, operation.signal]) : cancel.signal;
        tasks.set(id, { cancel, operation });
        operation?.start();
        try {
            const result = await action(signal, reporter(id, operation));
            operation?.complete();
            return result;
        }
        catch (error) {
            if (signal.aborted) operation?.cancel();
            else operation?.fail(toFailureInfo(error));
            throw error;
        }
        finally {
            tasks.delete(id);
        }
    }
    function upload(id: string): Upload {
        const entry = tasks.get(id)?.upload;
        if (!entry) throw new LabloomError({ kind: "attachment-transfer-ended" });
        return entry;
    }
    const routes: Routes<AttachmentsAPI> = {
        available: route(typia.createAssert<Args<"available">>(invalid), service.available),
        saveAs: route(typia.createAssert<Args<"saveAs">>(invalid), id => service.saveAs(id, async name => {
            const result = await dialog.showSaveDialog(window, { defaultPath: name });
            return result.canceled ? undefined : result.filePath;
        })),
        choose: route(typia.createAssert<Args<"choose">>(invalid), async (...[kind, multiple = true]) => {
            if (kind === "pdf") return selectPDF(window);
            const result = await dialog.showOpenDialog(window, { properties: multiple ? ["openFile", "multiSelections"] : ["openFile"],
                ...(kind === "file" ? {} : { filters: [{ name: t(kind === "image" ? "dialog.imageFilter" : "dialog.videoFilter"), extensions: extensionsFor(kind) }] }) });
            return result.canceled ? [] : result.filePaths;
        }),
        stagePaths: route(typia.createAssert<Args<"stagePaths">>(invalid), (paths, pdfOnly, atomic?: boolean, requestId?: string, pageId?: string) =>
            requestId ? track(requestId, "attachmentImport", "", true, (signal, report) =>
                service.stagePaths(paths, pdfOnly, atomic, { ...report, signal, pageId })) : service.stagePaths(paths, pdfOnly, atomic, { pageId })),
        importPath: route(typia.createAssert<Args<"importPath">>(invalid), (...[id, path, source, registered = false]) =>
            track(id, "attachmentImport", source?.originalName ?? basename(path), registered, (signal, report) =>
                service.importPath(path, { ...report, source, signal }))),
        downloadImage: route(typia.createAssert<Args<"downloadImage">>(invalid), (...[id, url, registered = false]) =>
            track(id, "attachmentDownload", url, registered, async (signal, report) => {
                const file = await service.downloadFile(url, { ...report, expectedType: "image/*", signal });
                if (!file) throw new LabloomError({ kind: "attachment-transfer-ended" });
                return file;
            })),
        uploadStart: route(typia.createAssert<Args<"uploadStart">>(invalid), (...[id, name, type, total, registered = false]) => {
            const session = workspace.requireWorkspace(), cancel = start(id);
            const operation = registered ? undefined : queueOperation("attachmentImport", name);
            const signal = AbortSignal.any([session.controller.signal, cancel.signal, ...(operation ? [operation.signal] : [])]);
            const meter = reporter(id, operation);
            operation?.start();
            const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
            const writer = writable.getWriter();
            const abort = (): void => {
                void writer.abort(signal.reason).catch(() => {});
                tasks.delete(id);
            };
            try {
                let bytes = 0;
                const result = service.importImage(name, type, readable, signal, meter.writing).then(file => {
                    operation?.complete();
                    return file;
                });
                tasks.set(id, { cancel, operation, upload: { writer, result, report: size => meter.progress(bytes += size, total) } });
                signal.addEventListener("abort", abort, { once: true });
                void result.catch(error => {
                    if (signal.aborted) operation?.cancel();
                    else operation?.fail(toFailureInfo(error));
                    return writer.abort(error).catch(() => {});
                }).finally(() => signal.removeEventListener("abort", abort));
            }
            catch (error) {
                operation?.fail(toFailureInfo(error));
                tasks.delete(id);
                throw error;
            }
        }),
        uploadChunk: route(typia.createAssert<Args<"uploadChunk">>(invalid), async (id, bytes) => {
            const task = upload(id);
            await task.writer.write(bytes);
            task.report(bytes.length);
        }),
        uploadFinish: route(typia.createAssert<Args<"uploadFinish">>(invalid), async id => {
            const { writer, result } = upload(id);
            try {
                await writer.close().catch(() => {});
                return await result;
            }
            finally {
                tasks.delete(id);
            }
        }),
        cancelTransfer: route(typia.createAssert<Args<"cancelTransfer">>(invalid), cancelTransfer),
        releaseHandoffs: route(typia.createAssert<Args<"releaseHandoffs">>(invalid), service.releaseHandoffs)
    };
    register(window.webContents, attachmentsChannels, routes);
}