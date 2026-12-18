import { type Database } from "better-sqlite3";

export function countLinkedPapers(database: Database): number {
    return database.prepare(`SELECT count(*) FROM pages p
        JOIN page_attrs url ON url.page_id=p.id AND url.attr_id='paper_url' AND length(url.value)>0
        WHERE p.kind='paper' AND NOT EXISTS (
            SELECT 1 FROM link_refs l JOIN attachments a ON a.id=l.target_id
            WHERE l.source_kind='page' AND l.source_id=p.id AND l.target_kind='file'
        )`).pluck().get() as number;
}