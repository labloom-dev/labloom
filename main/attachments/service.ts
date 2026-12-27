import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, lstatSync, readdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import { lstat, open, realpath, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { validUUID } from "../../shared/attrs/values";
import { type AttachmentBatch } from "../../shared/attachments/ipc";
import { type MediaFile } from "../../shared/content/media";
import { LabloomError, toFailureInfo } from "../../shared/failure";
import * as events from "../knowledge/events";
import { queueOperation } from "../operations";
import { statement } from "../knowledge/records";
import { type WorkspaceDatabase } from "../storage/database";
import { attachmentPath } from "../storage/files";
import { attachments } from "../storage/tables";
import * as workspace from "../workspaceState";
import * as transfer from "./download";
import * as metadata from "./metadata";
import { omit } from "../../shared/utils/omit";

type StoredAttachment = typeof attachments.$inferSelect;
export function storedAttachment(id: string): StoredAttachment | undefined {
    return statement(`SELECT id, stored_name AS storedName, original_name AS originalName, media_type AS mediaType, size
        FROM attachments WHERE id=?`).get(id) as StoredAttachment | undefined;
}

export async function available(id: string): Promise<boolean> {
    if (!workspace.ready() || !validUUID(id)) return false;
    const session = workspace.requireWorkspace(), file = storedAttachment(id);
    if (!file) return false;
    const stat = await lstat(attachmentPath(session.info.path, file.storedName)).catch(() => null);
    return workspace.isCurrent(session) && !!stat?.isFile() && stat.size === file.size;
}

export async function saveAs(id: string, select: (name: string) => Promise<string | undefined>): Promise<void> {
    const session = workspace.requireWorkspace(), file = validUUID(id) && storedAttachment(id);
    if (!file || !await available(id)) throw new LabloomError({ kind: "attachment-missing" });
    if (!workspace.isCurrent(session)) return;
    const destination = await select(file.originalName);
    if (!destination || !workspace.isCurrent(session)) return;
    const mediaDirectory = await realpath(join(session.info.path, "attachments"));
    const directory = await realpath(dirname(destination)), within = relative(mediaDirectory, directory);
    if (!within || !isAbsolute(within) && within !== ".." && !within.startsWith(".." + sep)) throw new LabloomError({ kind: "attachment-save-directory" });
    const temporary = join(directory, ".labloom-save-" + randomUUID() + ".part");
    const operation = queueOperation("attachmentDownload", file.originalName);
    const signal = AbortSignal.any([session.controller.signal, operation.signal]);
    operation.start();
    try {
        let bytes = 0;
        await pipeline(createReadStream(attachmentPath(session.info.path, file.storedName)), async function* (chunks) {
            for await (const chunk of chunks) {
                yield chunk;
                bytes += chunk.length;
                operation.progress(bytes, file.size);
            }
        }, createWriteStream(temporary, { flags: "wx" }), { signal });
        signal.throwIfAborted();
        operation.writing();
        await rename(temporary, destination);
        operation.complete();
    }
    catch (error) {
        if (signal.aborted) operation.cancel();
        else {
            operation.fail(toFailureInfo(error));
            throw error;
        }
    }
    finally {
        await rm(temporary, { force: true });
    }
}
type Store = (info: metadata.Metadata, path: string) => MediaFile;

export function storing<T>(action: (store: Store) => T): T {
    const created: string[] = [], session = workspace.requireWritableWorkspace(), db = session.db;
    try {
        return action((info, path) => {
            const id = randomUUID(), storedName = id + (extname(info.originalName) || metadata.suffixFor(info.mediaType));
            const target = attachmentPath(workspace.root(), storedName);
            renameSync(path, target);
            try {
                const file = { id, ...info, size: statSync(target).size };
                db.insert(attachments).values({ ...file, storedName }).run();
                created.push(target);
                return { ...file, path: target };
            }
            catch (error) {
                unlinkSync(target);
                throw error;
            }
        });
    }
    catch (error) {
        for (const path of created) unlinkSync(path);
        throw workspace.observeDatabaseFailure(session, error);
    }
}

// Stored files wait here until a renderer commits a reference.
const handedOut = new Set<string>();
let stopWatching: (() => void) | undefined;
export function release(): void {
    stopWatching?.();
    stopWatching = undefined;
    handedOut.clear();
}

export function recoverFiles(): void {
    const { db, info } = workspace.requireWorkspace();
    const directory = join(info.path, "attachments");
    transfer.discardInterrupted(directory);
    try {
        const recorded = db.$client.prepare("SELECT 1 FROM attachments WHERE stored_name=?");
        for (const entry of readdirSync(directory, { withFileTypes: true })) {
            const split = entry.name.lastIndexOf(".purge-");
            if (!entry.isFile() || split < 0 || !validUUID(entry.name.slice(split + ".purge-".length))) continue;
            const name = entry.name.slice(0, split);
            try {
                const original = attachmentPath(info.path, name);
                const staged = join(directory, entry.name);
                if (recorded.get(name) && !fileExists(original)) renameSync(staged, original);
                else unlinkSync(staged);
            }
            catch (error) {
                console.error("Could not recover staged attachment", entry.name, error);
            }
        }
    }
    catch (error) {
        console.error("Could not scan for staged attachments", error);
    }
}

function fileExists(path: string): boolean {
    return !!lstatSync(path, { throwIfNoEntry: false });
}

function publish(path: string, info: metadata.Metadata, session: workspace.WorkspaceState, signal: AbortSignal): MediaFile {
    signal.throwIfAborted();
    const file = storing(store => store(info, path));
    protect(file.id, session.db);
    return file;
}

export async function downloadFile(url: string, options: transfer.DownloadOptions = {}): Promise<MediaFile | null> {
    const session = workspace.requireWritableWorkspace();
    const signal = options.signal ? AbortSignal.any([session.controller.signal, options.signal]) : session.controller.signal;
    try {
        const file = await transfer.receive(url, {
            ...options, directory: join(session.info.path, "attachments"), fetcher: session.fetchAttachment, signal
        }, (path, info) => publish(path, info, session, signal));
        return workspace.isCurrent(session) ? file : null;
    }
    catch (error) {
        if (!workspace.isCurrent(session)) return null;
        throw error;
    }
}

export async function download(url: string, options?: transfer.DownloadOptions): Promise<string | null> {
    return (await downloadFile(url, options))?.id ?? null;
}

type Progress = (bytes: number, total?: number) => void;
type SourceFile = Pick<MediaFile, "id" | "originalName" | "mediaType">;

// Local imports accept a PDF signature within the first 1024 bytes.
async function checkPDF(path: string): Promise<void> {
    const handle = await open(path, "r");
    try {
        const header = Buffer.alloc(1024), { bytesRead } = await handle.read(header, 0, header.length, 0);
        if (!header.subarray(0, bytesRead).includes(transfer.pdfHeader)) throw new LabloomError({ kind: "pdf-invalid" });
    }
    finally {
        await handle.close();
    }
}

type PathOptions = {
    signal?: AbortSignal;
    progress?: Progress;
    source?: SourceFile;
    pdfOnly?: boolean;
    writing?: () => void;
    pageId?: string;
};
export async function importPath(path: string, options: PathOptions = {}): Promise<MediaFile> {
    const session = workspace.requireWritableWorkspace();
    const signal = options.signal ? AbortSignal.any([session.controller.signal, options.signal]) : session.controller.signal;
    const file = await preparePath(path, session.info.path, signal, options);
    try {
        signal.throwIfAborted();
        options.writing?.();
        return publish(file.path, file.info, session, signal);
    }
    finally {
        await file.discard();
    }
}

type StagedPath = { path: string; discard: () => Promise<void>; info: metadata.Metadata };
async function preparePath(path: string, root: string, signal: AbortSignal, { source, progress, pdfOnly }: PathOptions = {}): Promise<StagedPath> {
    if (!isAbsolute(path)) throw new LabloomError({ kind: "import-regular-file" });
    if (source) {
        const directory = dirname(path), name = basename(path);
        if (!validUUID(source.id) || basename(directory) !== "attachments" || ![source.id, source.id + extname(name)].includes(name))
            throw new LabloomError({ kind: "attachment-missing" });
    }
    const originalName = source ? metadata.safeName(source.originalName) || basename(path) : basename(path);
    const mediaType = source?.mediaType || metadata.typeFor(originalName) || metadata.binary;
    const info = { originalName, mediaType };
    const size = await (source ? lstat(path) : stat(path)).then(entry => {
        if (!entry.isFile()) throw new LabloomError({ kind: "import-regular-file" });
        return entry.size;
    });
    if (pdfOnly && mediaType !== "application/pdf") throw new LabloomError({ kind: "import-pdf-only" });
    signal.throwIfAborted();
    progress?.(0, size);
    async function* chunks(): AsyncGenerator<Uint8Array> {
        let bytes = 0;
        for await (const chunk of createReadStream(path, { signal, highWaterMark: 256 * 1024 })) {
            yield chunk as Buffer;
            bytes += chunk.length;
            progress?.(bytes, size);
        }
    }
    const file = await transfer.stageFile(join(root, "attachments"), chunks());
    if (mediaType === "application/pdf") {
        try {
            await checkPDF(file.path);
        }
        catch (error) {
            await file.discard();
            throw error;
        }
    }
    return { ...file, info };
}

export async function stagePaths(paths: string[], pdfOnly: boolean, atomic = false, options: PathOptions = {}): Promise<AttachmentBatch> {
    const session = workspace.requireWritableWorkspace();
    const signal = options.signal ? AbortSignal.any([session.controller.signal, options.signal]) : session.controller.signal;
    const operations = paths.map(path => pdfOnly ? undefined : queueOperation("attachmentImport", basename(path), options.pageId));
    const pending: { file: StagedPath; operation?: ReturnType<typeof queueOperation> }[] = [];
    const failures: AttachmentBatch["failures"] = [];
    try {
        for (const [index, path] of paths.entries()) {
            signal.throwIfAborted();
            const operation = operations[index];
            if (operation?.signal.aborted) continue;
            operation?.start();
            const current = operation ? AbortSignal.any([signal, operation.signal]) : signal;
            try {
                const file = await preparePath(path, session.info.path, current, {
                    pdfOnly,
                    progress: (bytes, total) => {
                        operation?.progress(bytes, total);
                        options.progress?.(bytes, total);
                    }
                });
                pending.push({ file, operation });
            }
            catch (error) {
                if (signal.aborted) {
                    operation?.cancel();
                    throw error;
                }
                if (operation?.signal.aborted) continue;
                const failure = toFailureInfo(error);
                operation?.fail(failure);
                if (atomic) throw error;
                failures.push({ name: basename(path), error: failure });
            }
        }
        signal.throwIfAborted();
        const ready = pending.filter(item => !item.operation?.signal.aborted);
        if (ready.length) options.writing?.();
        for (const item of ready) item.operation?.writing();
        const files = storing(store => session.database.transaction(() => ready.map(({ file }) => store(file.info, file.path)))());
        for (const file of files) protect(file.id, session.db);
        for (const item of ready) item.operation?.complete();
        return { files: files.map(file => omit(file, "path")), failures };
    }
    catch (error) {
        for (const item of pending) {
            if (signal.aborted) item.operation?.cancel();
            else item.operation?.fail(toFailureInfo(error));
        }
        for (const operation of operations) operation?.skip();
        throw error;
    }
    finally {
        await Promise.all(pending.map(({ file }) => file.discard()));
    }
}

export function importImage(name: string, mediaType: string, chunks: AsyncIterable<Uint8Array>, cancel: AbortSignal, writing?: () => void): Promise<MediaFile> {
    const session = workspace.requireWritableWorkspace(), signal = AbortSignal.any([session.controller.signal, cancel]);
    if (!/^image\/[a-z0-9.+-]+$/i.test(mediaType)) throw new LabloomError({ kind: "attachment-image-required" });
    const originalName = metadata.safeName(name) || "image" + metadata.suffixFor(mediaType);
    return transfer.stage(join(session.info.path, "attachments"), chunks, target => {
        signal.throwIfAborted();
        writing?.();
        return publish(target, { originalName, mediaType }, session, signal);
    });
}

export function releaseHandoffs(ids: string[], discard = false): void {
    const released = ids.filter(id => handedOut.delete(id));
    if (!handedOut.size) release();
    if (discard && released.length && workspace.ready()) {
        const session = workspace.requireWritableWorkspace();
        withFileCleanup(session.db, session.info.path, cleanup => cleanup([]), new Set(released));
    }
}

// Watch committed references while an imported file is waiting to be linked.
function protect(id: string, db: WorkspaceDatabase): void {
    handedOut.add(id);
    if (stopWatching) return;
    const references = db.$client.prepare(`SELECT target_id FROM link_refs l JOIN json_each(?) j
        ON l.source_kind=? AND l.source_id=j.value WHERE l.target_kind='file'`).pluck();
    stopWatching = events.subscribe(event => {
        if (event.type !== "knowledge") return;
        for (const [kind, ids] of [["page", event.change.pages], ["block", event.change.blocks]] as const) {
            if (ids.length) for (const file of references.all(JSON.stringify(ids), kind) as string[]) handedOut.delete(file);
        }
        if (!handedOut.size) release();
    });
}

/** Properties and retained blocks on both live and recycled pages can hold files. */
export function unreferencedFiles(db: WorkspaceDatabase): StoredAttachment[] {
    return db.$client.prepare(`SELECT a.id, a.stored_name AS storedName, a.original_name AS originalName,
        a.media_type AS mediaType, a.size FROM attachments a WHERE a.id NOT IN (
        SELECT f.value FROM page_attrs p JOIN attrs_meta m ON m.id=p.attr_id
        JOIN json_each(CASE m.type WHEN 'file' THEN json_array(p.value) WHEN 'files' THEN p.value ELSE '[]' END) f
        WHERE m.type IN ('file','files') AND f.value IS NOT NULL)
        AND NOT EXISTS (SELECT 1 FROM link_refs l WHERE l.target_kind='file' AND l.target_id=a.id AND l.source_kind='block')`).all() as StoredAttachment[];
}

const backupReaders = new Map<WorkspaceDatabase, number>();
export function holdFileCleanup(db: WorkspaceDatabase): () => void {
    backupReaders.set(db, (backupReaders.get(db) ?? 0) + 1);
    let active = true;
    return () => {
        if (!active) return;
        active = false;
        const count = backupReaders.get(db)!;
        if (count === 1) backupReaders.delete(db);
        else backupReaders.set(db, count - 1);
    };
}

/** Stage file removals before committing, then remove the staged files. */
export function withFileCleanup<T>(db: WorkspaceDatabase, root: string, action: (cleanup: (blocks: string[]) => string[]) => T, onlyFiles?: Set<string>): T {
    const moved: { from: string; to: string }[] = [];
    let result: T;
    try {
        result = db.$client.transaction(() => action(blocks => {
            if (blocks.length) db.$client.prepare("DELETE FROM blocks WHERE id IN (SELECT value FROM json_each(?))").run(JSON.stringify(blocks));
            if (backupReaders.has(db)) return blocks;
            for (const file of unreferencedFiles(db)) {
                if (handedOut.has(file.id) || onlyFiles && !onlyFiles.has(file.id)) continue;
                const from = attachmentPath(root, file.storedName), to = from + ".purge-" + randomUUID();
                if (fileExists(from)) {
                    renameSync(from, to);
                    moved.push({ from, to });
                }
                db.$client.prepare("DELETE FROM link_refs WHERE target_kind='file' AND target_id=?").run(file.id);
                db.$client.prepare("DELETE FROM attachments WHERE id=?").run(file.id);
            }
            return blocks;
        }))();
    }
    catch (error) {
        for (const file of moved.reverse()) {
            try {
                renameSync(file.to, file.from);
            }
            catch (restoreError) {
                console.error("Could not restore staged attachment", file.to, restoreError);
            }
        }
        throw error;
    }
    for (const file of moved) {
        try {
            unlinkSync(file.to);
        }
        catch (error) {
            console.error("Could not delete staged attachment", file.to, error);
        }
    }
    return result;
}