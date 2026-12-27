import { Notification } from "electron";
import * as settings from "../settings/store";
import * as events from "../knowledge/events";
import { read } from "../knowledge/timers";
import { isCurrent, requireWorkspace, type WorkspaceState } from "../workspaceState";
import { t } from "./i18n";

const failures = new WeakSet<WorkspaceState>();
export function systemDeliveryFailed(): boolean {
    return failures.has(requireWorkspace());
}
function delivery(session: WorkspaceState, failed: boolean): void {
    if (!isCurrent(session) || failures.has(session) === failed) return;
    if (failed) failures.add(session);
    else failures.delete(session);
    events.publish({ pages: [], blocks: [], notices: true }, false);
}

type Reminder = Extract<events.Event, { type: "reminder" }>;
export function initialize(open: (pageId: string | null) => void, SystemNotification = Notification): () => void {
    // Committed reminders from the same dispatch share one system notification.
    let owner: WorkspaceState | undefined;
    let pending: Reminder[] | undefined;
    const visible = new Set<Notification>();
    function show(session: WorkspaceState, batch: Reminder[]): void {
        if (pending === batch) pending = undefined;
        if (!isCurrent(session) || !settings.get().settings.reminders.systemNotifications) return;
        const single = batch.length === 1 ? batch[0] : undefined;
        const release = (): void => {
            visible.delete(notification);
        };
        let notification: Notification;
        try {
            if (!SystemNotification.isSupported()) return delivery(session, true);
            notification = new SystemNotification({
                title: t("notice.reminderTitle"),
                body: single ? single.body : t("notice.summary", { count: batch.length })
            });
            visible.add(notification);
            notification.on("close", event => {
                // A timed-out banner can still be activated from the notification center.
                if (event?.reason === "userCanceled" || event?.reason === "applicationHidden") release();
            });
            notification.once("show", () => delivery(session, false));
            notification.once("failed", () => {
                release();
                delivery(session, true);
            });
            notification.once("click", () => {
                release();
                if (!isCurrent(session)) return;
                try {
                    if (single) read({ id: single.notice.id });
                    open(single?.notice.pageId ?? null);
                }
                catch (error) {
                    console.error("Could not open reminder", error);
                }
            });
            notification.show();
        }
        catch (error) {
            release();
            delivery(session, true);
            console.error("Could not show system notification", error);
        }
    }
    return events.subscribe(event => {
        if (event.type !== "reminder") return;
        const session = requireWorkspace();
        if (session !== owner) {
            owner = session;
            session.controller.signal.addEventListener("abort", () => {
                pending = owner = undefined;
                visible.clear();
            }, { once: true });
        }
        if (pending) pending.push(event);
        else {
            const batch = pending = [event];
            queueMicrotask(() => show(session, batch));
        }
    });
}