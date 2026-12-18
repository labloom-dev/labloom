import { isFeedSetting } from "../../shared/types/feed";
import { omit } from "../../shared/utils/omit";
import { eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { builtinAttrs, builtinAttrsByPageKind, editableBuiltinMetadata, isBuiltin, optionalBuiltinValues } from "../../shared/attrs/builtins";
import { convertValue, retainsValues } from "../../shared/attrs/convert";
import { resolveAttributeDefinition } from "../../shared/attrs/definitions";
import { attributeTargetKind, attributeTargets, decodeValue, defaultValue, encodeValue, record, validUUID, validateDefinition } from "../../shared/attrs/values";
import { isTimeType, resolveTimeZone } from "../../shared/content/time";
import { recurrenceMinutes } from "../../shared/content/timers";
import { LabloomError } from "../../shared/failure";
import { type AttributeDefinition, type AttributeImpact, type AttributeValue } from "../../shared/types/attributes";
import { pageKinds, type PageKind } from "../../shared/types/content";
import { normalizeDOI } from "../../shared/papers/bibliography";
import { feedURL } from "../../shared/utils/feed";
import { isStarterAttribute } from "../storage/builtinAttrs";
import { attachments, attrsMeta, pageAttrs, pages } from "../storage/tables";
import { t } from "../ui/i18n";
import * as workspace from "../workspaceState";
import { statement, targetNames } from "./records";

export function fingerprint(value: unknown): string {
    const ordered = (item: unknown): unknown => Array.isArray(item) ? item.map(ordered)
        : item && typeof item === "object" ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, ordered(child)])) : item;
    return createHash("sha256").update(JSON.stringify(ordered(value))).digest("hex");
}

type PreparedValue = { id: string; definition: AttributeDefinition; row: { value: string | number | null } | null };

function byId(id: string): typeof attrsMeta.$inferSelect | undefined {
    return workspace.database().select().from(attrsMeta).where(eq(attrsMeta.id, id)).get();
}
export function definitions(): AttributeDefinition[] {
    workspace.requireWorkspace();
    return workspace.database().select().from(attrsMeta).all().map(resolveAttributeDefinition);
}

export function definition(id: string): AttributeDefinition {
    workspace.requireWorkspace();
    const row = byId(id);
    if (!row) throw new LabloomError({ kind: "attribute-missing" });
    return resolveAttributeDefinition(row);
}

export function prepareValues(pageId: string, values: Record<string, AttributeValue>, detach: string[] = [], internal = false): PreparedValue[] {
    workspace.requireWorkspace();
    const page = workspace.database().select({ kind: pages.kind }).from(pages).where(eq(pages.id, pageId)).get();
    if (!page || !pageKinds.includes(page.kind as PageKind)) throw new LabloomError({ kind: "page-unavailable" });
    const allowed: readonly string[] = builtinAttrsByPageKind[page.kind as PageKind];
    const prepared = [...new Set([...Object.keys(values), ...detach])].map(id => {
        const localDefinition = definition(id), removing = detach.includes(id), optional = optionalBuiltinValues.has(id);
        if (isBuiltin(id) && !allowed.includes(id)) throw new LabloomError({ kind: "attribute-unsupported-builtin" });
        if (removing) {
            if (isBuiltin(id) && (!internal || !optional) || Object.hasOwn(values, id)) throw new LabloomError({ kind: "attribute-invalid-detach" });
        }
        else if (!internal && (localDefinition.readonly || id === "deleted")) throw new LabloomError({ kind: "attribute-readonly" });
        let value = values[id];
        if (!internal && !isBuiltin(id) && isTimeType(localDefinition.type) && value !== null) {
            const repeatField = statement("SELECT json_extract(value,'$.field') FROM page_attrs WHERE page_id=? AND attr_id='repeat_rule'").pluck().get(pageId);
            if (repeatField && (!removing || repeatField === id)) throw new LabloomError({ kind: "repeat-series-date" });
        }
        if (id === "paper_doi" && typeof value === "string") value = normalizeDOI(value);
        if (!removing && id === "feed_url" && value !== "") {
            value = feedURL(String(value));
            const duplicate = statement(`SELECT 1 FROM page_attrs p JOIN page_attrs d ON d.page_id=p.page_id AND d.attr_id='deleted' AND d.value=0
                WHERE p.attr_id='feed_url' AND p.value=? AND p.page_id<>? LIMIT 1`).get(value, pageId);
            if (duplicate) throw new LabloomError({ kind: "feed-duplicate" });
        }
        if (!removing && id === "feed_refresh" && value !== null) {
            const minutes = recurrenceMinutes(value);
            if (minutes === null || minutes < 15 || minutes > 1440) throw new LabloomError({ kind: "feed-invalid-interval" });
        }
        if (!internal && isFeedSetting(id)) throw new LabloomError({ kind: "attribute-readonly" });
        const row = removing || optional && value === null ? null : { value: encodeValue(localDefinition, value) };
        for (const target of attributeTargets(localDefinition.type, removing ? null : values[id])) {
            if (target.kind === "file" && !workspace.database().select({ id: attachments.id }).from(attachments).where(eq(attachments.id, target.id)).get()) throw new LabloomError({ kind: "attachment-missing" });
        }
        return { id, definition: localDefinition, row };
    });
    validateOwnership(pageId, prepared);
    const start = prepared.find(value => value.id === "schedule_start"), end = prepared.find(value => value.id === "schedule_end");
    if (start || end) {
        const stored = statement("SELECT value FROM page_attrs WHERE page_id=? AND attr_id=?");
        const first = (start ? start.row : stored.get(pageId, "schedule_start") as PreparedValue["row"] | undefined)?.value;
        const last = (end ? end.row : stored.get(pageId, "schedule_end") as PreparedValue["row"] | undefined)?.value;
        if (typeof first === "number" && typeof last === "number" && last < first) throw new LabloomError({ kind: "schedule-end-before-start" });
    }
    return prepared;
}

function validateOwnership(pageId: string, values: PreparedValue[]): void {
    const value = values.find(value => value.id === "paper_annotations");
    if (!value?.row) return;
    for (const target of attributeTargets(value.definition.type, decodeValue(value.definition, value.row.value))) {
        if (statement(`SELECT 1 FROM link_refs WHERE source_kind='page' AND source_field='paper_annotations'
            AND target_kind=? AND target_id=? AND source_id<>? LIMIT 1`).get(target.kind, target.id, pageId)) throw new LabloomError({ kind: "annotation-owned" });
        if (!statement("SELECT 1 FROM pages WHERE id=? AND kind='annotation'").get(target.id)) throw new LabloomError({ kind: "annotation-unavailable" });
    }
}

function persistValues(pageId: string, values: PreparedValue[]): void {
    workspace.requireWorkspace();
    for (const { id, definition, row } of values) {
        if (!row) statement("DELETE FROM page_attrs WHERE page_id=? AND attr_id=?").run(pageId, id);
        else statement("INSERT INTO page_attrs(page_id,attr_id,value) VALUES (?,?,?) ON CONFLICT(page_id,attr_id) DO UPDATE SET value=excluded.value").run(pageId, id, typeof row.value === "number" && Number.isSafeInteger(row.value) ? BigInt(row.value) : row.value);
        if (attributeTargetKind(definition.type)) {
            workspace.database().$client.prepare("DELETE FROM link_refs WHERE source_kind='page' AND source_id=? AND source_field=?").run(pageId, id);
            const insert = workspace.database().$client.prepare("INSERT INTO link_refs(source_kind,source_id,source_field,target_kind,target_id) VALUES ('page',?,?,?,?)");
            for (const target of attributeTargets(definition.type, row ? decodeValue(definition, row.value) : null)) insert.run(pageId, id, target.kind, target.id);
        }
    }
}

export function initializePage(pageId: string): void {
    workspace.requireWorkspace();
    workspace.database().$client.transaction(() => {
        const page = workspace.database().select({ kind: pages.kind }).from(pages).where(eq(pages.id, pageId)).get();
        if (!page || !pageKinds.includes(page.kind as PageKind)) throw new LabloomError({ kind: "page-unavailable" });
        const insert = workspace.database().$client.prepare("INSERT OR IGNORE INTO page_attrs(page_id,attr_id,value) VALUES (?,?,?)");
        for (const id of builtinAttrsByPageKind[page.kind as PageKind]) {
            if (optionalBuiltinValues.has(id)) continue;
            const localDefinition = definition(id);
            const value = encodeValue(localDefinition, defaultValue(localDefinition.type));
            insert.run(pageId, id, typeof value === "number" && Number.isSafeInteger(value) ? BigInt(value) : value);
        }
    })();
}

function prepareDefinition(id: string, input: AttributeDefinition | null, before: AttributeDefinition | undefined,
    origin: "workspace" | "page-package"): AttributeDefinition | null {
    if (input) {
        const options = input.metadata?.options, grouped = input.type === "status";
        if (before && before.type !== input.type && (grouped || before.type === "status") && record(input.metadata) && Array.isArray(options)) {
            const normalized = options.map(option => {
                if (!record(option)) return option;
                if (grouped) return option.group === undefined ? { ...option, group: "incomplete" as const } : option;
                return omit(option, "group");
            });
            input = { ...input, metadata: { ...input.metadata, options: normalized } };
        }
        validateDefinition(input);
        if (id !== input.id) throw new LabloomError({ kind: "attribute-id-immutable" });
        const targetOptions = input.metadata.options;
        if (before?.type === "select" && input.type === "multiselect"
            && before.metadata.options?.some(option => !targetOptions?.some(target => target.id === option.id))) {
            throw new LabloomError({ kind: "attribute-conversion-options" });
        }
    }
    if (isBuiltin(id)) {
        const base = builtinAttrs[id];
        if (!input || input.type !== base.type) throw new LabloomError({ kind: "attribute-builtin-immutable" });
        if (input.name !== base.name || !!input.hidden !== ("hidden" in base && base.hidden) || !!input.readonly !== ("readonly" in base && base.readonly)) throw new LabloomError({ kind: "attribute-builtin-permissions" });
        if (!editableBuiltinMetadata(id) && fingerprint(input.metadata) !== fingerprint(base.metadata)) throw new LabloomError({ kind: "attribute-fixed-metadata" });
    }
    else {
        if (input?.type === "recurrence" || input?.type === "repeat-rule") throw new LabloomError({ kind: "attribute-recurrence-reserved" });
        if (!before && !(id.startsWith("custom:") && validUUID(id.slice(7))) && !(origin === "page-package" && isStarterAttribute(id)))
            throw new LabloomError({ kind: "attribute-invalid-id" });
        if (input && (input.hidden !== undefined || input.readonly !== undefined)) throw new LabloomError({ kind: "attribute-custom-permissions" });
    }
    return input;
}

function backupName(name: string): string {
    const base = t("attributes.backupName", { name });
    const names = new Set(workspace.database().select({ name: attrsMeta.name }).from(attrsMeta).all().map(row => row.name));
    for (const definition of Object.values(builtinAttrs)) names.add(definition.name);
    let candidate = base;
    for (let number = 2; names.has(candidate); number++) candidate = t("attributes.numberedBackupName", { name: base, number });
    return candidate;
}

function storeDefinition(definition: AttributeDefinition, replace: boolean): void {
    const { id, type } = definition;
    const name = isBuiltin(id) ? null : definition.name;
    const metadata = isBuiltin(id) && !editableBuiltinMetadata(id) ? {} : definition.metadata;
    const insert = workspace.database().insert(attrsMeta).values({ id, type, name, metadata });
    if (replace) insert.onConflictDoUpdate({ target: attrsMeta.id, set: { type, name, metadata } }).run();
    else insert.run();
}

// Prepare and persist within the same transaction so the confirmation describes the rows being written.
export function prepareDefinitionChange(id: string, input: AttributeDefinition | null, origin: "workspace" | "page-package" = "workspace"): {
    impact: AttributeImpact;
    before: AttributeDefinition | undefined;
    next: AttributeDefinition | null;
    owners: string[];
    values: ReadonlyMap<string, { from: AttributeValue; to: AttributeValue }>;
    persist: (backup?: AttributeDefinition) => void;
} {
    workspace.requireWorkspace();
    const row = byId(id), before = row ? resolveAttributeDefinition(row) : undefined;
    const next = prepareDefinition(id, input, before, origin);
    const rows = workspace.database().select().from(pageAttrs).where(eq(pageAttrs.attrId, id)).orderBy(pageAttrs.pageId).all();
    const zone = resolveTimeZone(workspace.timeZone());
    const retyping = !!before && !!next && before.type !== next.type;
    const values = rows.map(row => {
        if (!before) throw new LabloomError({ kind: "attribute-missing" });
        const from = decodeValue(before, row.value);
        const to = next ? convertValue(before, next, from) : null;
        if (retyping) prepareValues(row.pageId, { [id]: from }, [], true);
        return { ...row, from, to, affected: !next || retyping || encodeValue(next, to) !== row.value };
    });
    const affected = values.filter(row => row.affected);
    const named = affected.length ? statement(`SELECT p.id, knowledge_text(b.type,b.content) AS title, d.value AS deleted
        FROM pages p JOIN blocks b ON b.id=p.title_block_id JOIN page_attrs d ON d.page_id=p.id AND d.attr_id='deleted'
        WHERE p.id IN (SELECT value FROM json_each(?)) ORDER BY p.id`).all(JSON.stringify(affected.map(row => row.pageId))) as
        { id: string; title: string; deleted: number }[] : [];
    const names = new Map(named.map(row => [row.id, row]));
    const pagesAffected = affected.map(row => {
        const page = names.get(row.pageId);
        return { id: row.pageId, title: page?.title ?? "", recycled: page?.deleted === 1 };
    });
    let conversion: AttributeImpact["conversion"];
    if (retyping) {
        const preserve = retainsValues(before.type, next.type);
        conversion = { mode: preserve ? "preserve" : "reset", from: before, to: next, values: values.map(({ from, to }) => ({ from, to })),
            names: targetNames(values.flatMap(({ from, to }) => [[before, from], [next, to]])),
            ...(preserve ? {} : { backupName: backupName(before.name) }) };
        if (isTimeType(before.type)) {
            conversion.reminders = Number(statement("SELECT COUNT(*) FROM timers WHERE attr_id=?").pluck().get(id));
            conversion.repeatRules = Number(statement(`SELECT COUNT(*) FROM page_attrs WHERE attr_id='repeat_rule'
                AND json_extract(value,'$.field')=?`).pluck().get(id));
        }
    }
    const impact: AttributeImpact = { token: fingerprint({ id, input: next, before: row ?? null, rows, zone, pagesAffected, conversion }),
        pages: pagesAffected, conversion };
    function persist(backup?: AttributeDefinition): void {
        if (backup) {
            storeDefinition(backup, false);
            for (const row of values) persistValues(row.pageId, prepareValues(row.pageId, { [backup.id]: row.from }, [], true));
        }
        if (!next) {
            workspace.database().delete(pageAttrs).where(eq(pageAttrs.attrId, id)).run();
            workspace.database().delete(attrsMeta).where(eq(attrsMeta.id, id)).run();
        }
        else {
            if (before && attributeTargetKind(before.type) && !attributeTargetKind(next.type)) workspace.database().$client.prepare("DELETE FROM link_refs WHERE source_kind='page' AND source_field=?").run(id);
            storeDefinition(next, true);
            for (const row of affected) persistValues(row.pageId, prepareValues(row.pageId, { [id]: row.to }, [], true));
        }
        for (const page of impact.pages) persistValues(page.id, prepareValues(page.id, { modified_at: workspace.seconds() }, [], true));
    }
    return { impact, before, next, owners: rows.map(row => row.pageId),
        values: new Map(values.map(({ pageId, from, to }) => [pageId, { from, to }])), persist };
}

export function persistDefinition(id: string, input: AttributeDefinition | null, token?: string): AttributeImpact | null {
    workspace.requireWorkspace();
    return workspace.database().$client.transaction(() => {
        const change = prepareDefinitionChange(id, input);
        if ((token !== undefined || change.impact.pages.length || change.impact.conversion) && token !== change.impact.token) return change.impact;
        change.persist();
        return null;
    })();
}