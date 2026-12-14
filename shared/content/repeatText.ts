import { type Translate } from "../i18n";
import { secondsToDay, secondsPerDay } from "./time";
import { type RepeatRule } from "./repeat";

export function repeatWeekdays(first: 0 | 1): number[] {
    return Array.from({ length: 7 }, (_, index) => (first + index) % 7);
}

export function repeatWeekday(day: number, language: string, width: "short" | "long"): string {
    // 1970-01-04 is Sunday.
    return new Intl.DateTimeFormat(language, { weekday: width, timeZone: "UTC" }).format((3 + day) * secondsPerDay * 1000);
}

export function repeatText(rule: RepeatRule, language: string, t: Translate): string {
    const { settings, weekStartsOn } = rule;
    const shortWeekdays = language === "zh-CN";
    const period = new Intl.NumberFormat(language, { style: "unit", unit: settings.unit, unitDisplay: "long" })
        .formatToParts(BigInt(settings.every)).map(({ type, value }) => shortWeekdays && type === "unit" ? " " + value : value).join("");
    let text = t("repeat.period", { period });
    if (settings.unit === "week") {
        const days = repeatWeekdays(weekStartsOn).filter(day => settings.weekdays.includes(day))
            .map(day => repeatWeekday(day, language, shortWeekdays ? "short" : "long"));
        text = t("repeat.periodOn", { period, days: days.join(t("repeat.weekdaySeparator")) });
    }
    if (settings.end.kind === "date") return t("repeat.summaryDate", { text, date: secondsToDay(settings.end.day) });
    if (settings.end.kind === "count") {
        return t("repeat.summaryCount", { text, total: new Intl.NumberFormat(language).format(BigInt(settings.end.count)) });
    }
    return text;
}