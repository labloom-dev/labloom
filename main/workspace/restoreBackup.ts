import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, rename } from "node:fs/promises";
import { join } from "node:path";
import { LabloomError, diagnostic } from "../../shared/failure";
import { type FileDigest, type TransferProgress, type WorkspaceBackup } from "../../shared/workspace/backup";
import { validUUID } from "../../shared/attrs/values";
import { checkWorkspace } from "../storage/checkWorkspace";
import { supportsDatabaseVersion, unsupportedDatabaseVersion } from "../storage/migrations/runner";
import { attachmentPath } from "../storage/files";
import { checkNewWorkspace, workspaceDirectory } from "../storage/workspace";
import { backupDatabaseName, backupManifestName } from "./createBackup";
import { backupDirectory, cleanupFailure, copyWithDigest, createOutputFile, outside, readBackupText, regularFile, requireSpace, verifiedDigest, type BackupOutput } from "./backupFiles";

export type BackupParser = (value: unknown) => WorkspaceBackup;
type CheckedBackup = { root: string; manifest: WorkspaceBackup; size: number };
type PreparedBackup = { path: string; pages: number; attachments: number };

async function present(path: string): Promise<boolean> {
    return lstat(path).then(() => true, error => {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
        throw error;
    });
}

export async function looksLikeBackup(path: string): Promise<boolean> {
    return await present(join(path, backupManifestName)) || await present(join(path, backupDatabaseName));
}

function validDigest(file: FileDigest): boolean {
    return Number.isSafeInteger(file.size) && file.size >= 0 && /^[0-9a-f]{64}$/.test(file.sha256);
}

export async function inspectBackup(path: string, parser: BackupParser, signal: AbortSignal): Promise<CheckedBackup> {
    await backupDirectory(path);
    const root = workspaceDirectory(path);
    const description = await readBackupText(join(root, backupManifestName), signal);
    let manifest: WorkspaceBackup;
    try {
        manifest = parser(JSON.parse(description));
        if (!validUUID(manifest.workspace.id) || !manifest.workspace.name || !manifest.appVersion
            || !Number.isFinite(Date.parse(manifest.createdAt)) || !Number.isSafeInteger(manifest.linkedPapers)
            || manifest.linkedPapers < 0 || !validDigest(manifest.database)) throw new LabloomError({ kind: "backup-manifest-invalid" });
        new Intl.DateTimeFormat("en", { timeZone: manifest.timeZone });
    }
    catch (error) {
        throw new LabloomError({ kind: "backup-manifest-invalid", diagnostic: backupManifestName + ": " + diagnostic(error) });
    }
    if (!supportsDatabaseVersion(manifest.databaseVersion)) throw unsupportedDatabaseVersion(manifest.databaseVersion);
    const media = join(root, "attachments");
    await backupDirectory(media);
    const names = new Set<string>(), folded = new Set<string>();
    let size = manifest.database.size;
    for (const file of manifest.attachments) {
        signal.throwIfAborted();
        const key = file.name.toLowerCase();
        let fullPath: string;
        try {
            fullPath = attachmentPath(root, file.name);
        }
        catch {
            throw new LabloomError({ kind: "backup-file-invalid", file: file.name });
        }
        if (folded.has(key) || !validDigest(file)) throw new LabloomError({ kind: "backup-file-invalid", file: file.name });
        folded.add(key);
        names.add(file.name);
        await regularFile(fullPath, file.size);
        size += file.size;
    }
    if (!Number.isSafeInteger(size)) throw new LabloomError({ kind: "backup-manifest-invalid" });
    for (const name of await readdir(media)) {
        if (!names.has(name)) throw new LabloomError({ kind: "backup-file-extra", file: join(media, name) });
    }
    await regularFile(join(root, backupDatabaseName), manifest.database.size);
    return { root, manifest, size };
}

type RestoreOptions = { signal: AbortSignal; report?: (progress: TransferProgress) => void; writing?: () => void; currentPath?: string };

export async function prepareBackup(backup: CheckedBackup, location: string, { signal, report = () => {}, writing, currentPath }: RestoreOptions): Promise<PreparedBackup> {
    const output: BackupOutput = { files: [], directories: [] };
    const path = workspaceDirectory(location);
    const { root, manifest, size } = backup;
    if (!outside(root, path) || currentPath && !outside(currentPath, path)) throw new LabloomError({ kind: "backup-location-inside", path });
    checkNewWorkspace(path);
    await requireSpace(path, size);
    signal.throwIfAborted();
    const temporary = join(path, ".restore-" + randomUUID() + ".sqlite");
    try {
        const media = join(path, "attachments");
        await mkdir(media);
        output.directories.push(media);
        let bytes = 0;
        const progress = (amount: number): void => report({ stage: "copy", bytes: bytes += amount, total: size });
        const copy = async (from: string, to: string, digest: FileDigest): Promise<void> => {
            const result = await copyWithDigest(from, to, digest.size, output, signal, progress);
            if (result.sha256 !== digest.sha256) throw new LabloomError({ kind: "backup-file-changed", file: from });
        };
        progress(0);
        await copy(join(root, backupDatabaseName), temporary, manifest.database);
        for (const file of manifest.attachments) {
            signal.throwIfAborted();
            await copy(attachmentPath(root, file.name), attachmentPath(path, file.name), file);
        }
        report({ stage: "verify" });
        for (const file of manifest.attachments) await verifiedDigest(attachmentPath(path, file.name), file, signal);
        const checked = await checkWorkspace("verify", { filename: temporary, root: path, expectedId: manifest.workspace.id }, signal);
        if (checked.databaseVersion !== manifest.databaseVersion || checked.workspace.name !== manifest.workspace.name || checked.linkedPapers !== manifest.linkedPapers
            || checked.attachments.length !== manifest.attachments.length) {
            throw new LabloomError({ kind: "backup-database-mismatch", diagnostic: backupDatabaseName });
        }
        const sizes = new Map(manifest.attachments.map(file => [file.name, file.size]));
        for (const row of checked.attachments) {
            if (sizes.get(row.name) !== row.size) throw new LabloomError({ kind: "backup-database-mismatch", diagnostic: row.name });
        }
        await verifiedDigest(temporary, manifest.database, signal);
        signal.throwIfAborted();
        writing?.();
        const finalPath = join(path, "workspace.sqlite");
        await (await createOutputFile(output, finalPath)).close();
        await rename(temporary, finalPath);
        return { path, pages: checked.pages, attachments: checked.attachments.length };
    }
    catch (error) {
        if (output.files.length || output.directories.length) report({ stage: "cleanup" });
        throw await cleanupFailure(output, path, error);
    }
}