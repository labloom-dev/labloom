import { isBuiltin } from "../../shared/attrs/builtins";
import {
    changeRepeatTime, isRepeatPrecision, nextAllowedRepeatDay, nextRepeatAfter, repeatAllows, repeatDate, repeatDateFromValue, repeatDay,
    sameCadence, shiftedRepeatTime, validRepeatSettings, type RepeatDate, type RepeatRule, type RepeatSettings, type RepeatTime
} from "../../shared/content/repeat";
import { isTimeType, resolveTimeZone, validTimeSeconds } from "../../shared/content/time";
import { LabloomError } from "../../shared/failure";
import { type HistorySource } from "../../shared/history/ipc";
import { type RepeatEdit, type RepeatView } from "../../shared/pages/ipc";
import { type AttributeDefinition, type AttributeValue } from "../../shared/types/attributes";
import * as settings from "../settings/store";
import * as workspace from "../workspaceState";
import * as attrs from "./attributes";
import { EditChanges } from "./changes";
import * as commit from "./commit";
import { copyPage } from "./copyPage";
import * as data from "./records";
import { reminderTimersDue } from "./events";
import { valueHistoryKey } from "./historyState";
import { armUpcomingReminders, recalculate } from "./timerState";

const fields = ["repeat_rule", "repeat_series", "deleted"];
type TargetSeries = { id: string; rule: RepeatRule | null; deleted: boolean };

function series(pageId: string): TargetSeries | undefined {
    const page = data.valuesFor([pageId], fields).get(pageId);
    if (!page) return undefined;
    if (page.repeat_rule) return { id: pageId, rule: page.repeat_rule as RepeatRule, deleted: !!page.deleted };
    const id = page.repeat_series;
    if (typeof id !== "string") return undefined;
    const target = data.valuesFor([id], fields).get(id);
    return target && !target.repeat_series ? { id, rule: (target.repeat_rule as RepeatRule | undefined) ?? null, deleted: !!target.deleted } : undefined;
}

function snapshot(pageId: string, field: string): RepeatView {
    if (data.writable(pageId).kind !== "editable") throw new LabloomError({ kind: "repeat-unavailable" });
    const definition = attrs.definition(field), target = series(pageId), rule = target?.rule ?? null, now = workspace.seconds();
    if (isBuiltin(field) || !isRepeatPrecision(definition.type) || rule && (rule.field !== field || target?.deleted)) {
        throw new LabloomError({ kind: "repeat-unavailable" });
    }
    if (!rule) {
        const value = data.valuesFor([pageId], [field]).get(pageId)?.[field];
        if (typeof value !== "number") throw new LabloomError({ kind: "repeat-unavailable" });
        return {
            version: null, rule, seriesId: target?.deleted ? null : target?.id ?? null, now, value,
            zone: resolveTimeZone(workspace.timeZone()), weekStartsOn: settings.get().settings.time.weekStartsOn,
            next: null, previousAt: null, pendingId: null
        };
    }
    const latest = rule.progress;
    const values = latest.at > now ? data.valuesFor([latest.id], [field, "deleted", "repeat_series"]).get(latest.id) : undefined;
    const pending = values?.repeat_series === target?.id && !values?.deleted;
    const next = pending
        ? (typeof values?.[field] === "number" ? repeatDateFromValue(rule, values[field]) : repeatDate(rule, latest.day))
        : nextRepeatAfter(rule, Math.max(now, latest.at, rule.skippedThrough ?? now), latest.day);
    return {
        version: attrs.fingerprint(rule), rule, seriesId: target!.id, now, value: null, zone: rule.zone, weekStartsOn: rule.weekStartsOn,
        next, previousAt: pending ? latest.before : Math.max(latest.at, rule.skippedThrough ?? latest.at), pendingId: pending ? latest.id : null
    };
}

export function readRepeat(pageId: string, field: string): RepeatView {
    return snapshot(pageId, field);
}

function timeValues(pageId: string, rule: RepeatRule, day: number): Record<string, AttributeValue> {
    const attached = data.valuesFor([pageId], Object.keys(rule.times)).get(pageId) ?? {};
    return Object.fromEntries(attrs.definitions().flatMap(def => {
        const time = rule.times[def.id];
        return time && time.precision === def.type && Object.hasOwn(attached, def.id)
            ? [[def.id, shiftedRepeatTime(rule, time, day)]] : [];
    }));
}

function templateValues(values: Record<string, AttributeValue>, definitions: AttributeDefinition[]): Record<string, AttributeValue> {
    const output: Record<string, AttributeValue> = {};
    for (const def of definitions) {
        if (!Object.hasOwn(values, def.id)) continue;
        if (!isBuiltin(def.id) && isTimeType(def.type)) output[def.id] = null;
        if (def.type === "status" && def.metadata.options?.some(option => option.id === values[def.id] && option.group === "complete")) {
            output[def.id] = def.metadata.options?.find(option => option.group === "incomplete")?.id ?? null;
        }
    }
    return output;
}

function writeValues(context: commit.Context, pageId: string, values: Record<string, AttributeValue>): void {
    const plan = new EditChanges();
    plan.attributes(pageId, values, [], true);
    context.persist(plan, pageId);
}

function makeOccurrence(context: commit.Context, seriesId: string, rule: RepeatRule, date: RepeatDate): RepeatRule {
    const id = copyPage(context, seriesId, { values: { ...timeValues(seriesId, rule, date.day), repeat_series: seriesId } });
    if (date.at > workspace.seconds() && armUpcomingReminders(id)) context.after(reminderTimersDue);
    const { skippedThrough, ...active } = rule;
    return { ...active, progress: { day: date.day, at: date.at, id, before: Math.max(rule.progress.at, skippedThrough ?? rule.progress.at), count: rule.progress.count + 1 } };
}

function validateEnd(settings: RepeatSettings, date: RepeatDate | null, count: number): void {
    if (settings.end.kind === "date" && date && settings.end.day < date.day) throw new LabloomError({ kind: "repeat-end-before-next" });
    if (settings.end.kind === "count" && BigInt(settings.end.count) < count) throw new LabloomError({ kind: "repeat-end-count" });
}

function start(context: commit.Context, pageId: string, field: string, view: RepeatView, settings: RepeatSettings): void {
    const values = data.valuesFor([pageId]).get(pageId)!, definitions = attrs.definitions(), times: RepeatRule["times"] = {};
    const def = definitions.find(def => def.id === field)!;
    if (!isRepeatPrecision(def.type) || view.value === null) throw new LabloomError({ kind: "repeat-unavailable" });
    for (const def of definitions) {
        const value = values[def.id];
        if (!isBuiltin(def.id) && isTimeType(def.type) && typeof value === "number") {
            const time: RepeatTime = { precision: def.type, value };
            times[def.id] = time;
        }
    }
    const day = repeatDay(def.type, view.value, view.zone);
    let rule: RepeatRule = {
        field, precision: def.type, zone: view.zone, weekStartsOn: view.weekStartsOn, settings, times,
        anchorDay: day, originDay: day, clockShift: 0,
        progress: { day, at: 0, id: pageId, before: null, count: 1 }
    };
    const first = repeatDateFromValue(rule, view.value);
    rule.progress.at = first.at;
    validateEnd(settings, first, 1);
    let seriesId = view.seriesId;
    const cleared = templateValues(values, definitions);
    if (seriesId) {
        const template = data.valuesFor([seriesId]).get(seriesId)!;
        const timeFields = Object.fromEntries(Object.keys(times).map(id => [id, null]));
        writeValues(context, seriesId, { ...templateValues(template, definitions), ...timeFields });
    }
    else seriesId = copyPage(context, pageId, { values: cleared });
    writeValues(context, pageId, { repeat_series: seriesId });
    if (first.at <= view.now) {
        const next = nextRepeatAfter(rule, view.now, day);
        if (next && repeatAllows(settings.end, next.day, 1)) rule = makeOccurrence(context, seriesId, rule, next);
        else if (nextAllowedRepeatDay(rule) !== null) rule.skippedThrough = view.now;
    }
    writeValues(context, seriesId, { repeat_rule: rule });
}

function edit(context: commit.Context, view: RepeatView, input: RepeatEdit): void {
    const previous = view.rule!, seriesId = view.seriesId!, changed = !sameCadence(previous.settings, input.settings);
    const timing = changed || input.next !== undefined;
    let rule = { ...previous, settings: input.settings };
    const laterThan = Math.max(view.now, view.previousAt ?? view.now);
    const pattern = changed ? nextRepeatAfter(rule, laterThan, view.pendingId ? undefined : rule.progress.day) : view.next;
    let next = pattern;
    if (input.next !== undefined) {
        if (!validTimeSeconds(rule.precision, input.next)) throw new LabloomError({ kind: "repeat-next-invalid" });
        next = repeatDateFromValue(rule, input.next);
        const intended = !changed && view.pendingId ? repeatDate(rule, rule.progress.day) : pattern;
        rule = changeRepeatTime(rule, intended, input.next);
    }
    if (timing && next && next.at <= laterThan) throw new LabloomError({ kind: "repeat-next-invalid" });
    validateEnd(input.settings, next, rule.progress.count);
    if (timing && next && view.pendingId) {
        writeValues(context, view.pendingId, timeValues(seriesId, rule, next.day));
        rule = { ...rule, progress: { ...rule.progress, day: next.day, at: next.at } };
    }
    else if (next && !view.pendingId && (timing || previous.progress.at <= view.now && nextAllowedRepeatDay(previous) === null)
        && repeatAllows(rule.settings.end, next.day, rule.progress.count)) {
        rule = makeOccurrence(context, seriesId, rule, next);
    }
    writeValues(context, seriesId, { repeat_rule: rule });
}

export function saveRepeat(pageId: string, field: string, input: RepeatEdit, source: HistorySource): void {
    commit.run({ history: source, directPage: pageId }, context => {
        const view = snapshot(pageId, field);
        if (input.version !== view.version) throw new LabloomError({ kind: "repeat-changed" });
        if (!validRepeatSettings(input.settings)) throw new LabloomError({ kind: "repeat-invalid" });
        if (view.rule) edit(context, view, input);
        else start(context, pageId, field, view, input.settings);
    });
}

export function stopRepeat(pageId: string, field: string, version: string, source: HistorySource): void {
    commit.run({ history: source, directPage: pageId }, context => {
        const state = snapshot(pageId, field);
        if (!state.rule || state.version !== version) throw new LabloomError({ kind: "repeat-changed" });
        writeValues(context, state.seriesId!, { repeat_rule: null });
    });
}

export function processRepeats(workspaceId: string): void {
    const session = workspace.requireWorkspace();
    if (session.info.id !== workspaceId) return;
    const due = data.statement(`SELECT t.page_id FROM timers t JOIN page_attrs d ON d.page_id=t.page_id AND d.attr_id='deleted' AND d.value=0
        WHERE t.attr_id='repeat_rule' AND t.due_at<=? ORDER BY t.due_at,t.page_id`).pluck().all(workspace.seconds()) as string[];
    for (const id of due) {
        try {
            commit.run({ history: false, updateModified: false }, context => {
                const now = workspace.seconds(), target = series(id);
                let rule = target?.id === id && !target.deleted ? target.rule : null;
                if (!rule || rule.progress.at > now) {
                    recalculate(id, ["repeat_rule"]);
                    context.skip();
                    return;
                }
                const previous = rule;
                while (rule.progress.at <= now) {
                    const day = nextAllowedRepeatDay(rule);
                    if (day === null) break;
                    rule = makeOccurrence(context, id, rule, repeatDate(rule, day));
                }
                if (rule === previous) {
                    recalculate(id, ["repeat_rule"]);
                    context.skip();
                    return;
                }
                writeValues(context, id, { repeat_rule: rule });
                context.invalidate([valueHistoryKey(id, "repeat_rule")]);
            });
        }
        catch (error) {
            console.error("Recurring page creation failed", id, error);
        }
    }
}

export function resumeRepeats(context: commit.Context, ids: string[]): void {
    if (!ids.length) return;
    const now = workspace.seconds(), pages = data.valuesFor(ids, ["repeat_rule", "deleted"]);
    for (const [id, page] of pages) {
        let rule = page.repeat_rule as RepeatRule | null;
        if (!rule || page.deleted || rule.progress.at > now) continue;
        const next = nextRepeatAfter(rule, now, rule.progress.day);
        if (next && repeatAllows(rule.settings.end, next.day, rule.progress.count)) {
            rule = makeOccurrence(context, id, rule, next);
            writeValues(context, id, { repeat_rule: rule });
        }

        else if (nextAllowedRepeatDay(rule) !== null) {
            // Remember the gap even when the series expired during its stay in the bin.
            writeValues(context, id, { repeat_rule: { ...rule, skippedThrough: now } });
        }
    }
}

export function clearRulesForMissingField(context: commit.Context, field: string): void {
    const ids = data.statement(`SELECT page_id FROM page_attrs WHERE attr_id='repeat_rule' AND value IS NOT NULL
        AND json_extract(value,'$.field')=?`).pluck().all(field) as string[];
    for (const id of ids) {
        writeValues(context, id, { repeat_rule: null });
        context.invalidate([valueHistoryKey(id, "repeat_rule")]);
    }
}