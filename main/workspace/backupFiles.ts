import { createHash } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { lstat, open, rmdir, statfs, unlink, type FileHandle } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";
import { failureText, LabloomError, toFailureInfo } from "../../shared/failure";
import { type FileDigest } from "../../shared/workspace/backup";
import { t } from "../ui/i18n";
import { get } from "../settings/store";

export type BackupOutput = { files: string[]; directories: string[] };

export function outside(root: string, candidate: string): boolean {
    const fromRoot = relative(root, candidate);
    return isAbsolute(fromRoot) || fromRoot === ".." || fromRoot.startsWith(".." + sep);
}

export async function requireSpace(folder: string, needed: number): Promise<void> {
    const disk = await statfs(folder, { bigint: true });
    const available = disk.bavail * disk.bsize;
    if (BigInt(needed) > available) throw new LabloomError({ kind: "backup-space", needed, available: Number(available) });
}

export async function regularFile(path: string, expected?: number): Promise<Stats> {
    const stat = await lstat(path).catch(error => {
        throw new LabloomError(toFailureInfo(error), { cause: error });
    });
    if (!stat.isFile()) throw new LabloomError({ kind: "backup-file-invalid", file: path });
    if (expected !== undefined && stat.size !== expected) {
        throw new LabloomError({ kind: "backup-file-size", file: path, expected, actual: stat.size });
    }
    return stat;
}

export async function backupDirectory(path: string): Promise<void> {
    if (!(await lstat(path)).isDirectory()) throw new LabloomError({ kind: "backup-file-invalid", file: path });
}

export async function createOutputFile(output: BackupOutput, path: string): Promise<FileHandle> {
    const file = await open(path, "wx");
    output.files.push(path);
    return file;
}

export async function cleanupFailure(output: BackupOutput, root: string, cause: unknown): Promise<unknown> {
    let problem: unknown;
    for (const path of output.files.toReversed()) {
        await unlink(path).catch(error => {
            if (error.code !== "ENOENT") problem ??= error;
        });
    }
    for (const path of output.directories.toReversed()) {
        await rmdir(path).catch(error => {
            if (error.code !== "ENOENT") problem ??= error;
        });
    }
    if (!problem) return cause;
    const failure = toFailureInfo(cause);
    const reason = failureText(t, failure, get().settings.appearance.language);
    return new LabloomError({ kind: "backup-cleanup-failed", path: root, reason, diagnostic: toFailureInfo(problem).diagnostic }, { cause });
}

type ReadOptions = {
    size: number;
    signal: AbortSignal;
    write?: (chunk: Buffer) => Promise<void>;
};
async function openRegular(path: string, size?: number): Promise<FileHandle> {
    const stat = await regularFile(path, size);
    const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
        const actual = await file.stat();
        if (!actual.isFile() || actual.dev !== stat.dev || actual.ino !== stat.ino) {
            throw new LabloomError({ kind: "backup-file-invalid", file: path });
        }
        return file;
    }
    catch (error) {
        await file.close();
        throw error;
    }
}

export async function readBackupText(path: string, signal: AbortSignal): Promise<string> {
    const file = await openRegular(path);
    try {
        signal.throwIfAborted();
        return await file.readFile({ encoding: "utf8", signal });
    }
    finally {
        await file.close();
    }
}

async function readDigest(path: string, { size, signal, write }: ReadOptions): Promise<FileDigest> {
    signal.throwIfAborted();
    const file = await openRegular(path, size);
    const hash = createHash("sha256");
    let bytes = 0;
    try {
        for await (const chunk of file.createReadStream({ autoClose: false, signal, highWaterMark: 256 * 1024 }) as AsyncIterable<Buffer>) {
            bytes += chunk.length;
            if (bytes > size) throw new LabloomError({ kind: "backup-file-size", file: path, expected: size, actual: bytes });
            hash.update(chunk);
            await write?.(chunk);
        }
        if (bytes !== size) throw new LabloomError({ kind: "backup-file-size", file: path, expected: size, actual: bytes });
        return { size, sha256: hash.digest("hex") };
    }
    finally {
        await file.close();
    }
}

export function fileDigest(path: string, size: number, signal: AbortSignal): Promise<FileDigest> {
    return readDigest(path, { size, signal });
}

export async function verifiedDigest(path: string, expected: FileDigest, signal: AbortSignal): Promise<void> {
    if ((await fileDigest(path, expected.size, signal)).sha256 !== expected.sha256) {
        throw new LabloomError({ kind: "backup-file-changed", file: path });
    }
}

export async function copyWithDigest(source: string, target: string, size: number, output: BackupOutput, signal: AbortSignal, progress: (bytes: number) => void): Promise<FileDigest> {
    const file = await createOutputFile(output, target);
    try {
        return await readDigest(source, { size, signal, write: async chunk => {
            await file.writeFile(chunk);
            progress(chunk.length);
        } });
    }
    finally {
        await file.close();
    }
}