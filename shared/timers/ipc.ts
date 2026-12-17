import { type Notice, type NoticeKey, type ReminderSetting, type ReminderTiming } from "../types/knowledge";
import { type Channels } from "../ipc/contract";

export type TimersAPI = {
    settings(pageId: string): Promise<Record<string, ReminderSetting[]>>;
    preview(pageId: string, attrId: string, timing: ReminderTiming): Promise<number | null>;
    set(pageId: string, attrId: string, timing: ReminderTiming, enabled: boolean, id?: string, expectedDueAt?: number): Promise<void>;
    remove(pageId: string, attrId: string, id: string): Promise<void>;
    notices(): Promise<Notice[]>;
    unreadCount(): Promise<number>;
    readNotice(notice: NoticeKey): Promise<void>;
    unreadNotice(notice: NoticeKey): Promise<void>;
    readAllNotices(): Promise<void>;
    clearNotice(notice: NoticeKey): Promise<void>;
    clearAllNotices(): Promise<void>;
    systemDeliveryFailed(): Promise<boolean>;
    onOpenNotice(listener: (pageId: string | null) => void): () => void;
};

export const timersChannels = {
    settings: "timers:settings",
    preview: "timers:preview",
    set: "timers:set",
    remove: "timers:remove",
    notices: "timers:notices",
    unreadCount: "timers:unread-count",
    readNotice: "timers:read-notice",
    unreadNotice: "timers:unread-notice",
    readAllNotices: "timers:read-all-notices",
    clearNotice: "timers:clear-notice",
    clearAllNotices: "timers:clear-all-notices",
    systemDeliveryFailed: "timers:system-delivery-failed"
} as const satisfies Channels<TimersAPI>;
export const openReminderPage = "timers:open-reminder-page";