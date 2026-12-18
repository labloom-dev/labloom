import { omit } from "../utils/omit";
import { record } from "../attrs/values";
import { type AttributeDefinition } from "../types/attributes";
import { type UUIDString } from "../types/UUIDString";
import { fieldKey, groupGranularities, operatorsFor, relativeDates, type GroupValue, type QueryOperator, type ViewField, type ViewGroup, type ViewQuery } from "./query";
import { columnField, defaultTable, type TableColumn } from "./table";
import { calendarDateTypes, defaultCalendar, type CalendarFields } from "./calendar";

export const viewBlockMinHeight = 112;
export const viewBlockHeight = 360;
export const blockViewTypes = ["table", "board", "calendar"] as const;
export type BlockView = {
    type: typeof blockViewTypes[number];
    name?: string;
    height?: number;
    query: ViewQuery;
    columns: TableColumn[];
    calendar?: CalendarFields;
};
export type BoardMove = {
    pageId: UUIDString;
    blockId: UUIDString;
    cards: { id: UUIDString; from: GroupValue }[];
    to: GroupValue;
};

const operators = new Set<QueryOperator>();
for (const type of ["title", "number", "boolean", "day", "status", "multiselect", "file"] as const)
    for (const operator of operatorsFor(type)) operators.add(operator);

function validField(value: unknown): value is ViewField {
    return record(value) && (value.kind === "title" || value.kind === "page-type" || value.kind === "attribute" && typeof value.id === "string" && value.id.length > 0);
}

function scalar(value: unknown): boolean {
    return value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number" && Number.isFinite(value);
}

function operand(value: unknown): boolean {
    if (scalar(value)) return true;
    if (!record(value)) return false;
    if (value.kind === "current-page") return true;
    if (value.kind === "absolute") return typeof value.seconds === "number" && Number.isFinite(value.seconds) && typeof value.precision === "string" &&
        ["minute", "hour", "day", "month", "year"].includes(String(value.precision));
    if (value.kind !== "relative" || !relativeDates.includes(value.period as never)) return false;
    return value.period !== "past-days" && value.period !== "next-days" ||
        typeof value.days === "number" && Number.isSafeInteger(value.days) && value.days > 0;
}

function validQuery(value: unknown): value is ViewQuery {
    if (!record(value) || !Array.isArray(value.conditions) || !Array.isArray(value.sort)) return false;
    if (!value.conditions.every(item => record(item) && validField(item.field) && operators.has(item.operator as QueryOperator) &&
        Array.isArray(item.values) && item.values.every(operand))) return false;
    const sorts = new Set<string>();
    for (const item of value.sort) {
        if (!record(item) || !validField(item.field) || item.direction !== "asc" && item.direction !== "desc") return false;
        const key = fieldKey(item.field);
        if (sorts.has(key)) return false;
        sorts.add(key);
    }
    const group = value.group;
    return group === undefined || record(group) && validField(group.field) &&
        (group.granularity === undefined || groupGranularities.includes(group.granularity as never)) &&
        Array.isArray(group.collapsed) && group.collapsed.every(scalar);
}

export function validBlockView(value: unknown): value is BlockView {
    if (!record(value) || !blockViewTypes.some(type => type === value.type) ||
        value.name !== undefined && typeof value.name !== "string" ||
        value.height !== undefined && (typeof value.height !== "number" || !Number.isFinite(value.height) || value.height < viewBlockMinHeight) ||
        !validQuery(value.query) || !Array.isArray(value.columns)) return false;
    const ids = new Set<string>();
    for (const column of value.columns) {
        if (!record(column) || typeof column.id !== "string" || !column.id || ids.has(column.id) ||
            column.width !== undefined && (typeof column.width !== "number" || !Number.isFinite(column.width) || column.width < 44)) return false;
        ids.add(column.id);
    }
    const calendar = value.calendar;
    if (calendar !== undefined || value.type === "calendar") {
        const ref = (item: unknown, types: readonly string[]): boolean => record(item) && item.kind === "attribute" &&
            typeof item.type === "string" && types.includes(item.type) && typeof item.id === "string" && !!item.id;
        if (!record(calendar) || !ref(calendar.date, calendarDateTypes) || calendar.layout !== "month" && calendar.layout !== "week" ||
            calendar.start !== undefined && !ref(calendar.start, ["minute"]) || calendar.end !== undefined && !ref(calendar.end, ["minute", "hour"]) ||
            calendar.status !== undefined && !ref(calendar.status, ["status"]) ||
            calendar.agendaWidth !== undefined && (typeof calendar.agendaWidth !== "number" || !Number.isFinite(calendar.agendaWidth) || calendar.agendaWidth < 1)) return false;
    }
    return value.type !== "table" || ids.has("title");
}

function defaultBoardGroup(definitions: Iterable<AttributeDefinition>): ViewGroup | undefined {
    const candidates = [...definitions].filter(def => !def.hidden && (def.type === "select" || def.type === "status"));
    const def = candidates.find(def => def.id === "task_status") ?? candidates[0];
    return def && { field: columnField(def.id), collapsed: [] };
}

export function defaultBlockView(type: BlockView["type"] = "table", definitions?: Iterable<AttributeDefinition>): BlockView {
    const { query: defaults, columns } = defaultTable();
    const query: ViewQuery = { ...defaults, conditions: [] };
    if (type === "table") return { type, query, columns: columns! };
    if (type === "calendar") {
        const { conditions, ...calendar } = defaultCalendar;
        return { type, query: { ...query, conditions }, columns: columns!, calendar };
    }
    const group = definitions ? defaultBoardGroup(definitions) : { field: columnField("task_status"), collapsed: [] };
    return { type, query: group ? { ...query, group } : query, columns: [] };
}

export function readBlockView(value: unknown): BlockView {
    if (validBlockView(value)) return value;
    const type = record(value) ? blockViewTypes.find(type => type === value.type) : undefined;
    return defaultBlockView(type);
}

export function switchBlockView(view: BlockView, type: BlockView["type"], definitions: Iterable<AttributeDefinition>): BlockView {
    if (view.type === type) return view;
    if (type === "calendar") return { ...view, type, calendar: defaultBlockView(type).calendar };
    const other = omit(view, "calendar");
    if (type === "table") {
        const title = view.columns.find(column => column.id === "title") ?? { id: "title" };
        return { ...other, type, columns: [title, ...view.columns.filter(column => column.id !== "title")] };
    }
    const group = view.query.group ?? defaultBoardGroup(definitions);
    return { ...other, type, query: group ? { ...view.query, group } : view.query };
}