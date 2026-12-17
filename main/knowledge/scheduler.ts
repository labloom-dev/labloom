import * as feed from "../feed/service";
import * as workspace from "../workspaceState";
import * as events from "./events";
import * as data from "./records";
import * as timers from "./timers";
let dispose: (() => void) | undefined;
let reschedule: (() => void) | undefined;

export async function check(mode: "all" | "background" = "all"): Promise<void> {
    const session = workspace.requireWorkspace();
    for (const id of await timers.check(mode)) {
        if (!workspace.isCurrent(session)) return;
        try {
            await feed.refreshDue(id);
        }
        catch (error) {
            if (workspace.isCurrent(session)) console.error("Feed timer dispatch failed", error);
        }
    }
}
export function start(): void {
    stop();
    const session = workspace.requireWorkspace();
    let stopped = false, queued = false, checking = false;
    let alarm: ReturnType<typeof setTimeout> | undefined;
    const current = (): boolean => !stopped && workspace.isCurrent(session);
    const report = (error: unknown): void => {
        if (current()) console.error("Timer dispatch failed", workspace.observeDatabaseFailure(session, error));
    };
    // Always read the current deadline after a dispatch. Edits can arrive while it is running.
    function schedule(): void {
        if (!current() || checking) return;
        clearTimeout(alarm);
        alarm = undefined;
        try {
            const due = timers.nextReminderDue();
            if (due === null) return;
            const delay = due * 1000 - session.clock();
            if (delay > 0) {
                alarm = setTimeout(schedule, Math.min(delay, 2147483647));
                alarm.unref();
                return;
            }
            checking = true;
            void timers.check("reminders").then(() => {
                checking = false;
                schedule();
            }, error => {
                checking = false;
                report(error);
                // Avoid a tight loop if the overdue row could not be committed.
                if (current()) alarm = setTimeout(schedule, 1000).unref();
            });
        }
        catch (error) {
            checking = false;
            report(error);
        }
    }
    function background(): void {
        if (current()) void check("background").catch(report);
    }
    const unsubscribe = events.subscribe(event => {
        if (event.type === "feed-due") queueMicrotask(background);
        if (event.type !== "reminder-timers-due" || queued) return;
        queued = true;
        queueMicrotask(() => {
            queued = false;
            schedule();
        });
    });
    const interval = setInterval(() => {
        schedule(); // Also catch wall-clock jumps between alarms.
        background();
    }, 15000);
    interval.unref();
    dispose = () => {
        stopped = true;
        unsubscribe();
        clearTimeout(alarm);
        clearInterval(interval);
    };
    reschedule = schedule;
    schedule();
    if (data.statement("SELECT 1 FROM timers WHERE due_at IS NOT NULL LIMIT 1").get()) background();
}
export function resume(): void {
    reschedule?.();
}
export function stop(): void {
    dispose?.();
    dispose = reschedule = undefined;
}