import { LabloomError } from "../../shared/failure";
import { type ExternalLink, type PackagePage } from "../../shared/pagePackage/types";
import { type AttributeValue } from "../../shared/types/attributes";
import { type ContentBlock, type Target } from "../../shared/types/content";
import { type ViewField } from "../../shared/workspace/query";
import { type ImportDefinitions } from "./definitions";

type Removed = { page: string; attribute: string; target: string };
type Remapping = {
    pages: Map<string, string>;
    blocks: Map<string, string>;
    files: Map<string, string>;
    definitions: ImportDefinitions["mapped"];
    external: ExternalLink[];
    presentPage: (id: string) => boolean;
};

const excludedAttributes = new Set(["deleted", "recycle_reason", "recycled_at", "pinned", "repeat_rule", "repeat_series", "reading_position"]);
function targetKey(target: Target): string {
    return target.kind + ":" + target.id;
}

export function createImportRemap({ pages, blocks, files, definitions, external, presentPage }: Remapping): {
    block(input: ContentBlock): ContentBlock;
    attributes(input: PackagePage, modified: number): Record<string, AttributeValue>;
    removed: Removed[];
} {
    const externalNames = new Map(external.map(target => [targetKey(target), target.name]));
    const removed: Removed[] = [];
    const attributeId = (id: string): string => definitions.get(id)?.local.id ?? id;
    const targetId = (target: Target): string | undefined => (target.kind === "page" ? pages : blocks).get(target.id);
    const replaceTarget = (target: Target): Target => ({ ...target, id: targetId(target) ?? target.id });
    const field = (input: ViewField): ViewField => input.kind === "attribute" ? { ...input, id: attributeId(input.id) } : input;
    function queryValue<T>(attrId: string, value: T): T | string {
        if (typeof value !== "string") return value;
        const definition = definitions.get(attrId);
        if (definition?.local.type === "page-link" || definition?.local.type === "page-links") return pages.get(value) ?? value;
        if (definition?.local.type === "file" || definition?.local.type === "files") return files.get(value) ?? value;
        return definition?.options.get(value) ?? value;
    }
    function block(input: ContentBlock): ContentBlock {
        const payload = {
            ...input.payload,
            inline: input.payload.inline.map(node => {
                if (node.type !== "inlineReference") return node;
                const { target, label } = node.attrs;
                return { ...node, attrs: { target: replaceTarget(target), label: label || externalNames.get(targetKey(target)) || "" } };
            })
        };
        if (payload.target) {
            if (targetId(payload.target)) delete payload.referenceLabel;
            else payload.referenceLabel = externalNames.get(targetKey(payload.target)) ?? payload.referenceLabel;
            payload.target = replaceTarget(payload.target);
            if (payload.referenceLabel === undefined) delete payload.referenceLabel;
        }
        if (payload.media?.fileId) {
            const fileId = files.get(payload.media.fileId);
            if (!fileId) throw new LabloomError({ kind: "attachment-missing" });
            payload.media = { ...payload.media, fileId };
        }
        if (payload.view) {
            const view = payload.view, { query, calendar } = view, group = query.group;
            const groupAttr = group?.field.kind === "attribute" ? group.field.id : undefined;
            payload.view = {
                ...view,
                columns: view.columns.map(column => ({ ...column, id: attributeId(column.id) })),
                query: {
                    conditions: query.conditions.map(condition => ({
                        ...condition, field: field(condition.field),
                        values: condition.field.kind === "attribute" ? remapConditionValues(condition.field.id, condition.values) : condition.values
                    })),
                    sort: query.sort.map(sort => ({ ...sort, field: field(sort.field) })),
                    ...(group ? { group: { ...group, field: field(group.field), collapsed: groupAttr
                        ? [...new Set(group.collapsed.map(value => queryValue(groupAttr, value)))] : group.collapsed } } : {})
                },
                ...(calendar ? { calendar: {
                    ...calendar, date: { ...calendar.date, id: attributeId(calendar.date.id) },
                    ...(calendar.start ? { start: { ...calendar.start, id: attributeId(calendar.start.id) } } : {}),
                    ...(calendar.end ? { end: { ...calendar.end, id: attributeId(calendar.end.id) } } : {}),
                    ...(calendar.status ? { status: { ...calendar.status, id: attributeId(calendar.status.id) } } : {})
                } } : {})
            };
        }
        return { ...input, id: blocks.get(input.id)!, children: input.children.map(id => blocks.get(id)!), payload };
    }

    function remapConditionValues<T>(id: string, values: T[]): (string | T)[] {
        const mapped = values.map(value => queryValue(id, value));
        const type = definitions.get(id)?.local.type;
        return type === "select" || type === "status" || type === "multiselect" ? [...new Set(mapped)] : mapped;
    }
    function attributes(input: PackagePage, modified: number): Record<string, AttributeValue> {
        const result: Record<string, AttributeValue> = {};
        for (const [sourceId, value] of Object.entries(input.attributes)) {
            if (excludedAttributes.has(sourceId)) continue;
            const definition = definitions.get(sourceId);
            if (!definition) throw new LabloomError({ kind: "attribute-missing" });
            const { local, options } = definition;
            let mapped = value;
            if (local.type === "page-link" || local.type === "page-links") {
                const mapPage = (id: string): string | null => {
                    const assigned = pages.get(id);
                    if (assigned) return assigned;
                    if (presentPage(id)) return id;
                    removed.push({ page: input.title, attribute: local.name, target: externalNames.get("page:" + id) ?? id });
                    return null;
                };
                if (typeof value === "string") mapped = mapPage(value);
                else if (Array.isArray(value)) mapped = value.map(id => mapPage(String(id))).filter(id => id !== null);
            }
            else if (local.type === "file" || local.type === "files") {
                const mapFile = (id: string): string => {
                    const target = files.get(id);
                    if (!target) throw new LabloomError({ kind: "attachment-missing" });
                    return target;
                };
                if (typeof value === "string") mapped = mapFile(value);
                else if (Array.isArray(value)) mapped = value.map(id => mapFile(String(id)));
            }
            else if (options.size && typeof value === "string") mapped = options.get(value) ?? value;
            else if (options.size && Array.isArray(value)) mapped = [...new Set(value.map(id => options.get(String(id)) ?? id))];
            result[local.id] = mapped;
        }
        return { ...result, modified_at: modified };
    }
    return { block, attributes, removed };
}