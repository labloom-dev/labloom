import { type tags } from "typia";
import { type AttributeDefinition, type AttributeType } from "../types/attributes";
import { type PageKind } from "../types/content";
import { type UUIDString } from "../types/UUIDString";
import { type Language } from "../locale";
import { type ViewCondition } from "./query";
import { defaultOverviewDate, defaultOverviewStatus } from "./overview";

export const calendarDateTypes = ["day", "minute", "hour"] as const;
export type CalendarDateType = typeof calendarDateTypes[number];
type Timed = Exclude<CalendarDateType, "day">;
type Field<T extends string> = { kind: "attribute"; type: T; id: string & tags.MinLength<1> };
type Definition<T extends AttributeType> = AttributeDefinition & { type: T };
export type CalendarFields = {
    date: Field<CalendarDateType>;
    start?: Field<"minute">;
    end?: Field<Timed>;
    status?: Field<"status">;
    layout: "month" | "week";
    agendaWidth?: number & tags.Minimum<1>;
};
export type CalendarLocation = {
    anchor?: number;
    day?: number;
    minute?: number & tags.Type<"uint32"> & tags.Maximum<1439>;
    keyword?: string;
    selected?: UUIDString[];
    scroll?: number & tags.Minimum<0>;
};
export type CalendarSettings = CalendarFields & { conditions: ViewCondition[] };
export type CalendarParams = CalendarSettings & CalendarLocation;

const defaultCalendarFields: CalendarFields = {
    date: defaultOverviewDate,
    start: { kind: "attribute", type: "minute", id: "schedule_start" },
    status: defaultOverviewStatus,
    layout: "month"
};
export const defaultCalendar: CalendarSettings = { ...defaultCalendarFields, conditions: [] };

export type CalendarLookup = {
    session?: UUIDString;
    pageId?: UUIDString;
    language: Language;
    conditions: ViewCondition[];
    date: CalendarFields["date"];
    start?: CalendarFields["start"];
    end?: CalendarFields["end"];
    status?: CalendarFields["status"];
    keyword?: string;
    from: number;
    to: number;
};

export type CalendarPage = {
    id: string;
    kind: PageKind;
    title: string;
    date: number;
    start: number | null;
    end: number | null;
    status: string | null;
    hasStatus: boolean;
    pinned: boolean;
};
export type CalendarResult = { rows: CalendarPage[]; missingPages?: string[]; names?: Record<string, string> };

export function calendarDefinitions(fields: Pick<CalendarFields, "date" | "start" | "end" | "status">, definitions: ReadonlyMap<string, AttributeDefinition>): {
    date?: Definition<CalendarDateType>; start?: Definition<"minute">; end?: Definition<Timed>; status?: Definition<"status">;
} {
    const visible = [...definitions.values()].filter(def => !def.hidden);
    const dateField = definitions.get(fields.date.id);
    const date = dateField && !dateField.hidden && calendarDateTypes.some(type => type === dateField.type) ? dateField
        : visible.find(def => def.id === defaultCalendar.date.id && def.type === "day") ?? visible.find(def => def.type === "day") ??
            visible.find(def => def.type === "minute");
    function optional<T extends AttributeType>(field: Field<T> | undefined, type: T, exclude?: string): Definition<T> | undefined {
        const def = field && definitions.get(field.id);
        return def && !def.hidden && def.type === type && def.id !== exclude ? def as Definition<T> : undefined;
    }
    const start = optional(fields.start, "minute");
    const scheduleEnd: CalendarFields["end"] = { kind: "attribute", type: "minute", id: "schedule_end" };
    return {
        date: date as Definition<CalendarDateType> | undefined,
        start,
        end: date?.type === "minute" || date?.type === "hour" ? optional(fields.end, date.type, date.id)
            : date?.id === defaultOverviewDate.id && start?.id === "schedule_start" ? optional(scheduleEnd, "minute") : undefined,
        status: optional(fields.status, "status")
    };
}

export function calendarField<T extends AttributeType>(definition: Definition<T>): Field<T> {
    return { kind: "attribute", type: definition.type, id: definition.id };
}