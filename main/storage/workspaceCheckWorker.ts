import { parentPort, workerData } from "node:worker_threads";
import Database from "better-sqlite3";
import { LabloomError, toFailureInfo } from "../../shared/failure";
import { type AttachmentRow, type AttachmentUse, type CheckKind, type CheckOptions, type SnapshotDescription } from "./checkWorkspace";
import { validateWorkspace } from "./workspace";

function describe(database: Database.Database): SnapshotDescription {
    const attachments = database.prepare("SELECT id, stored_name AS name, size FROM attachments ORDER BY stored_name").all() as AttachmentRow[];
    const pages = database.prepare("SELECT count(*) FROM pages").pluck().get() as number;
    const linkedPapers = database.prepare(`SELECT count(*) FROM pages p
        JOIN page_attrs url ON url.page_id=p.id AND url.attr_id='paper_url' AND length(url.value)>0
        WHERE p.kind='paper' AND NOT EXISTS (
            SELECT 1 FROM link_refs l JOIN attachments a ON a.id=l.target_id
            WHERE l.source_kind='page' AND l.source_id=p.id AND l.target_kind='file'
        )`).pluck().get() as number;
    return { attachments, pages, linkedPapers, databaseVersion: database.pragma("user_version", { simple: true }) as number };
}

function uses(database: Database.Database, ids: string[]): AttachmentUse[] {
    return database.prepare(`WITH RECURSIVE owners(file_id, kind, id) AS (
        SELECT target_id, source_kind, source_id FROM link_refs
        WHERE target_kind='file' AND target_id IN (SELECT value FROM json_each(?))
        UNION
        SELECT o.file_id, s.container_kind, s.container_id FROM owners o
        JOIN sync_refs s ON o.kind='block' AND s.block_id=o.id
    )
    SELECT o.file_id AS fileId, p.id, COALESCE((
        SELECT group_concat(CASE WHEN j.value->>'type'='inlineReference' THEN j.value->>'$.attrs.label' ELSE j.value->>'text' END, '')
        FROM json_each(b.content, '$.inline') j
    ), '') AS title
    FROM owners o JOIN pages p ON o.kind='page' AND p.id=o.id JOIN blocks b ON b.id=p.title_block_id ORDER BY title, p.id`).all(JSON.stringify(ids)) as AttachmentUse[];
}

function integrity(database: Database.Database): void {
    const result = database.prepare("PRAGMA integrity_check").pluck().all();
    if (result.length !== 1 || result[0] !== "ok") {
        throw new LabloomError({ kind: "backup-integrity", diagnostic: result.join("\n") });
    }
    if (database.prepare("PRAGMA foreign_key_check").get()) throw new LabloomError({ kind: "workspace-foreign-key-check" });
}

function check(options: CheckOptions & { kind: CheckKind }): unknown {
    const database = new Database(options.filename, { readonly: true, fileMustExist: true });
    try {
        if (options.kind === "list") return describe(database);
        if (options.kind === "uses") return uses(database, options.fileIds!);
        if (options.kind === "integrity") {
            integrity(database);
            return null;
        }
        const workspace = validateWorkspace(database, options.root!, options.expectedId);
        integrity(database);
        return { workspace, ...describe(database) };
    }
    finally {
        database.close();
    }
}

try {
    parentPort!.postMessage({ value: check(workerData) });
}
catch (error) {
    parentPort!.postMessage({ error: toFailureInfo(error) });
}