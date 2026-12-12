import { isBuiltin } from "../../shared/attrs/builtins";
import { decodeValue, emptyValue, nullable } from "../../shared/attrs/values";
import { isTimeType, resolveTimeZone, secondsToDay, secondsToMinute, timeToSeconds } from "../../shared/content/time";
import { LabloomError } from "../../shared/failure";
import { type AttributeDefinition, type AttributeValue } from "../../shared/types/attributes";
import { type CommitResult } from "../../shared/types/content";
import { type BoardMove } from "../../shared/workspace/viewBlock";
import { canGroup, groupGranularity, type GroupGranularity, type GroupValue } from "../../shared/workspace/query";
import { dateGroup, groupDateValue } from "../../shared/workspace/queryTime";
import * as settings from "../settings/store";
import * as workspace from "../workspaceState";
import { definitions } from "./attributes";
import { EditChanges } from "./changes";
import * as commit from "./commit";
import { statement, viewBlock } from "./records";

function movedValue(def: AttributeDefinition, before: AttributeValue, from: GroupValue, to: GroupValue,
    zone: string, weekStartsOn: 0 | 1, granularity?: GroupGranularity): AttributeValue | undefined {
    if (def.type === "multiselect" || def.type === "page-links") {
        const values = Array.isArray(before) ? before : [];
        if (from === null ? values.length : !values.includes(from)) return undefined;
        const other = values.filter(value => value !== from);
        return to === null || other.includes(to) ? other : [...other, to] as AttributeValue;
    }
    if (isTimeType(def.type)) {
        const unit = groupGranularity(def.type, granularity);
        const previous = typeof before === "number" ? dateGroup(before, def.type, unit, zone, weekStartsOn) : null;
        if (previous !== from) return undefined;
        if (to === null) return null;
        if (typeof to !== "number" || dateGroup(groupDateValue(to, def.type, unit, zone, weekStartsOn), def.type, unit, zone, weekStartsOn) !== to) throw invalidMove();
        return typeof before === "number" && (def.type === "minute" || def.type === "hour")
            ? timeToSeconds("minute", secondsToDay(to) + " " + secondsToMinute(before, zone).slice(-5), zone)
            : groupDateValue(to, def.type, unit, zone, weekStartsOn);
    }
    if (before !== from) return undefined;
    return to === null && nullable(def.type) ? emptyValue(def.type) : to;
}

function invalidMove(): LabloomError {
    return new LabloomError({ kind: "board-invalid-move" });
}

export function moveViewCards(input: BoardMove, confirmation?: string, writeId?: string): CommitResult {
    const { pageId, blockId, cards, to } = input, source = { kind: "page", id: pageId } as const;
    return commit.edit({ history: source, confirmation, writeId }, () => {
        const view = viewBlock(pageId, blockId)?.payload.view, group = view?.query.group;
        if (view?.type !== "board" || group?.field.kind !== "attribute") throw invalidMove();
        const { id } = group.field, def = definitions().find(def => def.id === id);
        if (!def || def.hidden || def.readonly || id === "deleted" || !canGroup(def.type)) throw invalidMove();
        if (to !== null && (def.type === "page-link" || def.type === "page-links") &&
            (typeof to !== "string" || !statement("SELECT 1 FROM pages WHERE id=?").get(to))) throw invalidMove();
        const { weekStartsOn } = settings.get().settings.time;
        const zone = resolveTimeZone(workspace.timeZone()), plan = new EditChanges();
        const unique = new Map(cards.map(card => [card.id, card.from]));
        const ids = [...unique.keys()].filter(page => unique.get(page) !== to);
        const values = statement(`SELECT j.value AS id, a.value, d.value AS deleted FROM json_each(?) j
            LEFT JOIN page_attrs d ON d.page_id=j.value AND d.attr_id='deleted'
            LEFT JOIN page_attrs a ON a.page_id=j.value AND a.attr_id=?`).all(JSON.stringify(ids), id) as
            { id: string; value: string | number | null; deleted: number | null }[];
        for (const { id: page, value: old, deleted } of values) {
            const from = unique.get(page)!;
            if (deleted !== 0) throw invalidMove();
            const before = old === null ? null : decodeValue(def, old);
            const value = movedValue(def, before, from, to, zone, weekStartsOn, group.granularity);
            if (value === undefined || JSON.stringify(value) === JSON.stringify(before)) continue;
            if (value === null && !nullable(def.type)) {
                if (isBuiltin(id)) throw invalidMove();
                plan.attributes(page, {}, [id]);
            }
            else plan.attributes(page, { [id]: value });
            plan.touches.add(page);
        }
        return commit.finish(plan, pageId, 0, { action: input });
    });
}