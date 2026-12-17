import { randomUUID } from "node:crypto";
import { LabloomError } from "../../shared/failure";
import { blockText } from "../../shared/content/blocks";
import { type HistorySource } from "../../shared/history/ipc";
import { type AttributeValue } from "../../shared/types/attributes";
import { type ContentBlock, type Target } from "../../shared/types/content";
import { omit } from "../../shared/utils/omit";
import { t } from "../ui/i18n";
import * as workspace from "../workspaceState";
import * as attributes from "./attributes";
import { EditChanges } from "./changes";
import * as commit from "./commit";
import { reminderTimersDue } from "./events";
import * as data from "./records";
import * as timers from "./timerState";

export function copyPage(context: commit.Context, sourceId: string, options: {
    suffix?: string;
    values?: Record<string, AttributeValue>;
} = {}): string {
    if (data.writable(sourceId).kind !== "editable") throw new LabloomError({ kind: "page-copy-editable" });
    const source = data.get(sourceId), id = randomUUID(), titleId = randomUUID(), children: string[] = [];
    const first = new Map([[source.titleBlockId, titleId]]);
    const copies: ContentBlock[] = [{ ...source.blocks[source.titleBlockId], id: titleId }];
    const pending = source.children.map(blockId => ({ blockId, into: children })).reverse();
    while (pending.length) {
        const { blockId, into } = pending.pop()!;
        const block = source.blocks[blockId], copyId = randomUUID(), nested: string[] = [];
        into.push(copyId);
        if (!first.has(blockId)) first.set(blockId, copyId);
        copies.push({ ...block, id: copyId, children: nested });
        for (let index = block.children.length - 1; index >= 0; index--) pending.push({ blockId: block.children[index], into: nested });
    }

    const replaceTarget = (target: Target): Target => {
        const copyId = target.kind === "page" ? target.id === sourceId ? id : undefined : first.get(target.id);
        return copyId ? { ...target, id: copyId } : target;
    };
    const title = copies[0];
    if (options.suffix && blockText(title)) {
        title.payload = { ...title.payload, inline: [...title.payload.inline, { type: "text", text: options.suffix }] };
    }

    let pageFields: Set<string> | undefined;
    const plan = new EditChanges();
    data.statement("INSERT INTO blocks(id,type) VALUES (?,'title')").run(titleId);
    data.statement("INSERT INTO pages(id,kind,title_block_id) VALUES (?,'editable',?)").run(id, titleId);
    attributes.initializePage(id);
    for (const block of copies) {
        const payload = { ...block.payload, inline: block.payload.inline.map(node => node.type === "inlineReference"
            ? { ...node, attrs: { ...node.attrs, target: replaceTarget(node.attrs.target) } } : node) };
        if (payload.target) payload.target = replaceTarget(payload.target);
        if (payload.view) {
            const fields = pageFields ??= new Set(attributes.definitions().filter(def => def.type === "page-link" || def.type === "page-links").map(def => def.id));
            const { query } = payload.view;
            payload.view = { ...payload.view, query: { ...query, conditions: query.conditions.map(condition =>
                condition.field.kind === "attribute" && fields.has(condition.field.id)
                    ? { ...condition, values: condition.values.map(value => value === sourceId ? id : value) } : condition) } };
        }
        plan.putBlock({ ...block, payload });
    }
    plan.pageChildren(id, children);
    const now = workspace.seconds();
    plan.attributes(id, { ...omit(source.attributes, "deleted", "recycle_reason", "recycled_at", "pinned", "repeat_rule", "repeat_series"),
        ...options.values, independent: true, created_at: now, modified_at: now }, [], true);
    plan.seed({ kind: "page", id });
    plan.blocks.add(titleId);
    const key = "page:" + id;
    // Undo uses the same retention boundary as an ordinary page creation.
    context.persist(plan, id, {
        before: { [key]: { values: { independent: { value: 0 } } } },
        after: { [key]: { values: { independent: { value: 1 } } } }
    });
    if (timers.copyReminders(sourceId, id, options.values !== undefined)) context.after(reminderTimersDue);
    return id;
}

export function duplicate(ids: string[], source: HistorySource): string[] {
    return commit.run({ history: source }, context => {
        const unique = [...new Set(ids)];
        for (const id of unique) if (data.writable(id).kind !== "editable") throw new LabloomError({ kind: "page-copy-editable" });
        return unique.map(id => copyPage(context, id, { suffix: t("pageAction.copySuffix") }));
    });
}