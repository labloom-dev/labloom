import { pageHistory } from "./support/history";
import { knowledgeServices, historyServices, session, type Knowledge } from "./support/session";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createWorkspace, openWorkspace } from "./support/session";
import { builtinAttrs } from "../shared/attrs/builtins";
import { calendarIndex } from "../main/knowledge/query";
import { overviewIndex } from "../main/knowledge/records";
import { defaultCalendar } from "../shared/workspace/calendar";
import { overviewOverdue } from "../shared/workspace/overview";
import { convertValue } from "../shared/attrs/convert";
import { display, libraryText, search } from "../shared/attrs/format";
import { createI18n } from "../shared/i18n";
import { languages } from "../shared/locale";
import { defaultValue, encodeValue, validateDefinition, validateValue } from "../shared/attrs/values";
import { repeatText } from "../shared/content/repeatText";
import { changeRepeatTime, nextRepeatAfter, nextRepeatDay, repeatAllows, repeatDate, shiftedRepeatTime, type RepeatRule, type RepeatSettings } from "../shared/content/repeat";
import { dayToSeconds, monthToSeconds, secondsToDay, secondsToHour, secondsToMinute, secondsToMonth, secondsToSecond, secondsToYear, timeToSeconds, timeTypes, wallToSeconds, yearToSeconds } from "../shared/content/time";
import { type AttributeDefinition, type AttributeType, type AttributeValue } from "../shared/types/attributes";
import { hasFailure } from "./failures";

const definition = (type: AttributeType, id = "custom:" + randomUUID()): AttributeDefinition => ({ name: "属性", id, type, metadata: {} });
const zone = "Asia/Shanghai";
const instant = Date.UTC(2026, 10, 7, 17, 12, 56) / 1000;

function fixture(t: TestContext): ReturnType<typeof createWorkspace> & { service: Knowledge; setZone: (value: string) => void } {
    const workspace = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "time-precision-")), { timeZone: () => timeZone });
    t.after(() => {
        session.close();
    });
    let timeZone = zone;
    const service = knowledgeServices();
    return { ...workspace, service, setZone: (value: string) => timeZone = value };
}

test("five nullable precisions validate UTC boundaries and reject legacy type names", () => {
    const day = dayToSeconds("2026-11-11"), month = monthToSeconds("2026-11"), year = yearToSeconds("2026");
    for (const type of timeTypes) {
        const def = definition(type);
        validateDefinition(def);
        assert.equal(defaultValue(type), null);
        assert.equal(encodeValue(def, null), null);
        for (const value of [1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER, "2026-11-11", "", [], false]) assert.throws(() => validateValue(def, value));
    }
    for (const type of ["minute", "hour"] as const) for (const value of [instant, instant + 1, -1, 0]) validateValue(definition(type), value);
    for (const [type, good, bad] of [["day", day, day + 8 * 3600], ["month", month, day], ["year", year, month]] as const) {
        validateValue(definition(type), good);
        assert.throws(() => validateValue(definition(type), bad));
        assert.throws(() => validateValue(definition(type), good + 1));
    }
    for (const type of ["date", "datetime"]) assert.throws(() => validateDefinition({ ...definition("day"), type }));
});

test("UTC calendar parsers reject rollover and round-trip leap days and four-digit years", () => {
    for (const day of ["0001-01-01", "1969-12-31", "2024-02-29", "2026-11-11", "9999-12-31"]) assert.equal(secondsToDay(dayToSeconds(day)), day);
    assert.equal(secondsToMonth(monthToSeconds("2026-11")), "2026-11");
    assert.equal(secondsToYear(yearToSeconds("2026")), "2026");
    for (const day of ["2026-02-29", "2026-04-31", "2026-13-01", "2026-00-01", "2026-11-00", "2026-1-01"]) assert.throws(() => dayToSeconds(day));
    for (const month of ["2026-13", "2026-00", "2026-1", "2026-11-01"]) assert.throws(() => monthToSeconds(month));
    for (const year of ["26", "20260", "abcd", "2026-01"]) assert.throws(() => yearToSeconds(year));
    for (const wall of ["2026-02-29T14:30", "2026-11-11T24:00", "2026-11-11T14:60"]) assert.throws(() => wallToSeconds(wall, zone));
});

test("fixed timestamps show seconds, minutes and hours in the selected time zone", () => {
    const timestamp = Date.UTC(2026, 10, 24, 6, 20, 5) / 1000;
    assert.equal(secondsToSecond(timestamp, "Asia/Singapore"), "2026-11-24 14:20:05");
    assert.equal(secondsToSecond(timestamp, "America/Los_Angeles"), "2026-11-23 22:20:05");
    assert.equal(secondsToMinute(timestamp, "Asia/Singapore"), "2026-11-24 14:20");
    assert.equal(secondsToHour(timestamp, "Asia/Singapore"), "2026-11-24 14:00");
    assert.equal(secondsToDay(timestamp, "America/Los_Angeles"), "2026-11-23");
    assert.equal(secondsToSecond(dayToSeconds("0001-01-02"), "UTC"), "0001-01-02 00:00:00");
    assert.equal(secondsToSecond(dayToSeconds("0000-01-02"), "UTC"), "0000-01-02 00:00:00");
    const sample = wallToSeconds("2026-12-15T09:30", "Asia/Shanghai");
    assert.equal(secondsToMinute(sample, "UTC"), "2026-12-15 01:30");
    assert.throws(() => wallToSeconds("2026-03-08T02:30", "America/New_York"), hasFailure("time-dst-gap"));
    assert.throws(() => wallToSeconds("2026-11-01T01:30", "America/New_York"), hasFailure("time-dst-overlap"));
});

test("a schedule validates the submitted range against the effective stored endpoints", t => {
    const { service } = fixture(t);
    const start = wallToSeconds("2026-12-15T23:30", zone), end = start + 3600;
    const page = service.create("editable", "Range", { schedule_end: end }), pageId = page.id;
    const source = pageHistory(pageId), original = service.get(pageId).attributes;
    const write = (attributes: Record<string, AttributeValue>): string => service.commitEdit({ pageId, batch: 0, blocks: [], attributes }, source).status;
    assert.throws(() => write({ schedule_start: end + 1, pinned: true }), hasFailure("schedule-end-before-start"));
    assert.deepEqual(service.get(pageId).attributes, original);
    assert.equal(historyServices().state(source).canUndo, false);
    assert.equal(write({ schedule_start: end }), "saved");
    assert.throws(() => service.attributes.write(pageId, { schedule_end: start }), hasFailure("schedule-end-before-start"));
    assert.equal(service.get(pageId).attributes.schedule_end, end);
    assert.equal(write({ schedule_start: end + 86400, schedule_end: end + 90000 }), "saved");
    assert.equal(write({ schedule_start: start, schedule_end: end }), "saved");
    assert.equal(write({ schedule_end: null }), "saved");
    assert.equal(service.get(pageId).attributes.schedule_start, start);
    assert.throws(() => service.create("editable", "Invalid range", { schedule_start: end, schedule_end: start }), hasFailure("schedule-end-before-start"));
    assert.equal(service.list({ keyword: "Invalid range" }).total, 0);
});

test("overview uses an explicit deadline or waits for the end of the local calendar day", t => {
    const { service } = fixture(t);
    const day = dayToSeconds("2026-12-15"), midnight = wallToSeconds("2026-12-16T00:00", zone);
    const start = midnight - 7200, end = midnight - 3600;
    const dated = service.create("editable", "Day", { schedule_date: day, task_status: "todo" });
    const timed = service.create("editable", "Time", { schedule_date: day, schedule_start: start, schedule_end: end, task_status: "todo" });
    const finished = service.create("editable", "Done", { schedule_date: day, schedule_end: end, task_status: "done" });
    const query = { date: "schedule_date", status: "task_status", recent: [] };
    const { tasks } = overviewIndex(query);
    const calendarDay = tasks.find(task => task.id === dated.id)!, deadline = tasks.find(task => task.id === timed.id)!;
    assert.equal(tasks.some(task => task.id === finished.id), false);
    assert.equal(deadline.deadline, end);
    assert.equal(overviewOverdue(deadline, end - 1, secondsToDay(end - 1, zone)), false);
    assert.equal(overviewOverdue(deadline, end, secondsToDay(end, zone)), true);
    assert.equal(overviewOverdue(calendarDay, midnight - 1, secondsToDay(midnight - 1, zone)), false);
    assert.equal(overviewOverdue(calendarDay, midnight, secondsToDay(midnight, zone)), true);
    const exact = overviewIndex({ ...query, date: "schedule_start" }).tasks.find(task => task.id === timed.id)!;
    assert.equal(exact.deadline, start);
});

test("library cell text for every time precision is the same in Chinese and English", () => {
    const cases = [
        ["minute", instant, "2026-11-08 01:12"],
        ["hour", instant, "2026-11-08 01:00"],
        ["day", dayToSeconds("2026-11-08"), "2026-11-08"],
        ["month", monthToSeconds("2026-11"), "2026-11"],
        ["year", yearToSeconds("2026"), "2026"]
    ] as const;
    for (const language of languages) {
        const locale = createI18n(language);
        for (const [type, value, expected] of cases) {
            assert.equal(libraryText(definition(type), value, language, zone, (key, options) => locale.t(key, options), {}), expected);
        }
    }
});

test("display and search use UTC for calendar precision and the selected zone for instants", () => {
    for (const timeZone of [zone, "UTC", "America/New_York", "invalid-zone"]) {
        for (const [type, value, expected] of [["day", dayToSeconds("2026-11-11"), "2026-11-11"], ["month", monthToSeconds("2026-11"), "2026-11"], ["year", yearToSeconds("2026"), "2026"]] as const) {
            assert.equal(display(definition(type), value, { zone: timeZone }), expected);
            assert.equal(search(definition(type), value, { zone: timeZone }), expected);
        }
    }
    assert.equal(display(definition("minute"), instant, { zone }), "2026-11-08 01:12");
    assert.equal(display(definition("minute"), instant, { zone: "UTC" }), "2026-11-07 17:12");
    const hourZone = "Asia/Singapore", text = "2026-11-24 14:00";
    const hour = timeToSeconds("hour", text, hourZone);
    assert.equal(hour, Date.UTC(2026, 10, 24, 6) / 1000);
    assert.equal(timeToSeconds("hour", "2026-11-24 14时", hourZone), hour);
    assert.equal(timeToSeconds("hour", "2026-11-24 14", hourZone), hour);
    assert.throws(() => timeToSeconds("hour", "2026-11-24 14:20", hourZone));
    assert.equal(display(definition("hour"), hour, { zone: hourZone }), text);
    assert.equal(search(definition("hour"), hour, { zone: hourZone }), text);
});

test("retyping date precision resets values, including valid dates represented as text or numbers", () => {
    const samples = [instant, instant, dayToSeconds("2026-11-11"), monthToSeconds("2026-11"), yearToSeconds("2026")];
    for (const [index, from] of timeTypes.entries()) {
        const value = samples[index], source = definition(from);
        assert.equal(convertValue(source, source, value), value);
        for (const to of [...timeTypes, "number", "string", "boolean"] as const) {
            if (to !== from) assert.equal(convertValue(source, definition(to), value), defaultValue(to));
        }
        assert.equal(convertValue(definition("string"), source, display(source, value, { zone })), null);
        assert.equal(convertValue(definition("number"), source, value), null);
    }
});

test("all precisions persist as SQLite integers and rejected writes roll back atomically", t => {
    const { service, database } = fixture(t);
    const page = service.create("editable", "A", { schedule_date: dayToSeconds("2026-11-11") });
    const values = [instant, instant, dayToSeconds("2026-11-11"), monthToSeconds("2026-11"), yearToSeconds("2026")];
    for (const [index, type] of timeTypes.entries()) {
        const def = definition(type);
        assert.equal(service.setDefinition(def.id, def), null);
        service.attributes.write(page.id, { [def.id]: values[index] });
        assert.deepEqual(database.prepare("SELECT value,typeof(value) AS type FROM page_attrs WHERE page_id=? AND attr_id=?").get(page.id, def.id), { value: values[index], type: "integer" });
        assert.throws(() => service.attributes.write(page.id, { pinned: true, [def.id]: type === "minute" || type === "hour" ? 1.5 : values[index] + 1 }));
        assert.equal(service.get(page.id).attributes.pinned, false);
        service.attributes.write(page.id, { [def.id]: null });
        assert.equal(service.get(page.id).attributes[def.id], null);
    }
    for (const type of ["date", "datetime"]) assert.throws(() => service.setDefinition("custom:" + randomUUID(), { ...definition("day"), type } as AttributeDefinition));
    for (const id of ["created_at", "modified_at", "recycled_at", "schedule_start", "schedule_end", "feed_last_checked"] as const) assert.equal(service.attributes.definition(id).type, "minute");
    assert.equal(service.attributes.definition("schedule_date").type, "day");
    assert.equal(service.attributes.definition("paper_year").type, "string");
    assert.equal(builtinAttrs.paper_year.type, "string");
});

test("definition preview and commit share conversion, invalidate undo, and refresh tokens after a zone change", t => {
    const { service, setZone } = fixture(t);
    const history = historyServices();
    const page = service.create("editable", "A"), def = definition("minute");
    service.setDefinition(def.id, def);
    assert.equal(service.commitEdit({ pageId: page.id, batch: 1, blocks: [], attributes: { [def.id]: instant } }, pageHistory(page.id)).status, "saved");
    assert.equal(history.state(pageHistory(page.id)).canUndo, true);
    const target = { ...def, type: "day" as const };
    const preview = service.setDefinition(def.id, target)!;
    assert.deepEqual(preview.pages.map(p => p.id), [page.id]);
    assert.equal(service.get(page.id).attributes[def.id], instant);
    setZone("UTC");
    const updated = service.setDefinition(def.id, target, preview.token)!;
    assert.notEqual(updated.token, preview.token);
    assert.equal(service.get(page.id).attributes[def.id], instant);
    assert.equal(service.setDefinition(def.id, target, updated.token), null);
    assert.equal(service.get(page.id).attributes[def.id], null);
    assert.equal(history.state(pageHistory(page.id)).canUndo, false);
    service.attributes.write(page.id, { [def.id]: dayToSeconds("2026-11-07") });
    const text = { ...target, type: "string" as const };
    const back = service.setDefinition(def.id, text)!;
    service.setDefinition(def.id, text, back.token);
    assert.equal(service.get(page.id).attributes[def.id], "");
});

test("calendar search and grouping stay on the same day after changing zones and reopening", t => {
    const { service, info, setZone } = fixture(t);
    const day = dayToSeconds("2026-11-11");
    const event = service.create("editable", "A", { schedule_date: day });
    const task = service.create("editable", "B", { schedule_date: day, schedule_start: instant });
    for (const timeZone of [zone, "UTC", "America/New_York"]) {
        setZone(timeZone);
        assert.deepEqual(new Set(service.list({ keyword: "2026-11" }).items.map(p => p.id)), new Set([event.id, task.id]));
        assert.equal(service.list({ keyword: "2026-11-11" }).total, 2);
        assert.equal(service.list({ keyword: String(day) }).total, 0);
        const { rows } = calendarIndex({ date: defaultCalendar.date, conditions: [], language: "en", from: day, to: day + 86400 });
        assert.deepEqual(new Set(rows.map(row => row.id)), new Set([event.id, task.id]));
        assert.ok(rows.every(row => secondsToDay(row.date) === "2026-11-11"));
    }
    session.close();
    openWorkspace(info.path, undefined, { timeZone: () => "America/New_York" });
    t.after(() => session.close());
    const next = knowledgeServices();
    assert.equal(next.get(event.id).attributes.schedule_date, day);
    assert.equal(next.list({ keyword: "2026-11-11" }).total, 2);
    assert.equal(calendarIndex({ date: defaultCalendar.date, conditions: [], language: "en", from: day, to: day + 86400 }).rows.find(row => row.id === event.id)?.date, day);
});

function repeatFixture(date: string, settings: Partial<RepeatSettings>, zone = "UTC", clock = "14:00", weekStartsOn: 0 | 1 = 1): RepeatRule {
    const day = dayToSeconds(date), at = wallToSeconds(date + "T" + clock, zone);
    return {
        field: "start", precision: "minute", zone, weekStartsOn, times: { start: { precision: "minute", value: at } },
        settings: { every: "1", unit: "day", weekdays: [], end: { kind: "never" }, ...settings },
        anchorDay: day, originDay: day, clockShift: 0, progress: { day, at, id: "first", count: 1, before: null }
    };
}

test("repeat summaries format each unit, weekdays and ending in both languages", () => {
    const date = { kind: "date", day: dayToSeconds("2027-01-31") } as const;
    const count = { kind: "count", count: "10" } as const;
    const cases = [
        [{ unit: "day" }, "每 1 天", "Every 1 day"],
        [{ unit: "day", every: "3", end: count }, "每 3 天，共 10 次", "Every 3 days, 10 total"],
        [{ unit: "week", weekdays: [1], end: date }, "每 1 周的周一，到 2027-01-31", "Every 1 week on Monday, through 2027-01-31"],
        [{ unit: "week", every: "2", weekdays: [4, 1] }, "每 2 周的周一、周四", "Every 2 weeks on Monday, Thursday"],
        [{ unit: "month" }, "每 1 个月", "Every 1 month"],
        [{ unit: "month", every: "2" }, "每 2 个月", "Every 2 months"],
        [{ unit: "year" }, "每 1 年", "Every 1 year"],
        [{ unit: "year", every: "2" }, "每 2 年", "Every 2 years"]
    ] satisfies [Partial<RepeatSettings>, string, string][];
    for (const language of languages) {
        const locale = createI18n(language);
        for (const [settings, chinese, english] of cases) {
            const rule = repeatFixture("2026-12-14", settings);
            assert.equal(repeatText(rule, language, (key, options) => locale.t(key, options)), language === "zh-CN" ? chinese : english);
        }
    }
});

test("repeat dates keep their anchor across intervals, week boundaries, short months and leap years", () => {
    const next = (rule: RepeatRule, count: number): string[] => {
        let after = rule.anchorDay;
        return Array.from({ length: count }, () => {
            after = nextRepeatDay(rule, after)!;
            return secondsToDay(after);
        });
    };
    assert.deepEqual(next(repeatFixture("2026-12-29", { every: "3" }), 2), ["2027-01-01", "2027-01-04"]);
    assert.deepEqual(next(repeatFixture("2026-12-14", { unit: "week", every: "2", weekdays: [1, 4] }), 4),
        ["2026-12-17", "2026-12-28", "2026-12-31", "2027-01-11"]);
    const weekly: Partial<RepeatSettings> = { unit: "week", every: "2", weekdays: [0, 1] };
    assert.deepEqual(next(repeatFixture("2026-12-14", weekly), 2), ["2026-12-20", "2026-12-28"]);
    assert.deepEqual(next(repeatFixture("2026-12-14", weekly, "UTC", "14:00", 0), 2), ["2026-12-27", "2026-12-28"]);
    assert.deepEqual(next(repeatFixture("2027-01-31", { unit: "month" }), 3), ["2027-02-28", "2027-03-31", "2027-04-30"]);
    assert.deepEqual(next(repeatFixture("2027-01-31", { unit: "month", every: "2" }), 3), ["2027-03-31", "2027-05-31", "2027-07-31"]);
    assert.deepEqual(next(repeatFixture("2024-02-29", { unit: "year" }), 4), ["2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"]);
    assert.equal(nextRepeatDay(repeatFixture("2026-12-14", { every: "9999999999999999999999999" }), dayToSeconds("2026-12-14")), null);
    assert.equal(repeatAllows({ kind: "date", day: dayToSeconds("2026-12-14") }, dayToSeconds("2026-12-14"), 1), true);
    assert.equal(repeatAllows({ kind: "date", day: dayToSeconds("2026-12-14") }, dayToSeconds("2026-12-15"), 1), false);
    assert.equal(repeatAllows({ kind: "count", count: "3" }, 0, 2), true);
    assert.equal(repeatAllows({ kind: "count", count: "3" }, 0, 3), false);
});

test("only generated dates resolve DST gaps and overlaps, while other dates retain their wall time", () => {
    const zone = "America/New_York", spring = repeatFixture("2026-03-07", {}, zone, "02:30");
    const fall = repeatFixture("2026-10-31", {}, zone, "01:30");
    assert.equal(repeatDate(spring, dayToSeconds("2026-03-08")).value, Date.parse("2026-03-08T07:00:00Z") / 1000);
    assert.equal(repeatDate(spring, dayToSeconds("2026-03-09")).value, Date.parse("2026-03-09T06:30:00Z") / 1000);
    assert.equal(repeatDate(fall, dayToSeconds("2026-11-01")).value, Date.parse("2026-11-01T05:30:00Z") / 1000);
    assert.throws(() => wallToSeconds("2026-03-08T02:30", zone));
    assert.throws(() => wallToSeconds("2026-11-01T01:30", zone));
    const apia = repeatFixture("2011-12-29", {}, "Pacific/Apia", "12:00");
    assert.equal(repeatDate(apia, dayToSeconds("2011-12-30")).value, Date.parse("2011-12-30T10:00:00Z") / 1000);
});

test("time values move across midnight, and a time-only edit keeps a 31st-of-month anchor", () => {
    const zone = "Asia/Singapore", weekly = repeatFixture("2026-12-14", { unit: "week", weekdays: [1] }, zone, "23:00");
    const next = nextRepeatAfter(weekly, weekly.progress.at)!;
    assert.equal(next.value, wallToSeconds("2026-12-21T23:00", zone));
    assert.equal(shiftedRepeatTime(weekly, { precision: "minute", value: wallToSeconds("2026-12-15T01:00", zone) }, next.day),
        wallToSeconds("2026-12-22T01:00", zone));
    const monthly = repeatFixture("2027-01-31", { unit: "month" }, zone);
    const february = repeatDate(monthly, dayToSeconds("2027-02-28"));
    const edited = changeRepeatTime(monthly, february, wallToSeconds("2027-02-28T15:00", zone));
    assert.equal(edited.anchorDay, monthly.anchorDay);
    assert.equal(nextRepeatAfter(edited, february.at + 3600)!.value, wallToSeconds("2027-03-31T15:00", zone));
    assert.equal(shiftedRepeatTime(edited, { precision: "month", value: dayToSeconds("2026-12-01") }, dayToSeconds("2027-03-31")), dayToSeconds("2027-02-01"));
    assert.equal(shiftedRepeatTime(edited, { precision: "year", value: dayToSeconds("2026-01-01") }, dayToSeconds("2028-01-31")), dayToSeconds("2027-01-01"));
});