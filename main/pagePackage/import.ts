import { randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { LabloomError } from "../../shared/failure";
import { type HistorySource } from "../../shared/history/ipc";
import { type PackageFile } from "../../shared/pagePackage/types";
import { storing } from "../attachments/service";
import { initializePage } from "../knowledge/attributes";
import { EditChanges, type RowChanges } from "../knowledge/changes";
import * as commit from "../knowledge/commit";
import { statement } from "../knowledge/records";
import { importDisabledReminder } from "../knowledge/timerState";
import { requireWritableWorkspace, seconds } from "../workspaceState";
import { mapImportDefinitions, writeImportDefinitions } from "./definitions";
import { createImportRemap } from "./remap";

export function planImport(file: PackageFile): { added: { original: string; name: string }[]; token: string } {
    const { added, token } = mapImportDefinitions(file.data.definitions);
    return { added, token };
}

export function writeImport(file: PackageFile, paths: Map<string, string>, source: HistorySource): {
    roots: string[];
    removed: { page: string; attribute: string; target: string }[];
} {
    const workspace = requireWritableWorkspace(), folder = join(workspace.info.path, "attachments");
    const input = file.data, roots: string[] = [];
    return storing(store => commit.run({ history: source, updateModified: false }, context => {
        const definitions = mapImportDefinitions(input.definitions);
        writeImportDefinitions(definitions.changes, definition => context.change({ definition }));
        const pages = new Map(input.pages.map(page => [page.id, randomUUID()]));
        const blocks = new Map(input.blocks.map(block => [block.id, randomUUID()]));
        const files = new Map<string, string>();
        for (const attachment of input.attachments) {
            const path = paths.get(attachment.id);
            if (!path || !isAbsolute(path) || dirname(resolve(path)) !== folder || !/^\.download-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.part$/.test(basename(path)))
                throw new LabloomError({ kind: "attachment-missing" });
            const info = lstatSync(path);
            if (!info.isFile() || info.size !== attachment.size) throw new LabloomError({ kind: "attachment-size-changed" });
            const stored = store({ originalName: attachment.originalName, mediaType: attachment.mediaType }, path);
            files.set(attachment.id, stored.id);
        }
        const remap = createImportRemap({
            pages, blocks, files, definitions: definitions.mapped, external: file.manifest.external,
            presentPage: id => !!statement("SELECT 1 FROM pages WHERE id=?").get(id)
        });
        const plan = new EditChanges(), now = seconds();
        for (const page of input.pages) {
            const id = pages.get(page.id)!, titleId = blocks.get(page.titleBlockId)!;
            statement("INSERT INTO blocks(id,type) VALUES (?,'title')").run(titleId);
            statement("INSERT INTO pages(id,kind,title_block_id) VALUES (?,?,?)").run(id, page.kind, titleId);
            initializePage(id);
            plan.seed({ kind: "page", id });
            plan.blocks.add(titleId);
        }
        for (const block of input.blocks) plan.putBlock(remap.block(block));
        for (const page of input.pages) {
            const id = pages.get(page.id)!;
            plan.pageChildren(id, page.children.map(child => blocks.get(child)!));
            plan.attributes(id, remap.attributes(page, now), [], true);
        }
        const all = [...pages.values()];
        for (const id of commit.forecast(plan, all).unreachable) plan.attributes(id, { independent: true }, [], true);
        const rows: RowChanges = { before: {}, after: {} };
        for (const id of all) {
            const key = "page:" + id;
            const patch = plan.rows.after[key];
            if (patch && !("content" in patch) && patch.values?.independent?.value === 1) {
                rows.before[key] = { values: { independent: { value: 0 } } };
                rows.after[key] = { values: { independent: { value: 1 } } };
            }
        }
        for (const root of file.manifest.roots) roots.push(pages.get(root)!);
        context.persist(plan, roots[0], rows);
        for (const reminder of input.reminders) importDisabledReminder(pages.get(reminder.pageId)!,
            definitions.mapped.get(reminder.attrId)?.local.id ?? reminder.attrId, reminder.timing);
        return { roots, removed: remap.removed };
    }));
}