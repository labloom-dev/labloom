import { display } from "../../shared/attrs/format";
import { isBuiltin } from "../../shared/attrs/builtins";
import { resolveTimeZone } from "../../shared/content/time";
import { LabloomError } from "../../shared/failure";
import { type NoticeKey, type ReminderTiming } from "../../shared/types/knowledge";
import * as workspace from "../workspaceState";
import { t } from "../ui/i18n";
import * as attributes from "./attributes";
import * as commit from "./commit";
import * as events from "./events";
import * as data from "./records";
import * as core from "./timerState";

export { nextReminderDue, notices, preview, settings, unreadCount } from "./timerState";

export function set(pageId: string, attrId: string, timing: ReminderTiming | number, enabled: boolean, id?: string, expectedDueAt?: number): void {
    const config = typeof timing === "number" ? { kind: "relative" as const, leadSeconds: timing } : timing;
    commit.run({ history: false, updateModified: false }, context => {
        if (core.set(pageId, attrId, config, enabled, id, expectedDueAt)) {
            context.change({ pages: [pageId] });
            context.after(events.reminderTimersDue);
        }
        else context.skip();
    });
}

export function remove(pageId: string, attrId: string, id: string): void {
    commit.run({ history: false, updateModified: false }, context => {
        core.remove(pageId, attrId, id);
        context.change({ pages: [pageId] });
        context.after(events.reminderTimersDue);
    });
}

function modifyNotice(action: "read" | "unread" | "clear", notice: NoticeKey): void {
    const changed = commit.run({ history: false, updateModified: false }, context => {
        const result = core.updateNotice(action, notice);
        context.change({ notices: true });
        return result;
    });
    if (!changed) throw new LabloomError({ kind: "timer-invalid-notice" });
}

export function read(notice: NoticeKey): void {
    modifyNotice("read", notice);
}

export function unread(notice: NoticeKey): void {
    modifyNotice("unread", notice);
}

export function clear(notice: NoticeKey): void {
    modifyNotice("clear", notice);
}

function updateAll(clear: boolean): void {
    commit.run({ history: false, updateModified: false }, context => {
        if (core.updateAllNotices(clear)) context.change({ notices: true });
        else context.skip();
    });
}

export function readAll(): void {
    updateAll(false);
}

export function clearAll(): void {
    updateAll(true);
}

export function recalculateAll(): void {
    commit.run({ history: false, updateModified: false }, context => {
        const pages = data.statement(`SELECT t.page_id AS id,json_group_array(DISTINCT t.attr_id) AS fields FROM timers t
            JOIN attrs_meta a ON a.id=t.attr_id WHERE a.type IN ('day','month','year') AND t.exact_at IS NULL
            AND t.state='enabled' AND t.pending=1 GROUP BY t.page_id`).all() as { id: string; fields: string }[];
        for (const { id, fields } of pages) commit.recalculateTimers(context, id, JSON.parse(fields), true);
        if (!pages.length) context.skip();
    });
}

export async function check(mode: "all" | "reminders" | "background" = "all"): Promise<string[]> {
    const session = workspace.requireWorkspace(), time = workspace.seconds();
    if (mode !== "background") {
        for (const row of core.dueReminders(time)) {
            if (!workspace.isCurrent(session)) return [];
            if (row.dueAt > workspace.seconds()) break;
            events.reminderChecking(row.id, row.dueAt);
            commit.run({ history: false, updateModified: false }, context => {
                const result = core.finishReminder(row, workspace.seconds());
                context.change({ pages: [row.pageId], ...(result ? { notices: true } : {}) });
                if (result) {
                    const { definition, notice } = result;
                    const name = isBuiltin(notice.attrId) ? t(`attributeName.${notice.attrId}`) : notice.attrName;
                    const body = `${notice.title || t("shell.untitled")}\n${name} ${display(definition, notice.attrValue, { zone: resolveTimeZone(workspace.timeZone()) })}`;
                    context.after(() => events.reminder(notice, body));
                }
            });
        }
    }
    if (mode === "reminders" || !workspace.isCurrent(session)) return [];
    const background = data.statement(`SELECT t.page_id AS pageId,t.attr_id AS attrId
        FROM timers t JOIN page_attrs d ON d.page_id=t.page_id AND d.attr_id='deleted' AND d.value=0
        WHERE t.attr_id IN ('repeat_rule','feed_refresh') AND t.due_at<=? ORDER BY t.due_at,t.page_id`).all(time) as { pageId: string; attrId: string }[];
    const feeds: string[] = [];
    for (const { pageId, attrId } of background) if (attrId === "feed_refresh") {
        const definition = attributes.definition(attrId);
        const page = { ...data.header(pageId), attributes: data.valuesFor([pageId]).get(pageId)! };
        if (definition.type === "recurrence" && page.kind === "feed" && page.attributes.feed_status === "enabled" && page.attributes.feed_refresh !== null) feeds.push(pageId);
    }
    if (background.some(row => row.attrId === "repeat_rule")) events.repeatsDue();
    return feeds;
}