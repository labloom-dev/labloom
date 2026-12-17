import { type PageKind } from "../types/content";
import { type UUIDString } from "../types/UUIDString";
import { type AttributeType } from "../types/attributes";
import { secondsToDay } from "../content/time";

export const defaultOverviewStatus = { kind: "attribute", type: "status", id: "task_status" } as const;
export const defaultOverviewDate = { kind: "attribute", type: "day", id: "schedule_date" } as const;
export const overviewBatchSize = 96;
export type OverviewDateType = "day" | "minute" | "hour";

export function isOverviewDateType(type: AttributeType | undefined): type is OverviewDateType {
    return type === "day" || type === "minute" || type === "hour";
}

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
    deadline: number | null;
};

export function overviewOverdue(page: Pick<OverviewPage, "date" | "deadline">, now: number, today: string): boolean {
    if (page.deadline !== null) return now >= page.deadline;
    return page.date !== null && secondsToDay(page.date) < today;
}

export type OverviewIndex = {
    taskIds: string[];
    tasks: OverviewPage[];
    recent: OverviewPage[];
    missingStatus: boolean;
};