import { randomUUID } from "node:crypto";
import { lstat } from "node:fs/promises";
import { basename, join } from "node:path";
import { toFailureInfo } from "../../shared/failure";
import { workspaceHistory } from "../../shared/history/ipc";
import { type OperationHandle } from "../../shared/operations";
import { type ExportResult, type PackageImportResult, type PackagePreview, type PackageSelection } from "../../shared/pagePackage/ipc";
import { type PackageFile } from "../../shared/pagePackage/types";
import { type AttachmentProblem } from "../../shared/workspace/backup";
import { holdFileCleanup } from "../attachments/service";
import { queueOperation } from "../operations";
import { isCurrent, requireWorkspace, requireWritableWorkspace, type WorkspaceState } from "../workspaceState";
import { readArchive, writeArchive } from "./archive";
import { planImport, writeImport } from "./import";
import { readingCopies } from "./markdown";
import { snapshot } from "./selection";

export { range } from "./selection";

export async function save(path: string, input: PackageSelection, readingOnly: boolean, appVersion: string): Promise<ExportResult> {
    const session = requireWorkspace(), release = holdFileCleanup(session.db);
    const operation = queueOperation("packageExport", basename(path));
    operation.start();
    try {
        const { file, files, uses, results } = snapshot(input, appVersion);
        const missing: AttachmentProblem[] = [];
        for (const attachment of file.data.attachments) {
            operation.signal.throwIfAborted();
            const entry = await lstat(files.get(attachment.id)!).catch((error: NodeJS.ErrnoException) => {
                if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
                return undefined;
            });
            if (!entry?.isFile() || entry.size !== attachment.size) {
                files.delete(attachment.id);
                const pages = uses.get(attachment.id)!.map(({ id, title }) => ({ id, title }));
                missing.push({ name: attachment.originalName, pages });
            }
        }
        if (operation.signal.aborted || !isCurrent(session)) return { status: "cancelled" };
        if (missing.length && !readingOnly) {
            operation.dismiss();
            return { status: "missing", missing };
        }
        file.manifest.restorable = !readingOnly;
        await writeArchive(path, file, readingCopies(file, results, files), files, operation);
        operation.complete();
        return { status: "saved" };
    }
    catch (error) {
        if (operation.signal.aborted || !isCurrent(session)) return { status: "cancelled" };
        operation.fail(toFailureInfo(error));
        throw error;
    }
    finally {
        release();
    }
}

type Pending = {
    file: PackageFile;
    name: string;
    paths: Map<string, string>;
    discard: () => Promise<void>;
    session: WorkspaceState;
    operation: OperationHandle;
    token: string;
    mapping: string;
    onAbort?: () => void;
    cleanup?: Promise<void>;
};
const pending = new Map<string, Pending>();

function preview(item: Pending, plan: ReturnType<typeof planImport>): PackagePreview {
    pending.delete(item.token);
    item.token = randomUUID();
    item.mapping = plan.token;
    pending.set(item.token, item);
    const { file: { manifest, data } } = item;
    return {
        status: "preview", token: item.token, name: item.name, exportedAt: manifest.exportedAt,
        pages: data.pages.map(({ id, title }) => ({ id, title })), attachments: data.attachments.length,
        size: data.attachments.reduce((n, file) => n + file.size, 0), added: plan.added,
        external: manifest.external, reminders: data.reminders.length
    };
}

function release(item: Pending): Promise<void> {
    pending.delete(item.token);
    if (item.onAbort) item.operation.signal.removeEventListener("abort", item.onAbort);
    return item.cleanup ??= item.discard().catch(error => {
        console.error("Could not remove staged page package files", error);
    });
}

export async function open(path: string): Promise<PackageImportResult> {
    const session = requireWritableWorkspace(), name = basename(path);
    const operation = queueOperation("packageImport", name);
    operation.start();
    let staged: Pending | undefined;
    try {
        const result = await readArchive(path, join(session.info.path, "attachments"), operation);
        if ("errors" in result) {
            if (operation.signal.aborted || !isCurrent(session)) return { status: "cancelled" };
            operation.fail(result.errors[0] ?? { kind: "invalid-argument" });
            return { status: "invalid", errors: result.errors };
        }
        const item: Pending = { ...result, session, name, operation, token: "", mapping: "" };
        staged = item;
        if (operation.signal.aborted || !isCurrent(session)) {
            await release(item);
            return { status: "cancelled" };
        }
        const plan = planImport(item.file);
        item.onAbort = (): void => {
            void release(item);
        };
        operation.signal.addEventListener("abort", item.onAbort, { once: true });
        return preview(item, plan);
    }
    catch (error) {
        if (staged) await release(staged);
        if (operation.signal.aborted || !isCurrent(session)) return { status: "cancelled" };
        const failure = toFailureInfo(error);
        operation.fail(failure);
        return { status: "invalid", errors: [failure] };
    }
}

export async function discard(token: string): Promise<void> {
    const item = pending.get(token);
    if (!item) return;
    item.operation.cancel();
    await release(item);
}

export function confirm(token: string): PackageImportResult {
    const item = pending.get(token);
    if (!item || !isCurrent(item.session) || item.operation.signal.aborted) {
        if (item) void discard(token);
        return { status: "cancelled" };
    }
    try {
        const plan = planImport(item.file);
        if (plan.token !== item.mapping) return preview(item, plan);
        item.operation.writing();
        const result = writeImport(item.file, item.paths, workspaceHistory);
        item.operation.complete(result.roots.length === 1 ? result.roots[0] : undefined);
        return { status: "imported", ...result };
    }
    catch (error) {
        const failure = toFailureInfo(error);
        item.operation.fail(failure);
        return { status: "invalid", errors: [failure] };
    }
    finally {
        if (item.token === token) void release(item);
    }
}