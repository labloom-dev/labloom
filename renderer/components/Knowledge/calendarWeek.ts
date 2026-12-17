import { secondsPerDay } from "../../../shared/content/time";
import { type CalendarDateType, type CalendarPage } from "../../../shared/workspace/calendar";
import { calendarDuration, calendarPoint } from "../../../shared/workspace/calendarTime";

export type WeekEntry = {
    page: CalendarPage;
    day: number;
    time: number | null;
    from: number;
    to: number;
    lane: number;
    lanes: number;
    last: boolean;
};

function placeOverlaps(entries: WeekEntry[]): void {
    const ends: number[] = [];
    let first = 0, end = -1;
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.from >= end) {
            for (; first < i; first++) entries[first].lanes = ends.length;
            ends.length = 0;
            end = -1;
        }
        const free = ends.findIndex(value => value <= entry.from);
        entry.lane = free < 0 ? ends.length : free;
        ends[entry.lane] = Math.max(entry.to, entry.from + 1);
        end = Math.max(end, ends[entry.lane]);
    }
    for (; first < entries.length; first++) entries[first].lanes = ends.length;
}

export function calendarWeek(pages: CalendarPage[], days: number[], precision: CalendarDateType, zone: string,
    compare: Intl.Collator["compare"]): WeekEntry[][] {
    const columns: WeekEntry[][] = days.map(() => []);
    const first = days[0];
    for (const page of pages) {
        if (precision === "day") {
            const time = page.start === null ? null : calendarPoint(page.start, zone).minute;
            columns[(page.date - first) / secondsPerDay]?.push({ page, day: page.date, time, from: 0, to: 0, lane: 0, lanes: 1, last: true });
            continue;
        }
        const start = calendarPoint(page.date, zone);
        const end = calendarPoint(page.end !== null && page.end >= page.date ? page.end : page.date + calendarDuration(precision), zone);
        for (let i = Math.max(0, (start.day - first) / secondsPerDay); i < days.length; i++) {
            const day = days[i];
            if (day > end.day || day === end.day && day > start.day && !end.minute) break;
            const from = day === start.day ? start.minute : 0;
            const to = day === end.day ? end.minute : 1440;
            columns[i].push({ page, day, time: start.minute, from, to: Math.max(from, to), lane: 0, lanes: 1,
                last: day === end.day || day + secondsPerDay === end.day && !end.minute });
        }
    }
    for (const column of columns) {
        column.sort((a, b) => (precision === "day" ? (a.time ?? -1) - (b.time ?? -1) : a.from - b.from) ||
            compare(a.page.title, b.page.title) || a.page.id.localeCompare(b.page.id));
        if (precision !== "day") placeOverlaps(column);
    }
    return columns;
}