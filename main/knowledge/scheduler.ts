import * as feed from "../feed/service";
import * as workspace from "../workspaceState";
import * as events from "./events";
import * as data from "./records";
import * as timers from "./timers";
let interval: ReturnType<typeof setInterval> | undefined;
let unsubscribe: (() => void) | undefined;
export async function check(): Promise<void> {
    const session = workspace.requireWorkspace();
    for (const id of await timers.check()) {
        if (!workspace.isCurrent(session)) return;
        try {
            await feed.refresh(id);
        }
        catch (error) {
            if (workspace.isCurrent(session)) console.error("Feed timer dispatch failed", error);
        }
    }
}
export function start(): void {
    const session = workspace.requireWorkspace();
    const dispatch = (): void => {
        if (!workspace.isCurrent(session)) return;
        void check().catch(error => console.error("Timer dispatch failed", workspace.observeDatabaseFailure(session, error)));
    };
    unsubscribe = events.subscribe(event => {
        if (event.type === "feed-due" || event.type === "reminder-timers-due") queueMicrotask(dispatch);
    });
    interval = setInterval(dispatch, 15000);
    interval.unref();
    if (data.statement("SELECT 1 FROM timers WHERE due_at IS NOT NULL LIMIT 1").get()) dispatch();
}
export function stop(): void {
    clearInterval(interval);
    interval = undefined;
    unsubscribe?.();
    unsubscribe = undefined;
}