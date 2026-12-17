import { type TimePrecision } from "../content/time";

export type PurgeResult = {
    status: "confirmation";
    token: string;
    pages: { id: string; title: string }[];
    links: number;
} | { status: "deleted"; pages: string[]; blocks: string[] };

export type HistoryState = { canUndo: boolean; canRedo: boolean };
export type ReminderTiming = {
    kind: "relative";
    leadSeconds: number;
} | {
    kind: "absolute";
    at: number;
};
export type ReminderSetting = {
    id: string;
    timing: ReminderTiming;
    dueAt: number | null;
    enabled: boolean;
    status: "scheduled" | "elapsed" | "disabled" | "expired";
};
export type NoticeKey = { id: string };
export type Notice = NoticeKey & {
    pageId: string;
    attrId: string;
    leadSeconds: number | null;
    dueAt: number | null;
    firedAt: number;
    title: string;
    attrName: string;
    attrType: TimePrecision;
    attrValue: number | null;
    seen: boolean;
};