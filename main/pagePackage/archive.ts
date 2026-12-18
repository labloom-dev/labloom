import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { addAbortSignal, Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { openPromise, type Entry, type ZipFile } from "yauzl";
import { ZipFile as ZipWriter } from "yazl";
import { LabloomError, toFailureInfo, type FailureInfo } from "../../shared/failure";
import { type OperationHandle } from "../../shared/operations";
import { type PackageData, type PackageFile, type PackageManifest } from "../../shared/pagePackage/types";
import { stageFile } from "../attachments/download";
import { safePackagePath, validateData, validateManifest } from "./validation";

const manifestName = "manifest.json", dataName = "data.json";
type FileEntry = PackageManifest["files"][number];
type ArchiveRead = { file: PackageFile; paths: Map<string, string>; discard: () => Promise<void> };
const emptyData: PackageData = { pages: [], blocks: [], definitions: [], attachments: [], reminders: [] };

function bufferEntry(path: string, content: Buffer): FileEntry {
    return { path, size: content.length, sha256: createHash("sha256").update(content).digest("hex") };
}

function regular(entry: Entry): boolean {
    const kind = entry.externalFileAttributes >>> 16 & 0o170000;
    return (kind === 0 || kind === 0o100000) && !(entry.externalFileAttributes & 0x10) && entry.canDecodeFileData();
}

function nameFor(entry: Entry): string {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(entry.fileNameRaw);
}

async function* readEntry(zip: ZipFile, entry: Entry, limit: number, signal: AbortSignal): AsyncGenerator<Buffer> {
    signal.throwIfAborted();
    const input = addAbortSignal(signal, await zip.openReadStreamPromise(entry));
    let count = 0;
    try {
        for await (const chunk of input as AsyncIterable<Buffer>) {
            count += chunk.length;
            if (count > limit) throw new LabloomError({ kind: "page-package-file-size", entry: nameFor(entry) });
            yield chunk;
        }
        if (count !== limit) throw new LabloomError({ kind: "page-package-file-size", entry: nameFor(entry) });
    }
    catch (error) {
        signal.throwIfAborted();
        if (error instanceof Error && /^(?:too many|not enough) bytes in the stream/u.test(error.message))
            throw new LabloomError({ kind: "page-package-file-size", entry: nameFor(entry) });
        throw error;
    }
    finally {
        input.destroy();
    }
}

async function readJSON(chunks: AsyncIterable<Buffer>): Promise<unknown> {
    const parts: Buffer[] = [];
    for await (const bytes of chunks) parts.push(bytes);
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(parts))) as unknown;
}

function closeZip(zip: ZipFile): Promise<void> {
    return new Promise((resolve, reject) => {
        if (!zip.isOpen) resolve();
        else {
            zip.once("error", reject);
            zip.once("close", () => {
                zip.off("error", reject);
                resolve();
            });
            zip.close();
        }
    });
}

async function inspect(path: string, directory: string | null, operation: OperationHandle): Promise<ArchiveRead | { errors: FailureInfo[] }> {
    const { signal } = operation;
    signal.throwIfAborted();
    let zip: ZipFile;
    try {
        zip = await openPromise(path, { lazyEntries: true, autoClose: false, decodeStrings: false, validateEntrySizes: true });
    }
    catch (error) {
        signal.throwIfAborted();
        return { errors: [{ kind: "page-package-not-package", diagnostic: error instanceof Error ? error.message : String(error) }] };
    }
    const errors: FailureInfo[] = [], paths = new Map<string, string>();
    const temporary: (() => Promise<void>)[] = [];
    const report = (failure: FailureInfo): void => {
        errors.push(failure);
    };
    const discard = async (): Promise<void> => {
        await Promise.all(temporary.map(remove => remove()));
    };
    const entries = new Map<string, Entry>(), seen = new Set<string>();
    let accepted = false;
    try {
        for await (const entry of zip.eachEntry()) {
            signal.throwIfAborted();
            let name: string;
            try {
                name = nameFor(entry);
            }
            catch {
                report({ kind: "page-package-invalid-path", entry: entry.fileNameRaw.toString("hex") });
                continue;
            }
            if (!safePackagePath(name) || !regular(entry)) {
                report({ kind: "page-package-invalid-path", entry: name });
                continue;
            }
            const key = name.toLowerCase();
            if (seen.has(key)) {
                report({ kind: "page-package-duplicate", entry: name });
                continue;
            }
            seen.add(key);
            try {
                const header = await zip.readLocalFileHeaderPromise(entry);
                if (!header.fileName.equals(entry.fileNameRaw)) {
                    report({ kind: "page-package-invalid-path", entry: name });
                    continue;
                }
            }
            catch (error) {
                report({ kind: "page-package-invalid-record", entry: name, ...(error instanceof Error ? { diagnostic: error.message } : {}) });
                continue;
            }
            entries.set(name, entry);
        }
        const manifestEntry = entries.get(manifestName);
        if (!manifestEntry) {
            report({ kind: "page-package-not-package" });
            return { errors };
        }
        let value: unknown;
        try {
            value = await readJSON(readEntry(zip, manifestEntry, manifestEntry.uncompressedSize, signal));
        }
        catch {
            signal.throwIfAborted();
            report({ kind: "page-package-invalid-record", entry: manifestName });
            return { errors };
        }
        const manifest = validateManifest(value, report, !directory);
        if (!manifest) return { errors };

        const listed = new Map(manifest.files.map(entry => [entry.path, entry]));
        for (const name of entries.keys()) if (name !== manifestName && !listed.has(name)) report({ kind: "page-package-file-extra", entry: name });

        const expected = manifest.files.reduce((sum, entry) => sum + entry.size, 0);
        const total = Number.isSafeInteger(expected) ? expected : undefined;
        let bytes = 0;
        operation.stage("verify");
        operation.progress(0, total);
        const ordered = [...manifest.files];
        const dataIndex = ordered.findIndex(entry => entry.path === dataName);
        if (dataIndex > 0) ordered.unshift(ordered.splice(dataIndex, 1)[0]);
        let data: PackageData | null = manifest.restorable ? null : emptyData;
        let attachmentsByPath = new Map<string, string>();
        for (const declaration of ordered) {
            signal.throwIfAborted();
            const entry = entries.get(declaration.path);
            if (!entry) {
                report({ kind: "page-package-file-missing", entry: declaration.path });
                continue;
            }
            if (entry.uncompressedSize !== declaration.size) {
                report({ kind: "page-package-file-size", entry: declaration.path });
                continue;
            }
            const hash = createHash("sha256");
            let readAll = false;
            async function* chunks(): AsyncGenerator<Buffer> {
                for await (const chunk of readEntry(zip, entry!, declaration.size, signal)) {
                    hash.update(chunk);
                    bytes += chunk.length;
                    operation.progress(bytes, total);
                    yield chunk;
                }
                readAll = true;
            }
            try {
                if (declaration.path === dataName) {
                    data = validateData(await readJSON(chunks()), manifest, report);
                    attachmentsByPath = new Map(data?.attachments.map(item => [item.path, item.id]));
                }
                else {
                    const id = attachmentsByPath.get(declaration.path);
                    if (directory && id && !errors.length) {
                        const staged = await stageFile(directory, chunks());
                        temporary.push(staged.discard);
                        paths.set(id, staged.path);
                    }
                    else await pipeline(Readable.from(chunks()), new Writable({ write: (_bytes, _encoding, done) => done() }));
                }
            }
            catch (error) {
                signal.throwIfAborted();
                const failure = toFailureInfo(error);
                report(failure.kind === "page-package-file-size" ? failure : {
                    kind: "page-package-invalid-record", entry: declaration.path,
                    ...(error instanceof Error ? { diagnostic: error.message } : {})
                });
            }
            if (readAll && hash.digest("hex") !== declaration.sha256) report({ kind: "page-package-file-hash", entry: declaration.path });
        }
        signal.throwIfAborted();
        if (!data || errors.length) return { errors };
        accepted = true;
        return { file: { manifest, data }, paths, discard };
    }
    catch (error) {
        signal.throwIfAborted();
        report({ kind: "page-package-invalid-record", entry: manifestName, ...(error instanceof Error ? { diagnostic: error.message } : {}) });
        return { errors };
    }
    finally {
        try {
            await closeZip(zip).catch((error: unknown) => {
                accepted = false;
                return Promise.reject(error);
            });
        }
        finally {
            if (!accepted) await discard();
        }
    }
}

export function readArchive(path: string, directory: string, operation: OperationHandle): Promise<ArchiveRead | { errors: FailureInfo[] }> {
    return inspect(path, directory, operation);
}

export async function writeArchive(path: string, file: PackageFile, reading: Map<string, string>,
    files: Map<string, string>, operation: OperationHandle): Promise<void> {
    const { signal } = operation;
    const temporary = join(dirname(path), ".labloom-package-" + randomUUID() + ".part");
    let owned = false;
    const buffers = new Map([...reading].map(([name, body]) => [name, Buffer.from(body)]));
    if (file.manifest.restorable) buffers.set(dataName, Buffer.from(JSON.stringify(file.data)));
    const inventory = [...buffers].map(([name, body]) => bufferEntry(name, body));
    const sources = new Map<string, string>();
    const attachments = file.manifest.restorable ? file.data.attachments : file.data.attachments.filter(item => files.has(item.id));
    const expected = attachments.reduce((sum, item) => sum + item.size, 0);
    let copied = 0;
    operation.stage("copy");
    operation.progress(0, expected);
    for (const attachment of attachments) {
        signal.throwIfAborted();
        const source = files.get(attachment.id);
        if (!source) throw new LabloomError({ kind: "page-package-file-missing", entry: attachment.path });
        const hash = createHash("sha256");
        let size = 0;
        for await (const chunk of createReadStream(source, { signal }) as AsyncIterable<Buffer>) {
            size += chunk.length;
            copied += chunk.length;
            if (size > attachment.size) throw new LabloomError({ kind: "page-package-file-size", entry: attachment.path });
            hash.update(chunk);
            operation.progress(copied, expected);
        }
        if (size !== attachment.size) throw new LabloomError({ kind: "page-package-file-size", entry: attachment.path });
        inventory.push({ path: attachment.path, size, sha256: hash.digest("hex") });
        sources.set(attachment.path, source);
    }
    signal.throwIfAborted();
    const zip = new ZipWriter(), output = zip.outputStream as Readable;
    zip.on("error", error => output.destroy(error));
    try {
        zip.addBuffer(Buffer.from(JSON.stringify({ ...file.manifest, files: inventory })), manifestName);
        for (const [name, buffer] of buffers) zip.addBuffer(buffer, name);
        for (const [name, source] of sources) zip.addReadStreamLazy(name, callback => callback(null, createReadStream(source, { signal })));
        zip.end();
        const target = createWriteStream(temporary, { flags: "wx" });
        target.once("open", () => owned = true);
        await pipeline(output, target, { signal });
        const checked = await inspect(temporary, null, operation);
        if ("errors" in checked) throw new LabloomError(checked.errors[0]);
        signal.throwIfAborted();
        operation.writing();
        await rename(temporary, path);
        owned = false;
    }
    finally {
        if (owned) await rm(temporary, { force: true });
    }
}