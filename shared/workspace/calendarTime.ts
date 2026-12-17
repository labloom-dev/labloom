import { secondsPerDay, secondsToDay, secondsToMinute, secondsToSecond, timeToSeconds } from "../content/time";
import { type AttributeDefinition, type AttributeValue } from "../types/attributes";
import { type CalendarDateType, calendarDefinitions, type CalendarSettings } from "./calendar";
import { resolveCurrentPage } from "./query";
import { viewCreation } from "./queryCreate";

export type CalendarPoint = { day: number; minute: number };
type Fields = ReturnType<typeof calendarDefinitions>;

export function calendarPoint(seconds: number, zone: string): CalendarPoint {
    if (zone === "UTC") {
        const day = Math.floor(seconds / secondsPerDay) * secondsPerDay;
        return { day, minute: Math.floor((seconds - day) / 60) };
    }
    const text = secondsToMinute(seconds, zone);
    return { day: Date.parse(text.slice(0, -6) + "T00:00:00Z") / 1000, minute: Number(text.slice(-5, -3)) * 60 + Number(text.slice(-2)) };
}

export function calendarClock(minute: number): string {
    return String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
}

export function calendarDuration(precision: CalendarDateType): number {
    return precision === "minute" ? 1800 : precision === "hour" ? 3600 : 0;
}

function atTime(point: CalendarPoint, zone: string): number {
    const day = point.day + Math.floor(point.minute / 1440) * secondsPerDay;
    return timeToSeconds("minute", secondsToDay(day) + " " + calendarClock((point.minute % 1440 + 1440) % 1440), zone);
}

export function calendarSnap(point: CalendarPoint, precision: "minute" | "hour", offset = 0): CalendarPoint {
    const step = precision === "hour" ? 60 : 15;
    const minute = Math.round((point.minute - offset) / step) * step;
    return { day: point.day + Math.floor(minute / 1440) * secondsPerDay, minute: (minute % 1440 + 1440) % 1440 };
}

export function calendarCreationPoint(precision: CalendarDateType, first: number, to: number, clock: CalendarPoint,
    selected?: CalendarPoint): CalendarPoint {
    if (selected && selected.day >= first && selected.day < to) return selected;
    const containsToday = clock.day >= first && clock.day < to;
    if (precision === "day") return { day: containsToday ? clock.day : first, minute: 0 };
    if (!containsToday) return { day: first, minute: 480 };
    const next = Math.floor(clock.minute / 60) * 60 + 60;
    return next === 1440 ? { day: clock.day + secondsPerDay, minute: 0 } : { day: clock.day, minute: next };
}

export function calendarCreation(settings: CalendarSettings, definitions: ReadonlyMap<string, AttributeDefinition>, point: CalendarPoint,
    zone: string, now: number, weekStartsOn: 0 | 1, pageId?: string): ReturnType<typeof viewCreation> | undefined {
    const { date, end } = calendarDefinitions(settings, definitions);
    if (!date || date.readonly) return;
    const query = { conditions: settings.conditions, sort: [] };
    const creation = viewCreation(pageId ? resolveCurrentPage(query, pageId) : query, definitions, zone, now, weekStartsOn);
    const value = date.type === "day" ? point.day : atTime(point, zone);
    creation.initial[date.id] = value;
    if (date.type !== "day" && end && !end.readonly) creation.initial[end.id] = value + calendarDuration(date.type);
    return creation;
}

export function calendarEdit(fields: Fields, attributes: Record<string, AttributeValue>, point: CalendarPoint, zone: string,
    mode: "move" | "resize"): Record<string, AttributeValue> | undefined {
    const { date, start, end } = fields;
    const before = date && attributes[date.id];
    if (!date || date.readonly || typeof before !== "number") return;
    const previousEnd = end && attributes[end.id];
    if (date.type === "day") {
        if (mode === "resize" || before === point.day) return;
        const previousStart = start && attributes[start.id];
        if (start?.readonly && typeof previousStart === "number" || end?.readonly && typeof previousEnd === "number") return;
        const next = { [date.id]: point.day };
        const first = typeof previousStart === "number" ? previousStart : previousEnd;
        if (typeof first !== "number") return next;
        const clock = calendarPoint(first, zone), day = clock.day + point.day - before;
        const value = atTime({ day, minute: clock.minute }, zone) + Number(secondsToSecond(first, zone).slice(-2));
        const shift = value - first;
        if (start && typeof previousStart === "number") next[start.id] = previousStart + shift;
        if (end && typeof previousEnd === "number") next[end.id] = previousEnd + shift;
        return next;
    }
    if (mode === "resize") {
        if (!end || end.readonly) return;
        const step = date.type === "hour" ? 60 : 15, earliest = before + step * 60;
        let next = atTime(calendarSnap(point, date.type), zone);
        if (next < earliest) {
            const first = calendarPoint(earliest, zone), rounded = Math.ceil(first.minute / step) * step;
            next = atTime({ day: first.day, minute: rounded }, zone);
            if (next < earliest) next = atTime({ day: first.day, minute: rounded + step }, zone);
        }
        return previousEnd !== next ? { [end.id]: next } : undefined;
    }
    const value = atTime(calendarSnap(point, date.type), zone);
    if (value === before || end?.readonly && typeof previousEnd === "number") return;
    const next = { [date.id]: value };
    if (end && typeof previousEnd === "number") next[end.id] = previousEnd + value - before;
    const pairedField = date.id === "schedule_start" ? "schedule_end" : date.id === "schedule_end" ? "schedule_start" : undefined;
    if (pairedField && pairedField !== end?.id) {
        const pairedValue = attributes[pairedField];
        if (typeof pairedValue === "number") next[pairedField] = pairedValue + value - before;
    }
    return next;
}