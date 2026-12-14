import { LabloomError } from "../failure";
import { dayToSeconds, isTimeType, secondsPerDay, secondsToDay, secondsToSecond, startOfWeek, validTimeSeconds, validTimeZone, type TimePrecision } from "./time";

export const repeatUnits = ["day", "week", "month", "year"] as const;
export type RepeatPrecision = "day" | "hour" | "minute";
export type RepeatEnd = { kind: "never" } | { kind: "date"; day: number } | { kind: "count"; count: string };
export type RepeatSettings = { every: string; unit: typeof repeatUnits[number]; weekdays: number[]; end: RepeatEnd };
export type RepeatTime = { precision: TimePrecision; value: number };
type RepeatProgress = { day: number; at: number; id: string; before: number | null; count: number };
export type RepeatRule = {
    field: string;
    precision: RepeatPrecision;
    zone: string;
    weekStartsOn: 0 | 1;
    settings: RepeatSettings;
    anchorDay: number;
    originDay: number;
    clockShift: number;
    times: Record<string, RepeatTime>;
    progress: RepeatProgress;
    skippedThrough?: number;
};
export type RepeatDate = { day: number; at: number; value: number };

const minDay = dayToSeconds("0000-01-01"), maxDay = dayToSeconds("9999-12-31");
const isDay = (value: unknown): value is number => validTimeSeconds("day", value) && value >= minDay && value <= maxDay;
const isWeekday = (value: unknown): boolean => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 6;
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

export function isRepeatPrecision(type: string): type is RepeatPrecision {
    return type === "day" || type === "hour" || type === "minute";
}

export function positiveInteger(text: unknown): text is string {
    return typeof text === "string" && /^[1-9][0-9]*$/.test(text);
}

export function validRepeatSettings(value: unknown): value is RepeatSettings {
    if (!isRecord(value) || !positiveInteger(value.every) || !repeatUnits.some(unit => unit === value.unit) || !Array.isArray(value.weekdays) ||
        !value.weekdays.every(isWeekday) || new Set(value.weekdays).size !== value.weekdays.length || value.unit === "week" && !value.weekdays.length ||
        !isRecord(value.end)) return false;
    return value.end.kind === "never" || value.end.kind === "date" && isDay(value.end.day) || value.end.kind === "count" && positiveInteger(value.end.count);
}

export function validRepeatRule(value: unknown): value is RepeatRule {
    if (!isRecord(value) || typeof value.field !== "string" || !value.field || typeof value.precision !== "string" || !isRepeatPrecision(value.precision) ||
        !validTimeZone(value.zone) || value.zone === "system" || value.weekStartsOn !== 0 && value.weekStartsOn !== 1 ||
        !isDay(value.anchorDay) || !isDay(value.originDay) || typeof value.clockShift !== "number" ||
        !Number.isInteger(value.clockShift) || Math.abs(value.clockShift) >= secondsPerDay ||
        value.skippedThrough !== undefined && !validTimeSeconds("minute", value.skippedThrough) ||
        !validRepeatSettings(value.settings) || !isRecord(value.times) ||
        !Object.values(value.times).every(time => isRecord(time) && typeof time.precision === "string" && isTimeType(time.precision as TimePrecision) &&
            validTimeSeconds(time.precision as TimePrecision, time.value))) return false;
    const origin = value.times[value.field], progress = value.progress;
    return isRecord(origin) && origin.precision === value.precision && isRecord(progress) && isDay(progress.day) &&
        validTimeSeconds("minute", progress.at) && (progress.before === null || validTimeSeconds("minute", progress.before)) &&
        typeof progress.id === "string" && !!progress.id && typeof progress.count === "number" && Number.isSafeInteger(progress.count) && progress.count > 0;
}

export function repeatDay(precision: RepeatPrecision, value: number, zone: string): number {
    return precision === "day" ? value : dayToSeconds(secondsToDay(value, zone));
}

export function weekdayOf(day: number): number {
    return new Date(day * 1000).getUTCDay();
}

function dateParts(day: number): { year: number; month: number; date: number } {
    const value = new Date(day * 1000);
    return { year: value.getUTCFullYear(), month: value.getUTCMonth(), date: value.getUTCDate() };
}

function calendarDay(year: number, month: number, date: number): number {
    const value = new Date(0);
    value.setUTCFullYear(year, month + 1, 0);
    value.setUTCDate(Math.min(date, value.getUTCDate()));
    return value.getTime() / 1000;
}

function ceilMultiple(value: number, step: bigint): bigint {
    const index = BigInt(value);
    return (index + step - 1n) / step * step;
}

/** Return the first pattern date strictly after the given calendar day. */
export function nextRepeatDay(rule: RepeatRule, after: number): number | null {
    const { anchorDay, settings, weekStartsOn } = rule, { unit, weekdays } = settings;
    const floor = Math.max(anchorDay, after + secondsPerDay);
    if (floor > maxDay) return null;
    const every = BigInt(settings.every);
    if (unit === "day") {
        const steps = ceilMultiple((floor - anchorDay) / secondsPerDay, every);
        return steps <= (maxDay - anchorDay) / secondsPerDay ? anchorDay + Number(steps) * secondsPerDay : null;
    }
    if (unit === "week") {
        const weekSize = secondsPerDay * 7, start = startOfWeek(anchorDay, weekStartsOn);
        let week = ceilMultiple(Math.floor((floor - start) / weekSize), every);
        const days = weekdays.map(day => (day - weekStartsOn + 7) % 7).sort((a, b) => a - b);
        if (week > (maxDay - start) / weekSize) return null;
        let base = start + Number(week) * weekSize;
        const sameWeek = days.find(offset => base + offset * secondsPerDay >= floor);
        if (sameWeek !== undefined) {
            const result = base + sameWeek * secondsPerDay;
            return result <= maxDay ? result : null;
        }
        week += every;
        if (week > (maxDay - start) / weekSize) return null;
        base = start + Number(week) * weekSize;
        const result = base + days[0] * secondsPerDay;
        return result <= maxDay ? result : null;
    }
    const origin = dateParts(anchorDay), minimum = dateParts(floor), yearly = unit === "year";
    const span = minimum.year - origin.year;
    let offset = ceilMultiple(yearly ? span : span * 12 + minimum.month - origin.month, every);
    const maxOffset = yearly ? 9999 - origin.year : (9999 - origin.year) * 12 + 11 - origin.month;
    if (offset > maxOffset) return null;
    const at = (step: bigint): number => yearly ? calendarDay(origin.year + Number(step), origin.month, origin.date)
        : calendarDay(origin.year, origin.month + Number(step), origin.date);
    const candidate = at(offset);
    if (candidate >= floor) return candidate;
    offset += every;
    return offset <= maxOffset ? at(offset) : null;
}

function wallValue(instant: number, zone: string): number {
    return Date.parse(secondsToSecond(instant, zone).replace(" ", "T") + "Z") / 1000;
}

// Mapping a recurrence to an instant leaves the strict manual-input parser unchanged.
function repeatWall(wall: number, zone: string): number {
    if (zone === "UTC") return wall;
    const guesses = new Set([wall - secondsPerDay, wall, wall + secondsPerDay].map(sample => wall + sample - wallValue(sample, zone)));
    const candidates = [...guesses].sort((a, b) => a - b);
    for (const instant of candidates) if (wallValue(instant, zone) === wall) return instant;
    let low = candidates.find(instant => wallValue(instant, zone) < wall)!;
    let high = candidates.find(instant => instant > low && wallValue(instant, zone) > wall);
    if (high === undefined) throw new LabloomError({ kind: "time-dst-gap" });
    while (high - low > 1) {
        const middle = Math.floor((low + high) / 2);
        if (wallValue(middle, zone) < wall) low = middle;
        else high = middle;
    }
    return high;
}

export function shiftedRepeatTime(rule: RepeatRule, time: RepeatTime, day: number): number {
    const { precision, value } = time;
    if (precision === "day") return value + day - rule.originDay;
    if (precision === "hour" || precision === "minute") return repeatWall(wallValue(value, rule.zone) + day - rule.originDay + rule.clockShift, rule.zone);
    const from = dateParts(rule.originDay), to = dateParts(day), original = dateParts(value);
    const years = to.year - from.year;
    return precision === "month" ? calendarDay(original.year + years, original.month + to.month - from.month, 1)
        : calendarDay(original.year + years, original.month, 1);
}

export function repeatDate(rule: RepeatRule, day: number): RepeatDate {
    const value = shiftedRepeatTime(rule, rule.times[rule.field], day);
    return { day, value, at: rule.precision === "day" ? repeatWall(day, rule.zone) : value };
}

export function nextRepeatAfter(rule: RepeatRule, after: number, afterDay = minDay - secondsPerDay): RepeatDate | null {
    const localDay = repeatDay("minute", after, rule.zone);
    let day = nextRepeatDay(rule, Math.max(localDay - secondsPerDay, afterDay));
    while (day !== null) {
        const date = repeatDate(rule, day);
        if (date.at > after) return date;
        day = nextRepeatDay(rule, day);
    }
    return null;
}

export function repeatDateFromValue(rule: RepeatRule, value: number): RepeatDate {
    const day = repeatDay(rule.precision, value, rule.zone);
    return { day, value, at: rule.precision === "day" ? repeatWall(day, rule.zone) : value };
}

export function sameCadence(a: RepeatSettings, b: RepeatSettings): boolean {
    return a.every === b.every && a.unit === b.unit &&
        (a.unit !== "week" || a.weekdays.length === b.weekdays.length && a.weekdays.every(day => b.weekdays.includes(day)));
}

export function repeatAllows(end: RepeatEnd, day: number, count: number): boolean {
    return end.kind === "never" || (end.kind === "date" ? day <= end.day : BigInt(count) < BigInt(end.count));
}

export function nextAllowedRepeatDay(rule: RepeatRule): number | null {
    const day = rule.skippedThrough === undefined ? nextRepeatDay(rule, rule.progress.day)
        : nextRepeatAfter(rule, rule.skippedThrough, rule.progress.day)?.day ?? null;
    return day !== null && repeatAllows(rule.settings.end, day, rule.progress.count) ? day : null;
}

export function changeRepeatTime(rule: RepeatRule, scheduled: RepeatDate | null, value: number): RepeatRule {
    const day = repeatDay(rule.precision, value, rule.zone);
    return {
        ...rule, anchorDay: scheduled?.day === day ? rule.anchorDay : day,
        clockShift: rule.precision === "day" ? 0 : wallValue(value, rule.zone) - day - (wallValue(rule.times[rule.field].value, rule.zone) - rule.originDay)
    };
}