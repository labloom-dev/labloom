import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { LabloomError } from "../../shared/failure";
import { type WorkspaceSpace } from "../../shared/operations/ipc";
import { attachmentPath } from "../storage/files";
import { countLinkedPapers } from "../storage/linkedPapers";
import { isCurrent, requireWorkspace } from "../workspaceState";

async function fileSize(path: string): Promise<number | undefined> {
    try {
        const file = await lstat(path);
        return file.isFile() ? file.size : undefined;
    }
    catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        if (code !== "ENOENT" && code !== "ENOTDIR") throw error;
        return undefined;
    }
}

export async function workspaceSpace(): Promise<WorkspaceSpace> {
    const session = requireWorkspace(), { database, info } = session;
    const { names, linkedPapers } = database.transaction(() => ({
        names: database.prepare("SELECT stored_name FROM attachments").pluck().all() as string[],
        linkedPapers: countLinkedPapers(database)
    }))();
    const snapshots = await Promise.all(["workspace.sqlite", "workspace.sqlite-wal", "workspace.sqlite-shm"].map(name => fileSize(join(info.path, name))));
    const space: WorkspaceSpace = { database: snapshots.reduce<number>((size, file) => size + (file ?? 0), 0), attachments: 0, bytes: 0, missing: 0, linkedPapers };
    for (const name of names) {
        if (!isCurrent(session)) throw new LabloomError({ kind: "workspace-not-ready" });
        const size = await fileSize(attachmentPath(info.path, name));
        if (size === undefined) space.missing++;
        else {
            space.attachments++;
            space.bytes += size;
        }
    }
    if (!isCurrent(session)) throw new LabloomError({ kind: "workspace-not-ready" });
    return space;
}