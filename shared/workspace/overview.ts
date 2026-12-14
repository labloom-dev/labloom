import { type PageKind } from "../types/content";
import { type UUIDString } from "../types/UUIDString";

export const defaultOverviewStatus = { kind: "attribute", type: "status", id: "task_status" } as const;
export const defaultOverviewDate = { kind: "attribute", type: "day", id: "schedule_date" } as const;
export const overviewBatchSize = 96;

export type OverviewQuery = {
    status: string;
    date: string;
    recent: UUIDString[];
    around?: UUIDString;
};
export type OverviewPage = {
    id: string;
    kind: PageKind;
    series?: boolean;
    title: string;
    pinned: boolean;
    date: number | null;
};
export type OverviewIndex = {
    taskIds: string[];
    tasks: OverviewPage[];
    recent: OverviewPage[];
    missingStatus: boolean;
};