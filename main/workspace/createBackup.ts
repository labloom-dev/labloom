import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { LabloomError, sqliteFaultCode } from "../../shared/failure";
import { type TransferProgress, type WorkspaceBackup, type BackupAttachment, type FileDigest } from "../../shared/workspace/backup";
import { holdFileCleanup } from "../attachments/service";
import { checkWorkspace, type AttachmentRow } from "../storage/checkWorkspace";
import { attachmentPath } from "../storage/files";
import { workspaceDirectory } from "../storage/workspace";
import { observeDatabaseFailure, requireWritableWorkspace } from "../workspaceState";
import { formatWorkspaceTime } from "./formatTime";
import { backupDirectory, cleanupFailure, copyWithDigest, createOutputFile, fileDigest, outside, regularFile, requireSpace, verifiedDigest, type BackupOutput } from "./backupFiles";

export const backupManifestName = "backup.json";
export const backupDatabaseName = "workspace.backup.sqlite";

type Options = { appVersion: string; signal?: AbortSignal; report?: (progress: TransferProgress) => void; writing?: () => void };
let running = false;

async function makeDestination(parent: string, name: string, date: Date): Promise<string> {
    const safeName = name.replace(/[<>:"/\\|?*\p{Cc}]/gu, "-").replace(/[. ]+$/, "") || "workspace";
    const stamp = formatWorkspaceTime(date.getTime()).replaceAll(":", "-");
    const base = safeName + " " + stamp;
    for (let index = 1; ; index++) {
        const path = join(parent, index === 1 ? base : base + " (" + index + ")");
        try {
            await mkdir(path);
            return path;
        }
        catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        }
    }
}

async function findMissing(database: string, root: string, files: AttachmentRow[], signal: AbortSignal): Promise<void> {
    const missing: AttachmentRow[] = [];
    for (const file of files) {
        signal.throwIfAborted();
        const path = attachmentPath(root, file.name);
        try {
            await regularFile(path, file.size);
        }
        catch (error) {
            if (!(error instanceof LabloomError) || !["file-missing", "backup-file-size", "backup-file-invalid"].includes(error.failure.kind)) throw error;
            missing.push(file);
        }
    }
    if (!missing.length) return;
    const uses = await checkWorkspace("uses", { filename: database, fileIds: missing.map(file => file.id) }, signal);
    const byFile = Map.groupBy(uses, item => item.fileId);
    throw new LabloomError({
        kind: "backup-attachments-missing",
        files: missing.map(file => ({ name: file.name, pages: (byFile.get(file.id) ?? []).map(({ id, title }) => ({ id, title })) }))
    });
}

export async function createBackup(location: string, options: Options): Promise<string> {
    if (running) throw new LabloomError({ kind: "backup-in-progress" });
    const workspace = requireWritableWorkspace(), { database, info } = workspace;
    const signal = options.signal ? AbortSignal.any([options.signal, workspace.controller.signal]) : workspace.controller.signal;
    const report = options.report ?? (() => {});
    const output: BackupOutput = { files: [], directories: [] };
    let destination = location;
    running = true;
    try {
        signal.throwIfAborted();
        const parent = workspaceDirectory(location);
        if (!outside(info.path, parent)) throw new LabloomError({ kind: "backup-location-inside", path: parent });
        const pages = Number(database.pragma("page_count", { simple: true }));
        const pageSize = Number(database.pragma("page_size", { simple: true }));
        const fileSize = database.prepare("SELECT coalesce(sum(size),0) FROM attachments").pluck().get() as number;
        await requireSpace(parent, pages * pageSize + fileSize);
        const date = new Date();
        destination = await makeDestination(parent, info.name, date);
        output.directories.push(destination);
        const media = join(destination, "attachments");
        await mkdir(media);
        output.directories.push(media);
        await backupDirectory(join(info.path, "attachments"));
        const snapshot = join(destination, backupDatabaseName);
        await (await createOutputFile(output, snapshot)).close();
        const release = holdFileCleanup(workspace.db);
        const copied: BackupAttachment[] = [];
        let digest: FileDigest;
        try {
            signal.throwIfAborted();
            report({ stage: "snapshot" });
            await database.backup(snapshot, { progress() {
                signal.throwIfAborted();
                return 100;
            } }).catch(error => {
                // Backup can fail on the destination drive even with a healthy source connection.
                const code = sqliteFaultCode(error);
                if (code?.startsWith("SQLITE_CORRUPT") || code === "SQLITE_NOTADB") throw observeDatabaseFailure(workspace, error);
                throw error;
            });
            const { attachments } = await checkWorkspace("list", { filename: snapshot }, signal);
            const snapshotSize = (await regularFile(snapshot)).size;
            await findMissing(snapshot, info.path, attachments, signal);
            let bytes = snapshotSize;
            const total = bytes + attachments.reduce((size, file) => size + file.size, 0);
            const progress = (amount: number): void => report({ stage: "copy", bytes: bytes += amount, total });
            progress(0);
            for (const file of attachments) {
                signal.throwIfAborted();
                const from = attachmentPath(info.path, file.name), to = attachmentPath(destination, file.name);
                copied.push({ name: file.name, ...await copyWithDigest(from, to, file.size, output, signal, progress) });
            }
            digest = await fileDigest(snapshot, snapshotSize, signal);
        }
        finally {
            release();
        }
        report({ stage: "verify" });
        for (const file of copied) await verifiedDigest(attachmentPath(destination, file.name), file, signal);
        const checked = await checkWorkspace("verify", { filename: snapshot, root: destination, expectedId: info.id }, signal);
        await verifiedDigest(snapshot, digest, signal);
        const manifest: WorkspaceBackup = {
            type: "labloom-workspace-backup", formatVersion: 1, databaseVersion: checked.databaseVersion, appVersion: options.appVersion,
            workspace: { id: checked.workspace.id, name: checked.workspace.name }, createdAt: date.toISOString(),
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, database: digest, attachments: copied, linkedPapers: checked.linkedPapers
        };
        signal.throwIfAborted();
        options.writing?.();
        const file = await createOutputFile(output, join(destination, backupManifestName));
        try {
            await file.writeFile(JSON.stringify(manifest, null, 2), "utf8");
        }
        finally {
            await file.close();
        }
        return destination;
    }
    catch (error) {
        if (output.directories.length) report({ stage: "cleanup" });
        throw await cleanupFailure(output, destination, error);
    }
    finally {
        running = false;
    }
}