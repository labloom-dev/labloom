import { secondsToDay, wallToSeconds, type TimePrecision } from "./time";
import { type AttributeValue } from "../types/attributes";

export const defaultDateReminderTime = "09:00";

export function validDateReminderTime(value: unknown): value is string {
    return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function reminderDue(type: TimePrecision, value: number | null, leadSeconds: number, zone: string, dateReminderTime = defaultDateReminderTime): number | null {
    if (value === null) return null;
    return (type === "minute" || type === "hour" ? value : wallToSeconds(secondsToDay(value) + "T" + dateReminderTime, zone)) - leadSeconds;
}

export function recurrenceMinutes(value: AttributeValue): number | null {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const unit = { minute: 1, hour: 60, day: 1440, week: 10080, month: 43200 }[String(value.unit)];
    return unit && typeof value.every === "number" ? unit * value.every : null;
}