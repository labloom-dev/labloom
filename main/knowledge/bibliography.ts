import { randomUUID } from "node:crypto";
import { builtinAttrsByPageKind } from "../../shared/attrs/builtins";
import { defaultValue, encodeValue } from "../../shared/attrs/values";
import { nowSeconds } from "../../shared/content/time";
import { payload } from "../../shared/content/blocks";
import { LabloomError } from "../../shared/failure";
import { type HistorySource } from "../../shared/history/ipc";
import { type AuthorName } from "../../shared/papers/authorNames";
import { bibliographyFields, bibliographyOf, normalizeDOI, normalizeTitle, type Bibliography } from "../../shared/papers/bibliography";
import { targetKey, type BibliographyPatch, type DuplicateCheck, type DuplicateReason, type PaperBibliography, type PaperCandidate, type PaperImport, type PaperImportResult, type PaperMatch, type PaperTarget, type SourceIdentity } from "../../shared/papers/import";
import { type AttributeValue } from "../../shared/types/attributes";
import * as workspace from "../workspaceState";
import { EditChanges, type PagePatch } from "./changes";
import * as commit from "./commit";
import { definition } from "./attributes";
import { files } from "./papers";
import * as data from "./records";

type IndexedPaper = { target: PaperTarget; title: string };
type DuplicateKeys = Record<DuplicateReason, string>;
const reasons = ["source", "doi", "title"] as const;

function duplicateKeys(title: string, doi?: string | null, identity?: SourceIdentity): DuplicateKeys {
    return { source: identity ? identity.kind + ":" + identity.id : "", doi: normalizeDOI(doi ?? ""), title: normalizeTitle(title) };
}

export function findDuplicates(candidates: PaperCandidate[]): DuplicateCheck {
    const { generation } = workspace.requireWorkspace();
    if (!candidates.length) return { generation, matches: [] };
    const index = { source: new Map<string, IndexedPaper[]>(), doi: new Map<string, IndexedPaper[]>(), title: new Map<string, IndexedPaper[]>() };
    const keysByCandidate = candidates.map(({ fields, source }) => duplicateKeys(fields.title ?? "", fields.paper_doi, source.identity));
    const wanted = { source: new Set<string>(), doi: new Set<string>(), title: new Set<string>() };
    for (const keys of keysByCandidate) {
        for (const reason of reasons) if (keys[reason]) wanted[reason].add(keys[reason]);
    }
    function add(keys: DuplicateKeys, entry: IndexedPaper): void {
        for (const reason of reasons) {
            const key = keys[reason];
            if (!wanted[reason].has(key)) continue;
            const entries = index[reason].get(key);
            if (entries) entries.push(entry);
            else index[reason].set(key, [entry]);
        }
    }
    const rows = data.statement("SELECT p.id, CASE WHEN json_array_length(b.content,'$.inline')=1 AND b.content->>'$.inline[0].type'='text' " +
        "THEN b.content->>'$.inline[0].text' ELSE knowledge_text(b.type,b.content) END AS title, doi.value AS doi, " +
        "json_extract(origin.value,'$.identity.kind') AS sourceKind,json_extract(origin.value,'$.identity.id') AS sourceId " +
        "FROM pages p JOIN blocks b ON p.title_block_id=b.id JOIN page_attrs d ON d.page_id=p.id AND d.attr_id='deleted' AND d.value=0 " +
        "LEFT JOIN page_attrs doi ON doi.page_id=p.id AND doi.attr_id='paper_doi' " +
        "LEFT JOIN page_attrs origin ON origin.page_id=p.id AND origin.attr_id='source_snapshot' WHERE p.kind='paper' ORDER BY p.id"
    ).all() as { id: string; title: string; doi: string | null; sourceKind: SourceIdentity["kind"] | null; sourceId: string | null }[];
    for (const row of rows) {
        add(duplicateKeys(row.title, row.doi, row.sourceKind && row.sourceId ? { kind: row.sourceKind, id: row.sourceId } : undefined),
            { target: { kind: "paper", id: row.id }, title: row.title });
    }
    const matches = candidates.map(({ fields }, position) => {
        const title = fields.title ?? "", keys = keysByCandidate[position];
        const matched = new Map<IndexedPaper, PaperMatch>();
        for (const reason of reasons) {
            for (const entry of index[reason].get(keys[reason]) ?? []) {
                let match = matched.get(entry);
                if (!match) {
                    match = { ...entry, reasons: [] };
                    matched.set(entry, match);
                }
                match.reasons.push(reason);
            }
        }
        add(keys, { target: { kind: "candidate", index: position }, title });
        return [...matched.values()];
    });
    return { generation, matches };
}

const storedBibliography = JSON.stringify([...bibliographyFields.filter(field => field !== "title"), "paper_files", "paper_author_names"]);

export function bibliographies(ids: string[], includeRecycled = false): PaperBibliography[] {
    const rows = data.statement("SELECT p.id, knowledge_text(b.type,b.content) AS title, " +
        "(SELECT json_group_object(a.attr_id,a.value) FROM page_attrs a WHERE a.page_id=p.id " +
        "AND a.attr_id IN (SELECT value FROM json_each(@fields))) AS attributes " +
        "FROM json_each(@ids) j CROSS JOIN pages p ON j.value=p.id JOIN blocks b ON p.title_block_id=b.id " +
        "JOIN page_attrs d ON d.page_id=p.id AND d.attr_id='deleted' AND (d.value=0 OR @includeRecycled) WHERE p.kind='paper' ORDER BY CAST(j.key AS integer)"
    ).all({ ids: JSON.stringify([...new Set(ids)]), fields: storedBibliography, includeRecycled: Number(includeRecycled) }) as {
        id: string; title: string; attributes: string;
    }[];
    return rows.map(({ id, title, attributes }) => {
        const values = JSON.parse(attributes) as Record<string, AttributeValue>;
        const fileIds = typeof values.paper_files === "string" ? JSON.parse(values.paper_files) as string[] : [];
        const authorNames = typeof values.paper_author_names === "string" ? JSON.parse(values.paper_author_names) as AuthorName[] | null ?? undefined : undefined;
        return { id, fields: bibliographyOf(title, values), fileIds, authorNames };
    });
}

function patchValues(fields: Bibliography): Record<string, AttributeValue> {
    return Object.fromEntries(bibliographyFields.filter(field => field !== "title" && fields[field] !== undefined)
        .map(field => [field, field === "paper_type" ? fields[field] || null
            : field === "paper_doi" ? normalizeDOI(fields[field]!) : fields[field]!]));
}

function insertPapers(plan: EditChanges, created: PaperImportResult["created"], initial: Map<number, PaperCandidate>,
    patches: Map<string, BibliographyPatch>, independent: boolean): void {
    if (!created.length) return;
    const now = nowSeconds();
    const definitions = builtinAttrsByPageKind.paper.map(id => definition(id));
    const defaults = definitions.map(def => encodeValue(def, defaultValue(def.type)));
    const block = data.statement("INSERT INTO blocks(id,type,content,children) SELECT value->>0,'title',value->>1,'[]' FROM json_each(?)");
    const page = data.statement("INSERT INTO pages(id,kind,title_block_id,children) SELECT value->>0,'paper',value->>1,'[]' FROM json_each(?)");
    const attr = data.statement("INSERT INTO page_attrs(page_id,attr_id,value) " +
        "SELECT paper.value->>0,field.key,field.atom FROM json_each(?) paper CROSS JOIN json_each(paper.value->1) field");
    // Each new paper is initialized once with the final attribute values. The edit
    // plan still owns references, notifications, retention and history.
    for (let first = 0; first < created.length; first += 256) {
        const titles: [string, string][] = [], pages: [string, string][] = [];
        const attrs: [string, Record<string, string | number | null>][] = [];
        for (const entry of created.slice(first, first + 256)) {
            const { pageId, index } = entry, candidate = initial.get(index)!, patch = patches.get(String(index));
            const fields = { ...candidate.fields, ...patch?.fields }, values = patchValues(fields);
            const fileIds = [...new Set([...(candidate.fileIds ?? []), ...(patch?.fileIds ?? [])])];
            entry.hasPDF = !!fileIds.length;
            const { kind, raw, identity } = candidate.source;
            const snapshot = { kind, raw, ...(identity ? { identity } : {}) };
            Object.assign(values, { independent, paper_files: fileIds, source_snapshot: snapshot, created_at: now, modified_at: now });
            if (patch?.fields.paper_authors !== undefined || candidate.authorNames?.length)
                values.paper_author_names = (patch?.fields.paper_authors !== undefined ? patch.authorNames : candidate.authorNames) ?? null;
            const titleId = randomUUID();
            titles.push([titleId, JSON.stringify(payload("title", fields.title ?? ""))]);
            pages.push([pageId, titleId]);
            attrs.push([pageId, Object.fromEntries(definitions.map((def, offset) =>
                [def.id, Object.hasOwn(values, def.id) ? encodeValue(def, values[def.id]) : defaults[offset]]))]);
            const target = { kind: "page", id: pageId } as const;
            plan.pages.add(pageId);
            plan.blocks.add(titleId);
            plan.dependencies.add("page:" + pageId);
            if (!independent) plan.seed(target);
            if (fileIds.length) plan.setLinks(target, "paper_files", fileIds.map(id => ({ kind: "file", id })), []);
        }
        block.run(JSON.stringify(titles));
        page.run(JSON.stringify(pages));
        attr.run(JSON.stringify(attrs));
    }
}

export function writeBibliographies(input: PaperImport, history: HistorySource): PaperImportResult {
    if (input.generation !== workspace.requireWorkspace().generation) throw new LabloomError({ kind: "workspace-not-ready" });
    const { choices, patches, parentId } = input;
    const independent = !parentId || input.independent === true;
    const ids: (string | undefined)[] = [], created: PaperImportResult["created"] = [];
    const initial = new Map<number, PaperCandidate>(), existing = new Map<string, PaperBibliography>();
    return commit.run({ history, directPage: parentId }, context => {
        if (parentId && data.writable(parentId).kind !== "editable") throw new LabloomError({ kind: "page-body-forbidden" });
        const requested = [...choices.flatMap(choice => choice.action === "use" && choice.target.kind === "paper" ? [choice.target.id] : []),
            ...patches.flatMap(patch => patch.target.kind === "paper" ? [patch.target.id] : [])];
        for (const saved of bibliographies(requested)) existing.set(saved.id, saved);
        if (requested.some(id => !existing.has(id))) throw new LabloomError({ kind: "paper-preview-changed" });
        for (const [index, choice] of choices.entries()) {
            if (choice.action === "create") {
                const pageId = randomUUID();
                ids[index] = pageId;
                initial.set(index, choice.candidate);
                created.push({ index, pageId, hasPDF: false });
            }
            else if (choice.action === "use") {
                ids[index] = choice.target.kind === "paper" ? choice.target.id : ids[choice.target.index];
                if (!ids[index]) throw new LabloomError({ kind: "paper-preview-changed" });
            }
        }
        const patchesByTarget = new Map<string, BibliographyPatch>();
        for (const patch of patches) {
            const key = targetKey(patch.target), current = patch.target.kind === "paper"
                ? existing.get(key)?.fields : initial.get(patch.target.index)?.fields;
            if (!current || patchesByTarget.has(key) || bibliographyFields.some(field => (current[field] ?? "") !== (patch.expected[field] ?? ""))) {
                throw new LabloomError({ kind: "paper-preview-changed" });
            }
            patchesByTarget.set(key, patch);
        }
        const uploads = [...new Set([...initial.values()].flatMap(candidate => candidate.fileIds ?? []).concat(patches.flatMap(patch => patch.fileIds ?? [])))];
        const attachments = files(uploads);
        if (attachments.length !== uploads.length || attachments.some(file => file.mediaType !== "application/pdf"))
            throw new LabloomError({ kind: "attachment-pdf-required" });

        const plan = new EditChanges();
        insertPapers(plan, created, initial, patchesByTarget, independent);
        for (const [id, saved] of existing) {
            const patch = patchesByTarget.get(id);
            if (!patch || !Object.keys(patch.fields).length && !patch.fileIds?.length) continue;
            const values = patchValues(patch.fields);
            const { title } = patch.fields;
            if (title !== undefined && title !== saved.fields.title) {
                plan.putBlock({ id: data.header(id).titleBlockId, type: "title", payload: payload("title", title), children: [] });
            }
            if (patch.fileIds?.length) values.paper_files = [...new Set([...saved.fileIds, ...patch.fileIds])];
            if (patch.fields.paper_authors !== undefined) values.paper_author_names = patch.authorNames ?? null;
            if (Object.keys(values).length) plan.attributes(id, values, [], true);
            plan.touches.add(id);
            plan.pages.add(id);
        }
        const pageIds = [...new Set(ids.filter(id => id !== undefined))];
        if (parentId && pageIds.length) {
            const linked = pageIds.map(id => {
                const reference = randomUUID();
                plan.putBlock({ id: reference, type: "blocked_reference",
                    payload: { ...payload("blocked_reference"), target: { kind: "page", id } }, children: [] });
                return reference;
            });
            plan.pageChildren(parentId, [...data.children({ kind: "page", id: parentId }), ...linked]);
            plan.touches.add(parentId);
        }
        const before = { ...plan.rows.before }, after = { ...plan.rows.after };
        for (const { pageId } of created) {
            const key = "page:" + pageId, independence = (after[key] as PagePatch | undefined)?.values?.independent;
            delete before[key];
            delete after[key];
            if (independent) {
                before[key] = { values: { independent: { value: 0 } } };
                after[key] = { values: { independent: independence ?? { value: 1 } } };
            }
        }
        const target = patches[0]?.target;
        const page = parentId ?? pageIds[0] ?? (target?.kind === "paper" ? target.id : undefined);
        context.persist(plan, page, { before, after });
        return { pageIds, created, targets: choices.map((_, index) => ids[index] ?? null) };
    });
}