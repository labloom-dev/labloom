import { isTimeType, resolveTimeZone, validTimeSeconds, type TimePrecision } from "../../shared/content/time";
import { nextAllowedRepeatDay, type RepeatRule } from "../../shared/content/repeat";
import { reminderDue } from "../../shared/content/timers";
import { LabloomError } from "../../shared/failure";
import { type AttributeDefinition } from "../../shared/types/attributes";
import { type Notice, type NoticeKey, type ReminderSetting, type ReminderTiming } from "../../shared/types/knowledge";
import { reconcileFeedTimer } from "../feed/schedule";
import * as workspace from "../workspaceState";
import * as attributes from "./attributes";
import * as data from "./records";

type TimerRow = {
    id: string;
    attrId: string;
    leadSeconds: number;
    exactAt: number | null;
    plannedAt: number | null;
    dueAt: number | null;
    pending: number;
    state: "enabled" | "disabled" | "expired";
};
type DueReminder = Pick<TimerRow, "id" | "attrId" | "leadSeconds" | "exactAt"> & { pageId: string; dueAt: number };

const reminderCondition = "attr_id NOT IN ('feed_refresh','repeat_rule')";
const columns = `id,attr_id AS attrId,lead_seconds AS leadSeconds,exact_at AS exactAt,
    planned_at AS plannedAt,due_at AS dueAt,pending,state`;

function invalidWallTime(error: unknown): boolean {
    return error instanceof LabloomError && ["time-dst-gap", "time-dst-overlap"].includes(error.failure.kind);
}

function timingOf(row: TimerRow): ReminderTiming {
    return row.exactAt === null ? { kind: "relative", leadSeconds: row.leadSeconds } : { kind: "absolute", at: row.exactAt };
}

function timingValues(timing: ReminderTiming): { lead: number; exactAt: number | null } {
    if (timing.kind === "absolute" && validTimeSeconds("minute", timing.at)) return { lead: 0, exactAt: timing.at };
    if (timing.kind === "relative" && Number.isSafeInteger(timing.leadSeconds) && timing.leadSeconds >= 0) return { lead: timing.leadSeconds, exactAt: null };
    throw new LabloomError({ kind: "timer-invalid-settings" });
}

function calculateDue(type: TimePrecision, value: unknown, timing: ReminderTiming): number | null {
    if (typeof value !== "number") return null;
    if (timing.kind === "absolute") return timing.at;
    return reminderDue(type, value, timing.leadSeconds, resolveTimeZone(workspace.timeZone()), workspace.dateReminderTime());
}

function target(pageId: string, attrId: string): { type: TimePrecision; value: number | null } {
    const definition = attributes.definition(attrId);
    if (!isTimeType(definition.type)) throw new LabloomError({ kind: "timer-attribute-unavailable" });
    const page = data.valuesFor([pageId]).get(pageId);
    if (!page || !Object.hasOwn(page, attrId)) throw new LabloomError({ kind: "timer-attribute-missing" });
    return { type: definition.type, value: page[attrId] as number | null };
}

export function preview(pageId: string, attrId: string, timing: ReminderTiming): number | null {
    data.header(pageId);
    timingValues(timing);
    const { type, value } = target(pageId, attrId);
    const due = calculateDue(type, value, timing);
    if (due !== null && !validTimeSeconds("minute", due)) throw new LabloomError({ kind: "timer-invalid-settings" });
    return due;
}

export function settings(pageId: string): Record<string, ReminderSetting[]> {
    data.header(pageId);
    const result: Record<string, ReminderSetting[]> = {};
    const rows = data.statement(`SELECT ${columns} FROM timers WHERE page_id=? AND ${reminderCondition}
        ORDER BY attr_id,exact_at,lead_seconds,id`).all(pageId) as TimerRow[];
    const time = workspace.seconds();
    for (const row of rows) {
        const scheduled = row.pending && row.plannedAt !== null && (row.dueAt !== null || row.plannedAt > time);
        (result[row.attrId] ??= []).push({
            id: row.id, timing: timingOf(row), dueAt: row.plannedAt, enabled: row.state === "enabled",
            status: row.state === "enabled" ? scheduled ? "scheduled" : "elapsed" : row.state
        });
    }
    return result;
}

export function copyReminders(sourceId: string, pageId: string, repeating: boolean): boolean {
    const inserted = data.statement(`INSERT INTO timers(page_id,attr_id,lead_seconds,exact_at,planned_at,state)
        SELECT ?,t.attr_id,t.lead_seconds,t.exact_at,CASE WHEN t.state='enabled' THEN NULL ELSE t.planned_at END,t.state
        FROM timers t JOIN attrs_meta a ON a.id=t.attr_id JOIN page_attrs p ON p.page_id=? AND p.attr_id=t.attr_id
        WHERE t.page_id=? AND a.type IN ('minute','hour','day','month','year') AND (?=0 OR t.exact_at IS NULL)`)
        .run(pageId, pageId, sourceId, +repeating);
    if (inserted.changes) recalculate(pageId, undefined, { generatedOccurrence: repeating });
    return !!inserted.changes;
}

export function set(pageId: string, attrId: string, timing: ReminderTiming, enabled: boolean, id?: string, expectedDueAt?: number): boolean {
    const { lead, exactAt } = timingValues(timing);
    if (typeof enabled !== "boolean") throw new LabloomError({ kind: "timer-invalid-settings" });
    data.writable(pageId);
    const { type, value } = target(pageId, attrId);
    const matching = data.statement(`SELECT ${columns} FROM timers WHERE page_id=? AND attr_id=? AND lead_seconds=? AND exact_at IS ?`)
        .get(pageId, attrId, lead, exactAt) as TimerRow | undefined;
    const row = id === undefined ? matching
        : data.statement(`SELECT ${columns} FROM timers WHERE id=? AND page_id=? AND attr_id=?`).get(id, pageId, attrId) as TimerRow | undefined;
    if (id !== undefined && (!row || matching && matching.id !== row.id)) throw new LabloomError({ kind: "timer-invalid-settings" });
    if (!enabled) return !!(row && data.statement("UPDATE timers SET state='disabled',due_at=NULL,pending=0 WHERE id=? AND state<>'disabled'").run(row.id).changes);
    const at = calculateDue(type, value, timing);
    if (at === null || at <= workspace.seconds()) throw new LabloomError({ kind: "timer-due-in-past" });
    if (!validTimeSeconds("minute", at)) throw new LabloomError({ kind: "timer-invalid-settings" });
    if (expectedDueAt !== undefined && at !== expectedDueAt) throw new LabloomError({ kind: "timer-invalid-settings" });
    const due = completed(pageId) ? null : at;
    if (row) {
        if (row.state === "enabled" && row.pending && row.plannedAt === at && matching?.id === row.id) return false;
        data.statement(`UPDATE timers SET id=lower(hex(randomblob(16))),lead_seconds=?,exact_at=?,planned_at=?,due_at=?,pending=1,state='enabled'
            WHERE id=?`).run(lead, exactAt, at, due, row.id);
    }
    else data.statement("INSERT INTO timers(page_id,attr_id,lead_seconds,exact_at,planned_at,due_at) VALUES (?,?,?,?,?,?)")
        .run(pageId, attrId, lead, exactAt, at, due);
    return true;
}

export function importDisabledReminder(pageId: string, attrId: string, timing: ReminderTiming): void {
    const { lead, exactAt } = timingValues(timing);
    target(pageId, attrId);
    data.statement("INSERT INTO timers(page_id,attr_id,lead_seconds,exact_at,planned_at,state,pending) VALUES (?,?,?,?,NULL,'disabled',0)")
        .run(pageId, attrId, lead, exactAt);
}

export function remove(pageId: string, attrId: string, id: string): void {
    data.writable(pageId);
    const deleted = data.statement(`DELETE FROM timers WHERE id=? AND page_id=? AND attr_id=? AND ${reminderCondition}`)
        .run(id, pageId, attrId);
    if (!deleted.changes) throw new LabloomError({ kind: "timer-plan-missing" });
}

function completed(pageId: string): boolean {
    return !!data.statement(`SELECT 1 FROM page_attrs v JOIN attrs_meta a ON a.id=v.attr_id, json_each(a.metadata,'$.options') o
        WHERE v.page_id=? AND a.type='status' AND o.value->>'$.id'=v.value AND o.value->>'$.group'='complete' LIMIT 1`).get(pageId);
}

export function recalculate(pageId: string, fields?: string[], options: { generatedOccurrence?: boolean; pendingRelativeOnly?: boolean } = {}): { changed: boolean; expired: boolean } {
    const all = !fields || fields.includes("deleted") || fields.some(id => data.statement("SELECT 1 FROM attrs_meta WHERE id=? AND type='status'").get(id));
    const feedChange = fields?.some(id => ["feed_url", "feed_status", "feed_refresh", "deleted"].includes(id));
    const repeatChange = !fields || fields.includes("repeat_rule") || fields.includes("deleted");
    const rows = data.statement(`SELECT ${columns} FROM timers WHERE page_id=? AND ${reminderCondition}`
        + (options.pendingRelativeOnly ? " AND pending=1 AND exact_at IS NULL" : "")
        + (all ? "" : " AND attr_id IN (SELECT value FROM json_each(?))")).all(...(all ? [pageId] : [pageId, JSON.stringify(fields)])) as TimerRow[];
    if (!rows.length && !feedChange && !repeatChange) return { changed: false, expired: false };
    const page = { ...data.header(pageId), attributes: data.valuesFor([pageId]).get(pageId)! };
    const time = workspace.seconds();
    if (repeatChange && page.kind === "editable") {
        const rule = page.attributes.repeat_rule as RepeatRule | null;
        const due = rule && !page.attributes.deleted && nextAllowedRepeatDay(rule) !== null ? rule.progress.at : null;
        if (due !== null) {
            data.statement(`INSERT INTO timers(page_id,attr_id,lead_seconds,due_at) VALUES (?,'repeat_rule',0,?)
                ON CONFLICT(page_id,attr_id,lead_seconds) WHERE exact_at IS NULL DO UPDATE SET due_at=excluded.due_at`).run(pageId, due);
        }
        else data.statement("DELETE FROM timers WHERE page_id=? AND attr_id='repeat_rule'").run(pageId);
    }
    const muted = rows.length > 0 && (page.attributes.deleted || completed(pageId));
    let changed = false, expired = false;
    for (const row of rows) {
        const definition = attributes.definition(row.attrId);
        if (!isTimeType(definition.type)) {
            data.statement("DELETE FROM timers WHERE id=?").run(row.id);
            changed = true;
            continue;
        }
        if (row.state !== "enabled") continue;
        let at = row.plannedAt, invalid = false;
        if ((!fields && (row.pending || row.plannedAt !== null)) || fields?.includes(row.attrId)) {
            try {
                at = calculateDue(definition.type, page.attributes[row.attrId], timingOf(row));
            }
            catch (error) {
                if (!invalidWallTime(error)) throw error;
                at = null;
                invalid = true;
            }
        }
        const moved = at !== row.plannedAt;
        const passed = at !== null && at <= time;
        // A newly materialized future occurrence can have a lead earlier than the series checkpoint.
        const catchUp = options.generatedOccurrence && passed && !muted && row.exactAt === null
            && (calculateDue(definition.type, page.attributes[row.attrId], { kind: "relative", leadSeconds: 0 }) ?? time) > time;
        const missed = invalid || moved && passed && !catchUp;
        const pending = !missed && (moved || !!row.pending) && !(passed && (muted || row.dueAt === null) && !catchUp);
        const due = pending && !muted ? at : null;
        if (!moved && !missed && due === row.dueAt && pending === !!row.pending) continue;
        data.statement(`UPDATE timers SET id=CASE WHEN ? THEN lower(hex(randomblob(16))) ELSE id END,
            planned_at=?,due_at=?,pending=?,state=? WHERE id=?`).run(+moved, at, due, +pending, missed ? "expired" : "enabled", row.id);
        changed = true;
        expired ||= missed;
    }
    if (page.kind === "feed" && fields && feedChange) reconcileFeedTimer(workspace.database(), pageId, page.attributes, time,
        fields.some(id => id === "feed_url" || id === "feed_status"), fields.includes("deleted") && !page.attributes.deleted);
    return { changed, expired };
}

/** Pending date reminders that would expire if they were recalculated with these preferences. */
export function expiringReminders(zone: string, dateReminderTime: string): number {
    const rows = data.statement(`SELECT t.planned_at AS plannedAt,t.lead_seconds AS leadSeconds,a.type,v.value FROM timers t
        JOIN attrs_meta a ON a.id=t.attr_id JOIN page_attrs v ON v.page_id=t.page_id AND v.attr_id=t.attr_id
        WHERE a.type IN ('day','month','year') AND t.exact_at IS NULL AND t.state='enabled' AND t.pending=1`)
        .all() as { plannedAt: number | null; leadSeconds: number; type: TimePrecision; value: number | null }[];
    const time = workspace.seconds();
    return rows.filter(row => {
        try {
            const at = reminderDue(row.type, row.value, row.leadSeconds, zone, dateReminderTime);
            return at !== null && at !== row.plannedAt && at <= time;
        }
        catch (error) {
            if (!invalidWallTime(error)) throw error;
            return true;
        }
    }).length;
}

export function nextReminderDue(): number | null {
    return data.statement(`SELECT due_at FROM timers WHERE due_at IS NOT NULL AND ${reminderCondition} ORDER BY due_at LIMIT 1`).pluck().get() as number | undefined ?? null;
}

export function dueReminders(time: number): DueReminder[] {
    return data.statement(`SELECT id,page_id AS pageId,attr_id AS attrId,due_at AS dueAt,lead_seconds AS leadSeconds,exact_at AS exactAt
        FROM timers WHERE due_at<=? AND ${reminderCondition} ORDER BY due_at,id`).all(time) as DueReminder[];
}

export function finishReminder(row: DueReminder, firedAt: number): { notice: Notice; definition: AttributeDefinition } | undefined {
    if (firedAt < row.dueAt) return;
    const saved = data.statement("UPDATE timers SET due_at=NULL,pending=0 WHERE id=? AND due_at=? AND pending=1 AND state='enabled'")
        .run(row.id, row.dueAt);
    if (!saved.changes) return;
    const definition = attributes.definition(row.attrId);
    if (!isTimeType(definition.type)) return;
    const page = data.valuesFor([row.pageId], [row.attrId, "deleted"]).get(row.pageId);
    if (!page || page.deleted || completed(row.pageId)) return;
    const value = page[row.attrId];
    if (typeof value !== "number") return;
    const lead = row.exactAt === null ? row.leadSeconds : null;
    const id = data.statement(`INSERT INTO notifications(timer_id,page_id,attr_id,attr_name,attr_type,attr_value,lead_seconds,due_at,fired_at)
        VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(timer_id) DO NOTHING RETURNING id`).pluck()
        .get(row.id, row.pageId, row.attrId, definition.name, definition.type, value, lead, row.dueAt, firedAt) as string | undefined;
    if (!id) return;
    return {
        definition,
        notice: { id, pageId: row.pageId, attrId: row.attrId, title: data.title(row.pageId, ""), attrName: definition.name,
            attrType: definition.type, attrValue: value, leadSeconds: lead, dueAt: row.dueAt, firedAt, seen: false }
    };
}

export function notices(): Notice[] {
    const rows = data.statement(`SELECT n.id,n.page_id AS pageId,n.attr_id AS attrId,n.lead_seconds AS leadSeconds,n.due_at AS dueAt,
        n.fired_at AS firedAt,n.seen,knowledge_text(b.type,b.content) AS title,
        n.attr_name AS attrName,n.attr_type AS attrType,n.attr_value AS attrValue
        FROM notifications n JOIN pages p ON p.id=n.page_id JOIN blocks b ON b.id=p.title_block_id
        ORDER BY n.fired_at DESC,n.due_at DESC,n.id`).all() as (Omit<Notice, "seen"> & { seen: number })[];
    return rows.map(row => ({ ...row, seen: !!row.seen }));
}

export function unreadCount(): number {
    return Number(data.statement("SELECT count(*) FROM notifications WHERE seen=0").pluck().get());
}

export function updateNotice(action: "read" | "unread" | "clear", { id }: NoticeKey): number {
    if (action === "clear") return data.statement("DELETE FROM notifications WHERE id=?").run(id).changes;
    return data.statement("UPDATE notifications SET seen=? WHERE id=?").run(+(action === "read"), id).changes;
}

export function updateAllNotices(clear: boolean): number {
    return clear
        ? data.statement("DELETE FROM notifications").run().changes
        : data.statement("UPDATE notifications SET seen=1 WHERE seen=0").run().changes;
}