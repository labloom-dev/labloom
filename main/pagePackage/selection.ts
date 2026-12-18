import { extname } from "node:path";
import { record } from "../../shared/attrs/values";
import { references } from "../../shared/content/blocks";
import { LabloomError } from "../../shared/failure";
import { type PackageRange, type PackageSelection } from "../../shared/pagePackage/ipc";
import { type ExternalLink, type PackageData, type PackageFile, type PackagePage } from "../../shared/pagePackage/types";
import { type AttributeDefinition } from "../../shared/types/attributes";
import { type ContentBlock, type PageRecord, type Target } from "../../shared/types/content";
import { type UUIDString } from "../../shared/types/UUIDString";
import { repairViewQuery } from "../../shared/workspace/query";
import { defaultBlockView, type BlockView } from "../../shared/workspace/viewBlock";
import { storedAttachment } from "../attachments/service";
import { definitions } from "../knowledge/attributes";
import { viewIndex } from "../knowledge/query";
import * as records from "../knowledge/records";
import { settings } from "../knowledge/timerState";
import { get } from "../settings/store";
import { attachmentPath } from "../storage/files";
import * as workspace from "../workspaceState";

const omitted = new Set(["reading_position", "deleted", "recycle_reason", "recycled_at", "pinned", "repeat_rule", "repeat_series"]);
type Selection = {
    pages: Map<string, PageRecord>;
    selected: Set<string>;
    required: Set<string>;
    annotationOwners: Map<string, string>;
};

function eligible(id: string): boolean {
    return !!records.statement(`SELECT 1 FROM pages p JOIN page_attrs d ON p.id=d.page_id
        WHERE p.id=? AND p.kind!='feed' AND d.attr_id='deleted' AND d.value=0`).get(id);
}

function owner(id: string): string | undefined {
    return records.statement(`SELECT p.id FROM link_refs r JOIN pages p ON p.id=r.source_id
        JOIN page_attrs d ON d.page_id=p.id AND d.attr_id='deleted'
        WHERE p.kind='paper' AND r.source_kind='page' AND r.target_kind='page' AND r.target_id=? AND d.value=0
        AND EXISTS (SELECT 1 FROM page_attrs a, json_each(a.value) j
            WHERE a.page_id=p.id AND a.attr_id='paper_annotations' AND j.value=?) ORDER BY p.id LIMIT 1`).pluck().get(id, id) as string | undefined;
}

function strings(value: unknown): string[] {
    return (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === "string");
}

function select(input: PackageSelection): Selection {
    const pages = new Map<string, PageRecord>(), selected = new Set<string>(), required = new Set<string>();
    const annotationOwners = new Map<string, string>();
    const excluded = new Set(input.excluded);
    const pending: { id: string; depth: number }[] = [];
    const distances = new Map<string, number>();
    function include(id: string, depth: number, mandatory: boolean): void {
        if (!mandatory && excluded.has(id) || !eligible(id)) return;
        if ((distances.get(id) ?? Infinity) <= depth) return;
        const page = pages.get(id) ?? records.get(id);
        const paper = page.kind === "annotation" ? owner(id) : undefined;
        if (page.kind === "annotation" && !paper) {
            if (selected.has(id)) throw new LabloomError({ kind: "paper-unavailable" });
            return;
        }
        if (paper && !mandatory && excluded.has(paper)) return;
        distances.set(id, depth);
        pages.set(id, page);
        pending.push({ id, depth });
        if (paper) {
            annotationOwners.set(id, paper);
            if (selected.has(id)) required.add(paper);
            include(paper, depth, true);
        }
        if (page.kind === "paper") for (const child of strings(page.attributes.paper_annotations)) {
            required.add(child);
            include(child, depth, true);
        }
    }
    for (const id of input.ids) if (eligible(id)) selected.add(id);
    for (const id of selected) include(id, 0, true);
    for (const { id, depth } of pending) {
        if (input.depth !== "all" && depth >= input.depth) continue;
        const page = pages.get(id)!;
        for (const target of records.relatedPageIds(id)) {
            if (target !== page.attributes.repeat_series) include(target, depth + 1, false);
        }
    }
    return { selected, required, pages, annotationOwners };
}

type ExportSnapshot = {
    file: PackageFile;
    files: Map<string, string>;
    uses: Map<string, PackagePage[]>;
    results: Map<string, string[]>;
};

function useView(view: BlockView, used: Set<string>, tags: Set<string>, defs: Map<string, AttributeDefinition>, link: (target: Target) => void): void {
    const { query, calendar } = view;
    for (const { id } of view.columns) used.add(id);
    for (const field of [calendar?.date, calendar?.start, calendar?.end, calendar?.status, query.group?.field, ...query.sort.map(item => item.field)]) {
        if (field?.kind === "attribute") used.add(field.id);
    }
    for (const { field, values } of query.conditions) {
        if (field.kind !== "attribute") continue;
        used.add(field.id);
        const type = defs.get(field.id)?.type;
        if (field.id === "tags") for (const id of strings(values)) tags.add(id);
        if (type === "page-link" || type === "page-links") for (const id of strings(values)) link({ kind: "page", id });
    }
}

function externalLink(target: Target, label: string): ExternalLink {
    const resolved = records.resolve(target);
    const attributes = target.kind === "page" && resolved ? records.valuesFor([target.id]).get(target.id) : undefined;
    const url = attributes?.paper_url || attributes?.url;
    return { ...target, name: resolved?.title || label || target.id, ...(typeof url === "string" && /^https?:\/\//i.test(url) ? { url } : {}) };
}

function cleanView(block: ContentBlock, defs: Map<string, AttributeDefinition>): ContentBlock {
    const view = block.payload.view;
    if (!view) return block;
    const query = repairViewQuery(view.query, defs);
    const columns = view.columns.filter(({ id }) => id === "kind" || id === "title" || defs.has(id));
    if (query.group) query.group = { ...query.group, collapsed: [] };
    let calendar = view.calendar && { ...view.calendar };
    if (calendar) {
        if (defs.get(calendar.date.id)?.type !== calendar.date.type) calendar = defaultBlockView("calendar", defs.values()).calendar;
        if (calendar) for (const key of ["start", "end", "status"] as const) {
            const field = calendar[key];
            if (field && defs.get(field.id)?.type !== field.type) delete calendar[key];
        }
    }
    return { ...block, payload: { ...block.payload, view: { ...view, columns, query, calendar } } };
}

function collect(input: PackageSelection, appVersion: string, reading: boolean): { range: PackageRange; snapshot: ExportSnapshot } {
    const { pages, selected, required, annotationOwners } = select(input);
    const defs = new Map(definitions().map(def => [def.id, def]));
    const used = new Set<string>(), tags = new Set<string>();
    const blocks = new Map<string, ContentBlock>(), links = new Map<string, { target: Target; label: string }>();
    const data: PackageData = { pages: [], blocks: [], attachments: [], definitions: [], reminders: [] };
    const uses = new Map<string, PackagePage[]>(), files = new Map<string, string>(), results = new Map<string, string[]>();
    const language = get().settings.appearance.language;
    const link = (target: Target, label = ""): void => {
        const key = target.kind + ":" + target.id;
        if (label || !links.has(key)) links.set(key, { target, label });
    };
    for (const source of pages.values()) {
        const { id, kind, title, titleBlockId, children } = source;
        const attributes = { ...source.attributes }, ownerId = annotationOwners.get(id);
        const { annotation_file: file, annotation_position: position } = attributes;
        if (ownerId && typeof file === "string" && record(position) && !strings(pages.get(ownerId)?.attributes.paper_files).includes(file)) {
            attributes.annotation_file = null;
            attributes.annotation_position = { ...position, attachmentRemoved: true };
        }
        const page: PackagePage = { id, kind, title, titleBlockId, children, attributes: {} };
        data.pages.push(page);
        const attachments = new Set<string>();
        for (const [key, raw] of Object.entries(attributes)) {
            if (omitted.has(key)) continue;
            const type = defs.get(key)?.type;
            const value = key === "paper_annotations" ? strings(raw).filter(ref => pages.has(ref)) : raw;
            page.attributes[key] = value;
            used.add(key);
            if (type === "file" || type === "files") for (const file of strings(value)) attachments.add(file);
            if (type === "page-link" || type === "page-links") for (const ref of strings(value)) link({ kind: "page", id: ref });
            if (key === "tags") for (const tag of strings(value)) tags.add(tag);
        }
        for (const [attrId, timers] of Object.entries(settings(id))) {
            used.add(attrId);
            for (const { timing, enabled } of timers) data.reminders.push({ pageId: id, attrId, timing, enabled });
        }
        for (const original of Object.values(source.blocks)) {
            const block = blocks.get(original.id) ?? cleanView(original, defs);
            blocks.set(block.id, block);
            for (const target of references(block)) {
                if (target.kind === "file") attachments.add(target.id);
                else link({ kind: target.kind, id: target.id });
            }
            if (block.payload.target && block.payload.referenceLabel) link(block.payload.target, block.payload.referenceLabel);
            for (const node of block.payload.inline) if (node.type === "inlineReference") link(node.attrs.target, node.attrs.label);
            const view = block.payload.view;
            if (view) {
                useView(view, used, tags, defs, link);
                if (reading) {
                    const index = viewIndex({ type: "user", pageId: id as UUIDString, query: view.query, language, board: view.type === "board" });
                    results.set(id + ":" + block.id, index.ids.filter(other => pages.has(other)));
                }
            }
        }
        for (const file of attachments) {
            const list = uses.get(file) ?? [];
            list.push(page);
            uses.set(file, list);
        }
    }
    for (const id of uses.keys()) {
        const file = storedAttachment(id);
        if (!file) throw new LabloomError({ kind: "attachment-missing" });
        files.set(id, attachmentPath(workspace.root(), file.storedName));
        data.attachments.push({ id, mediaType: file.mediaType, originalName: file.originalName, size: file.size,
            path: "attachments/" + id + extname(file.storedName) });
    }
    data.blocks = [...blocks.values()];
    data.definitions = [...defs.values()].filter(def => used.has(def.id)).map(def => def.id === "tags"
        ? { ...def, metadata: { options: def.metadata.options?.filter(option => tags.has(option.id)) ?? [] } } : def);
    const external: ExternalLink[] = [];
    if (reading) for (const { target, label } of links.values()) {
        if (target.kind === "page" ? !pages.has(target.id) : !blocks.has(target.id)) external.push(externalLink(target, label));
    }
    const range = {
        pages: data.pages.map(({ id, title }) => ({ id, title, selected: selected.has(id), required: required.has(id) || selected.has(id) })),
        attachments: files.size, size: data.attachments.reduce((sum, file) => sum + file.size, 0)
    };
    const file: PackageFile = { data, manifest: {
        type: "labloom-page-package", appVersion, version: 1, exportedAt: workspace.seconds(), roots: [...selected], external, restorable: true, files: []
    } };
    return { range, snapshot: { file, files, uses, results } };
}

export function range(input: PackageSelection): PackageRange {
    return workspace.native().transaction(() => collect(input, "", false).range)();
}

export function snapshot(input: PackageSelection, appVersion: string): ExportSnapshot {
    const state = workspace.native().transaction(() => collect(input, appVersion, true).snapshot)();
    if (!state.file.manifest.roots.length) throw new LabloomError({ kind: "page-invalid-selection" });
    return state;
}