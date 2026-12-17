import { pageHistory, workspaceHistory } from "./support/history";
import { events } from "./support/session";
import { duplicate } from "../main/knowledge/copyPage";
import { processRepeats, readRepeat, saveRepeat, stopRepeat } from "../main/knowledge/repeat";
import { purge } from "../main/knowledge/purge";
import { recalculateAll } from "../main/knowledge/timers";
import { overviewIndex } from "../main/knowledge/records";
import { viewIndex } from "../main/knowledge/query";
import { hasFailure } from "./failures";
import { type RepeatSettings } from "../shared/content/repeat";
import { blockText, payload } from "../shared/content/blocks";
import { knowledgeServices, historyServices, session, type Knowledge, type History } from "./support/session";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createWorkspace, openWorkspace } from "./support/session";
import { dayToSeconds, monthToSeconds, yearToSeconds, wallToSeconds } from "../shared/content/time";
import { type Notice } from "../shared/types/knowledge";
import { type AttributeValue } from "../shared/types/attributes";
import { denseCalendarDay, seedCalendar } from "./perf/calendar-fixture";

const leads = (timers: Knowledge["timers"], pageId: string, attrId: string): number[] => (timers.settings(pageId)[attrId] ?? [])
    .flatMap(setting => setting.timing.kind === "relative" ? [setting.timing.leadSeconds] : []);

function fixture(t: TestContext): ReturnType<typeof createWorkspace> & { clock: { now: number; zone: string }; knowledge: Knowledge; history: History; delivered: Notice[]; bodies: string[]; check: () => Promise<void>; edit: (pageId: string, attributes: Record<string, AttributeValue>) => void } {
    const ws = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "timers-")), { timeZone: () => clock.zone, clock: () => clock.now }), clock = { now: Date.UTC(2026, 10, 13), zone: "Asia/Shanghai" };
    t.after(() => {
        session.close();
    });
    const knowledge = knowledgeServices(), history = historyServices(), delivered: Notice[] = [], bodies: string[] = [];
    const check = (): Promise<void> => knowledge.timers.check((notice, body) => {
        delivered.push(notice);
        bodies.push(body);
    });
    const edit = (pageId: string, attributes: Record<string, AttributeValue>): void => {
        assert.equal(knowledge.commitEdit({ pageId, batch: 0, blocks: [], attributes }, pageHistory(pageId)).status, "saved");
    };
    return { ...ws, clock, knowledge, history, delivered, bodies, check, edit };
}

test("calendar benchmark data covers ten years, a dense month and both notification states", t => {
    const { database, knowledge } = fixture(t);
    seedCalendar(database);
    const dates = database.prepare("SELECT count(*) FROM page_attrs WHERE attr_id='schedule_date' AND value>=? AND value<?").pluck();
    const day = 86400;
    assert.equal(dates.get(dayToSeconds("2021-11-24"), dayToSeconds("2031-11-25")), 10000);
    assert.equal(dates.get(dayToSeconds("2026-11-01"), dayToSeconds("2026-12-01")), 600);
    assert.equal(dates.get(denseCalendarDay, denseCalendarDay + day), 200);
    assert.ok(Number(dates.get(dayToSeconds("2021-11-24"), dayToSeconds("2022-11-24"))) > 0);
    assert.ok(Number(dates.get(dayToSeconds("2030-11-24"), dayToSeconds("2031-11-25"))) > 0);
    const count = database.prepare("SELECT count(*) FROM page_attrs WHERE attr_id=? AND value IS NOT NULL").pluck();
    assert.equal(count.get("schedule_start"), 6666);
    assert.equal(count.get("task_status"), 8000);
    assert.ok(database.prepare("SELECT 1 FROM page_attrs WHERE attr_id='task_status' AND value='done'").get());
    const notices = knowledge.timers.notices();
    assert.equal(notices.length, 400);
    assert.equal(notices.filter(notice => !notice.seen).length, 200);
});

test("two leads on the same time attribute fire once, and adding a reminder does not erase another notification", async t => {
    const f = fixture(t), due = Math.floor(f.clock.now / 1000) + 3600, page = f.knowledge.create("editable", "组会", { schedule_start: due });
    f.knowledge.timers.set(page.id, "schedule_start", 600, true);
    f.knowledge.timers.set(page.id, "schedule_start", 0, true);
    f.clock.now = (due - 600) * 1000;
    await f.check();
    assert.equal(f.delivered.length, 1);
    assert.equal(f.bodies[0], "组会\n开始时间 2026-11-13 09:00");
    f.knowledge.timers.set(page.id, "schedule_start", 300, true);
    assert.equal(f.knowledge.timers.notices().length, 1);
    await f.check();
    assert.equal(f.delivered.length, 1);
    f.clock.now = due * 1000;
    await f.check();
    assert.equal(f.delivered.length, 3);
    await f.check();
    assert.equal(f.delivered.length, 3);
    assert.deepEqual(leads(f.knowledge.timers, page.id, "schedule_start"), [0, 300, 600]);
});

test("removing one reminder preserves earlier notices, other plans and later replacements", async t => {
    const f = fixture(t), now = f.clock.now / 1000, timers = f.knowledge.timers;
    const page = f.knowledge.create("editable", "A", { schedule_start: now + 600, schedule_end: now + 3600 });
    const field = "schedule_start";
    timers.set(page.id, field, 300, true);
    timers.set(page.id, field, 0, true);
    f.clock.now += 300000;
    await f.check();
    const [notice] = timers.notices();
    timers.read({ id: notice.id });
    const [future, elapsed] = timers.settings(page.id)[field];
    timers.remove(page.id, field, elapsed.id);
    assert.deepEqual(timers.notices(), [{ ...notice, seen: true }]);
    assert.deepEqual(timers.settings(page.id)[field], [future]);
    assert.throws(() => timers.remove(page.id, "schedule_end", future.id), hasFailure("timer-plan-missing"));
    const other = f.knowledge.create("editable", "B", { schedule_start: now + 1200 });
    timers.set(other.id, field, 0, true);
    assert.throws(() => timers.remove(other.id, field, future.id), hasFailure("timer-plan-missing"));
    assert.equal(timers.nextReminderDue(), now + 600);
    let reschedules = 0;
    t.after(events.subscribe(event => {
        if (event.type === "reminder-timers-due") reschedules++;
    }));
    timers.remove(page.id, field, future.id);
    assert.equal(reschedules, 1);
    assert.equal(timers.nextReminderDue(), now + 1200);
    timers.set(page.id, field, 0, true);
    const [replacement] = timers.settings(page.id)[field];
    assert.notEqual(replacement.id, future.id);
    assert.throws(() => timers.remove(page.id, field, future.id), hasFailure("timer-plan-missing"));
    timers.set(page.id, field, replacement.timing, false, replacement.id);
    timers.remove(page.id, field, replacement.id);
    f.edit(page.id, { schedule_start: now + 900 });
    session.close();
    openWorkspace(f.info.path);
    assert.deepEqual(timers.settings(page.id), {});
    assert.deepEqual(timers.notices(), [{ ...notice, seen: true }]);
    f.clock.now += 900000;
    await f.check();
    assert.deepEqual(f.delivered.map(item => item.pageId), [page.id, other.id]);
});

test("an explicit reminder edit rejects past or stale previews, and date changes expire only the missed plans", async t => {
    const f = fixture(t), now = Math.floor(f.clock.now / 1000), attr = "schedule_start";
    const page = f.knowledge.create("editable", "Defense", { [attr]: now + 7200 });
    const timers = f.knowledge.timers;
    const first = { kind: "relative", leadSeconds: 1800 } as const, second = { kind: "relative", leadSeconds: 300 } as const;
    timers.set(page.id, attr, first, true);
    timers.set(page.id, attr, second, true);
    const original = timers.settings(page.id)[attr];
    const past = { kind: "absolute", at: now - 60 } as const;
    const future = { kind: "absolute", at: now + 120 } as const;
    assert.equal(timers.preview(page.id, attr, past), now - 60);
    assert.throws(() => timers.set(page.id, attr, past, true, original[0].id, past.at), hasFailure("timer-due-in-past"));
    assert.throws(() => timers.set(page.id, attr, future, true, original[0].id, future.at + 60), hasFailure("timer-invalid-settings"));
    assert.deepEqual(timers.settings(page.id)[attr], original);

    const expired: string[] = [];
    t.after(events.subscribe(event => {
        if (event.type === "knowledge") expired.push(...(event.change.expiredReminders ?? []));
    }));
    f.edit(page.id, { [attr]: now + 900 });
    const [remaining, missed] = timers.settings(page.id)[attr];
    assert.notEqual(remaining.id, original[0].id);
    assert.notEqual(missed.id, original[1].id);
    assert.equal(remaining.dueAt, now + 600);
    assert.deepEqual([missed.enabled, missed.status, missed.dueAt], [false, "expired", now - 900]);
    assert.deepEqual(expired, [page.id]);
    assert.deepEqual(timers.notices(), []);
    timers.set(page.id, attr, future, true, missed.id, future.at);
    const exact = timers.settings(page.id)[attr].find(setting => setting.timing.kind === "absolute")!;
    assert.notEqual(exact.id, missed.id);
    timers.set(page.id, attr, exact.timing, false, exact.id);
    assert.equal(timers.settings(page.id)[attr].find(setting => setting.id === exact.id)?.status, "disabled");
    f.clock.now = future.at * 1000;
    await f.check();
    assert.deepEqual(timers.notices(), []);
    assert.throws(() => timers.set(page.id, attr, future, true, exact.id), hasFailure("timer-due-in-past"));
    const reset = { kind: "absolute", at: now + 360 } as const;
    timers.set(page.id, attr, reset, true, exact.id, reset.at);
    f.clock.now = reset.at * 1000;
    await f.check();
    assert.deepEqual(timers.notices().map(notice => [notice.leadSeconds, notice.dueAt]), [[null, reset.at]]);
    f.clock.now = (now + 600) * 1000;
    await f.check();
    assert.deepEqual(timers.notices().map(notice => notice.leadSeconds), [300, null]);
});

test("repeated triggers preserve separate snapshots and clearing one does not change later plans", async t => {
    const f = fixture(t), now = Math.floor(f.clock.now / 1000), attr = "custom:" + randomUUID();
    const definition = { id: attr, name: "Original date", type: "minute" as const, metadata: {} };
    const timers = f.knowledge.timers;
    f.knowledge.setDefinition(attr, definition);
    const page = f.knowledge.create("editable", "Thesis", { [attr]: now + 3600 });
    timers.set(page.id, attr, 1800, true);
    f.clock.now = (now + 1800) * 1000;
    await f.check();
    const first = timers.notices()[0];
    timers.read(first);
    f.knowledge.setDefinition(attr, { ...definition, name: "New date" });
    f.edit(page.id, { [attr]: now + 7200 });
    f.clock.now = (now + 5400) * 1000;
    await f.check();
    const [latest, previous] = timers.notices();
    assert.notEqual(latest.id, previous.id);
    assert.deepEqual([previous.id, previous.attrName, previous.attrValue, previous.firedAt, previous.seen], [first.id, "Original date", now + 3600, now + 1800, true]);
    assert.deepEqual([latest.attrName, latest.attrValue, latest.firedAt, latest.seen], ["New date", now + 7200, now + 5400, false]);
    f.edit(page.id, { [attr]: now + 10800 });
    timers.clear(previous);
    const replacement = { ...definition, type: "string" as const }, impact = f.knowledge.setDefinition(attr, replacement);
    assert.ok(impact);
    f.knowledge.setDefinition(attr, replacement, impact.token);
    assert.deepEqual(timers.settings(page.id), {});
    assert.deepEqual(timers.notices(), [latest]);
});

test("dispatch and business-date recalculation roll back together with their dependent writes", async t => {
    const f = fixture(t), now = Math.floor(f.clock.now / 1000), attr = "schedule_start";
    const page = f.knowledge.create("editable", "Rollback", { [attr]: now + 600 });
    const timers = f.knowledge.timers;
    timers.set(page.id, attr, 0, true);
    const [original] = timers.settings(page.id)[attr];
    f.database.exec("CREATE TEMP TRIGGER stop_reschedule BEFORE UPDATE OF planned_at ON timers BEGIN SELECT RAISE(ABORT, 'Blocked reschedule'); END;");
    assert.throws(() => f.edit(page.id, { [attr]: now + 1200 }), /Blocked reschedule/);
    f.database.exec("DROP TRIGGER stop_reschedule");
    assert.equal(f.knowledge.get(page.id).attributes[attr], now + 600);
    assert.deepEqual(timers.settings(page.id)[attr], [original]);

    f.database.exec("CREATE TEMP TRIGGER stop_notice BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT, 'Blocked notice'); END;");
    f.clock.now = (now + 600) * 1000;
    await assert.rejects(f.check(), /Blocked notice/);
    assert.deepEqual(timers.settings(page.id)[attr], [original]);
    assert.deepEqual(timers.notices(), []);
    assert.deepEqual(f.delivered, []);
    f.database.exec("DROP TRIGGER stop_notice");
    await f.check();
    await f.check();
    assert.equal(f.delivered.length, 1);
    f.clock.now -= 600000;
    await f.check();
    f.clock.now += 600000;
    await f.check();
    assert.equal(timers.notices().length, 1);
});

test("opening a previously inactive workspace reschedules pending pure dates with the current application preference", async t => {
    const f = fixture(t), attr = "schedule_date", date = dayToSeconds("2026-11-14");
    const page = f.knowledge.create("editable", "Upcoming", { [attr]: date });
    const timers = f.knowledge.timers;
    timers.set(page.id, attr, 0, true);
    const [original] = timers.settings(page.id)[attr];
    session.close();
    f.clock.zone = "UTC";
    openWorkspace(f.info.path, f.info.id, { dateReminderTime: () => "12:00" });
    const [changed] = timers.settings(page.id)[attr];
    assert.notEqual(changed.id, original.id);
    assert.equal(changed.dueAt, wallToSeconds("2026-11-14T12:00", "UTC"));
    f.clock.now = changed.dueAt! * 1000;
    await f.check();
    const fired = timers.notices();
    assert.equal(fired.length, 1);
    session.close();
    openWorkspace(f.info.path, f.info.id, { dateReminderTime: () => "13:00" });
    assert.deepEqual(timers.notices(), fired);
    assert.equal(timers.nextReminderDue(), null);
});

test("read and clear operate on fired reminders and preserve pending timers and settings", async t => {
    const f = fixture(t), due = Math.floor(f.clock.now / 1000) + 600;
    const page = f.knowledge.create("editable", "A", { schedule_start: due });
    const timers = f.knowledge.timers;
    timers.set(page.id, "schedule_start", 300, true);
    timers.set(page.id, "schedule_start", 0, true);
    f.clock.now = (due - 300) * 1000;
    await f.check();
    const [notice] = timers.notices();
    assert.equal(notice.attrType, "minute");
    assert.equal(notice.attrValue, due);
    assert.equal(timers.unreadCount(), 1);
    timers.readAll();
    assert.equal(timers.unreadCount(), 0);
    timers.unread(notice);
    assert.equal(timers.unreadCount(), 1);
    assert.throws(() => timers.clear({ id: notice.id + "-stale" }), hasFailure("timer-invalid-notice"));
    assert.equal(timers.notices().length, 1);
    timers.clear(notice);
    assert.deepEqual(timers.notices(), []);
    f.clock.now = due * 1000;
    await f.check();
    assert.equal(timers.notices()[0].leadSeconds, 0);
    timers.clearAll();
    assert.deepEqual(timers.notices(), []);
    assert.deepEqual(leads(timers, page.id, "schedule_start"), [0, 300]);
});

test("an hour reminder uses the fixed hour format in its system notification body", async t => {
    const f = fixture(t), due = Math.floor(f.clock.now / 1000) + 6 * 3600 + 1205;
    const id = "custom:" + randomUUID();
    f.knowledge.setDefinition(id, { id, name: "讨论时间", type: "hour", metadata: {} });
    const page = f.knowledge.create("editable", "组会", { [id]: due });
    f.knowledge.timers.set(page.id, id, 0, true);
    f.clock.now = due * 1000;
    await f.check();
    assert.deepEqual(f.bodies, ["组会\n讨论时间 2026-11-13 14:00"]);
});

test("day, month and year reminders use local 09:00, and changing zones recalculates them", async t => {
    const f = fixture(t), page = f.knowledge.create("editable", "A", { schedule_date: dayToSeconds("2026-11-14") });
    f.knowledge.timers.set(page.id, "schedule_date", 86400, true);
    const query = f.database.prepare("SELECT due_at FROM timers WHERE page_id=? AND attr_id=?").pluck();
    assert.equal(query.get(page.id, "schedule_date"), wallToSeconds("2026-11-13T09:00", "Asia/Shanghai"));
    for (const [type, value, day] of [["month", monthToSeconds("2026-12"), "2026-12-01"], ["year", yearToSeconds("2027"), "2027-01-01"]] as const) {
        const id = "custom:" + randomUUID();
        f.knowledge.setDefinition(id, { id, name: "A", type, metadata: {} });
        f.edit(page.id, { [id]: value });
        f.knowledge.timers.set(page.id, id, 0, true);
        assert.equal(query.get(page.id, id), wallToSeconds(day + "T09:00", "Asia/Shanghai"));
    }
    f.clock.zone = "UTC";
    f.knowledge.timers.recalculateAll();
    assert.equal(query.get(page.id, "schedule_date"), wallToSeconds("2026-11-13T09:00", "UTC"));
});

test("time edits and undo reschedule reminders; empty values retain their settings and past values do not catch up", async t => {
    const f = fixture(t), now = Math.floor(f.clock.now / 1000), page = f.knowledge.create("editable", "A", { schedule_start: now + 3600 });
    f.knowledge.timers.set(page.id, "schedule_start", 0, true);
    f.edit(page.id, { schedule_start: now + 7200 });
    f.clock.now = (now + 3600) * 1000;
    await f.check();
    assert.equal(f.delivered.length, 0);
    f.clock.now = now * 1000;
    assert.equal(f.history.apply(pageHistory(page.id), "undo").status, "saved");
    assert.equal(f.database.prepare("SELECT due_at FROM timers").pluck().get(), now + 3600);
    assert.equal(f.history.apply(pageHistory(page.id), "redo").status, "saved");
    assert.equal(f.database.prepare("SELECT due_at FROM timers").pluck().get(), now + 7200);
    f.edit(page.id, { schedule_start: null });
    assert.equal(f.database.prepare("SELECT due_at FROM timers").pluck().get(), null);
    assert.equal(f.database.prepare("SELECT count(*) FROM timers").pluck().get(), 1);
    f.edit(page.id, { schedule_start: now - 1 });
    await f.check();
    assert.equal(f.delivered.length, 0);
    f.edit(page.id, { schedule_start: now + 100 });
    const [expired] = f.knowledge.timers.settings(page.id).schedule_start;
    assert.equal(expired.status, "expired");
    f.knowledge.timers.set(page.id, "schedule_start", expired.timing, true, expired.id);
    f.clock.now = (now + 100) * 1000;
    await f.check();
    assert.equal(f.delivered.length, 1);
});

test("recycle, restore, completed tasks, detached attributes and changed types update timer rows", async t => {
    const f = fixture(t), now = Math.floor(f.clock.now / 1000), page = f.knowledge.create("editable", "A", { schedule_start: now + 1000 });
    f.knowledge.timers.set(page.id, "schedule_start", 0, true);
    const preview = f.knowledge.trash([page.id], workspaceHistory);
    if (preview.status !== "confirmation") throw new Error("Expected confirmation");
    f.knowledge.trash([page.id], workspaceHistory, preview.preview.token);
    assert.equal(f.database.prepare("SELECT due_at FROM timers").pluck().get(), null);
    f.knowledge.restore([page.id], workspaceHistory);
    assert.equal(f.database.prepare("SELECT due_at FROM timers").pluck().get(), now + 1000);
    f.edit(page.id, { task_status: "done" });
    f.clock.now = (now + 1000) * 1000;
    await f.check();
    assert.equal(f.delivered.length, 0);
    const id = "custom:" + randomUUID(), definition = { id, type: "minute" as const, name: "A", metadata: {} };
    f.knowledge.setDefinition(id, definition);
    f.edit(page.id, { task_status: "todo", [id]: now + 2000 });
    f.knowledge.timers.set(page.id, id, 0, true);
    f.knowledge.commitEdit({ pageId: page.id, batch: 0, blocks: [], detach: [id] }, pageHistory(page.id));
    assert.equal(f.database.prepare("SELECT count(*) FROM timers WHERE attr_id=?").pluck().get(id), 0);
    f.edit(page.id, { [id]: now + 3000 });
    f.knowledge.timers.set(page.id, id, 0, true);
    const next = { ...definition, type: "string" as const }, impact = f.knowledge.setDefinition(id, next);
    if (impact) f.knowledge.setDefinition(id, next, impact.token);
    assert.equal(f.database.prepare("SELECT count(*) FROM timers WHERE attr_id=?").pluck().get(id), 0);
});

test("a scheduled reminder catches up after reopening and subsequent checks do not repeat it", async t => {
    const f = fixture(t), due = Math.floor(f.clock.now / 1000) + 1000, page = f.knowledge.create("editable", "A", { schedule_start: due });
    f.knowledge.timers.set(page.id, "schedule_start", 0, true);
    session.close();
    f.clock.now = (due + 1) * 1000;
    const notices: Notice[] = [];
    t.after(events.subscribe(event => {
        if (event.type === "reminder") notices.push(event.notice);
    }));
    openWorkspace(f.info.path);
    await Promise.resolve();
    assert.equal(notices.length, 1);
    assert.equal(notices[0].firedAt, due + 1);
    await f.check();
    assert.equal(notices.length, 1);
});

test("recycled pages persist across reopening and their missed reminders are not made up", async t => {
    const f = fixture(t), due = Math.floor(f.clock.now / 1000) + 60;
    const page = f.knowledge.create("editable", "A", { schedule_start: due });
    f.knowledge.timers.set(page.id, "schedule_start", 0, true);
    const preview = f.knowledge.trash([page.id], workspaceHistory);
    assert.equal(preview.status, "confirmation");
    f.knowledge.trash([page.id], workspaceHistory, preview.preview.token);
    f.clock.now += 86400000 * 365;
    await f.check();
    assert.deepEqual(f.delivered, []);
    session.close();
    openWorkspace(f.info.path);
    assert.equal(f.knowledge.get(page.id).attributes.recycle_reason, "manual_delete");
    f.knowledge.restore([page.id], workspaceHistory);
    await f.check();
    assert.deepEqual(f.delivered, []);
    assert.deepEqual(f.knowledge.timers.notices(), []);
});

test("notification identity and title are derived from the current page, with no undo entries for settings or reading", async t => {
    const f = fixture(t), due = Math.floor(f.clock.now / 1000) + 1000, page = f.knowledge.create("editable", "A"), id = "custom:" + randomUUID();
    f.knowledge.setDefinition(id, { id, name: "结束", type: "hour", metadata: {} });
    f.edit(page.id, { [id]: due });
    const history = f.history.state(pageHistory(page.id));
    f.knowledge.timers.set(page.id, id, 0, true);
    assert.deepEqual(f.history.state(pageHistory(page.id)), history);
    f.clock.now = due * 1000;
    await f.check();
    const notice = f.knowledge.timers.notices()[0];
    assert.equal(notice.seen, false);
    assert.equal(notice.attrName, "结束");
    f.knowledge.timers.read(notice);
    assert.equal(f.knowledge.timers.notices()[0].seen, true);
    const title = page.blocks[page.titleBlockId];
    f.knowledge.commitEdit({ pageId: page.id, batch: 0, blocks: [{ ...title, payload: { ...title.payload, inline: [{ type: "text", text: "B" }] } }] }, pageHistory(page.id));
    assert.equal(f.knowledge.timers.notices()[0].title, "B");
    const preview = f.knowledge.trash([page.id], workspaceHistory);
    if (preview.status === "confirmation") f.knowledge.trash([page.id], workspaceHistory, preview.preview.token);
    assert.deepEqual(f.knowledge.timers.notices(), []);
    f.knowledge.restore([page.id], workspaceHistory);
    assert.deepEqual(f.knowledge.timers.notices(), []);
});

test("unchanged writes, attribute renames and repeated enable requests preserve fired notifications", async t => {
    const f = fixture(t), due = Math.floor(f.clock.now / 1000) + 1000, page = f.knowledge.create("editable", "A"), id = "custom:" + randomUUID();
    const definition = { id, name: "A", type: "minute" as const, metadata: {} };
    f.knowledge.setDefinition(id, definition);
    f.edit(page.id, { [id]: due });
    f.knowledge.timers.set(page.id, id, 0, true);
    f.clock.now = due * 1000;
    await f.check();
    f.knowledge.timers.read(f.knowledge.timers.notices()[0]);
    f.knowledge.attributes.write(page.id, { [id]: due });
    assert.equal(f.knowledge.setDefinition(id, { ...definition, name: "B" }), null);
    assert.throws(() => f.knowledge.timers.set(page.id, id, 0, true), hasFailure("timer-due-in-past"));
    const notice = f.knowledge.timers.notices()[0];
    assert.equal(notice.attrName, "A");
    assert.equal(notice.firedAt, due);
    assert.equal(notice.seen, true);
    await f.check();
    assert.equal(f.delivered.length, 1);
});

const weeklyRepeat: RepeatSettings = { every: "1", unit: "week", weekdays: [1], end: { kind: "never" } };
const dailyRepeat: RepeatSettings = { ...weeklyRepeat, unit: "day", weekdays: [] };
const repeatTime = (text: string): number => wallToSeconds(text, "Asia/Shanghai");

test("setting and stopping repeat are reversible and restart from the original template", t => {
    const { info, clock, knowledge, history } = fixture(t);
    const start = repeatTime("2026-12-14T14:00"), end = repeatTime("2026-12-14T15:00");
    clock.now = (start - 1800) * 1000;
    const page = knowledge.create("editable", "Meeting", { schedule_start: start, schedule_end: end, task_status: "done", pinned: true });
    knowledge.timers.set(page.id, "schedule_start", 900, true);
    clock.now = (start + 60) * 1000;
    const source = pageHistory(page.id), before = readRepeat(page.id, "schedule_start");
    const save = (settings: RepeatSettings = weeklyRepeat): void => saveRepeat(page.id, "schedule_start", {
        version: readRepeat(page.id, "schedule_start").version, settings
    }, source);
    assert.equal(before.rule, null);
    save();
    const current = readRepeat(page.id, "schedule_start"), id = current.seriesId!, series = knowledge.get(id);
    assert.equal(series.title, "Meeting");
    assert.equal(series.attributes.schedule_start, null);
    assert.equal(series.attributes.schedule_end, null);
    assert.notEqual(series.attributes.task_status, "done");
    assert.equal(series.attributes.pinned, false);
    assert.equal(knowledge.get(page.id).attributes.schedule_start, start);
    assert.equal(knowledge.get(page.id).attributes.task_status, "done");
    const next = current.rule!.progress.id;
    assert.equal(knowledge.get(next).attributes.schedule_end, repeatTime("2026-12-21T15:00"));
    assert.deepEqual(leads(knowledge.timers, id, "schedule_start"), [900]);
    assert.deepEqual(knowledge.backlinks(id).map(link => link.sourceId).sort(), [page.id, next].sort());
    assert.throws(() => knowledge.commitEdit({ pageId: page.id, batch: 0, blocks: [], attributes: { repeat_series: null } }, source), hasFailure("attribute-readonly"));
    assert.throws(() => knowledge.commitEdit({ pageId: id, batch: 0, blocks: [], attributes: { schedule_start: start } }, pageHistory(id)), hasFailure("repeat-series-date"));
    assert.throws(() => readRepeat(page.id, "schedule_end"), hasFailure("repeat-unavailable"));
    assert.equal(history.apply(source, "undo").status, "saved");
    assert.equal(knowledge.get(page.id).attributes.repeat_series, undefined);
    assert.equal(knowledge.get(id).attributes.deleted, true);
    assert.equal(knowledge.get(next).attributes.deleted, true);
    assert.equal(history.apply(source, "redo").status, "saved");
    assert.equal(knowledge.get(id).attributes.deleted, false);
    stopRepeat(page.id, "schedule_start", readRepeat(page.id, "schedule_start").version!, source);
    assert.equal(knowledge.get(id).attributes.repeat_rule, undefined);
    assert.equal(knowledge.get(next).attributes.deleted, false);
    assert.equal(history.apply(source, "undo").status, "saved");
    assert.ok(knowledge.get(id).attributes.repeat_rule);
    assert.equal(history.apply(source, "redo").status, "saved");
    knowledge.rename(id, "Changed template", workspaceHistory);
    save({ ...weeklyRepeat, end: { kind: "count", count: "2" } });
    const restarted = readRepeat(page.id, "schedule_start");
    assert.equal(restarted.seriesId, id);
    assert.equal(restarted.rule!.progress.count, 2);
    assert.equal(knowledge.get(restarted.rule!.progress.id).title, "Changed template");
    processRepeats(info.id);
    assert.equal(restarted.rule!.progress.id, readRepeat(page.id, "schedule_start").rule!.progress.id);
    for (const copy of duplicate([page.id, id], workspaceHistory)) {
        const attributes = knowledge.get(copy).attributes;
        assert.equal(attributes.repeat_series, undefined);
        assert.equal(attributes.repeat_rule, undefined);
        assert.equal(attributes.independent, true);
    }
});

test("changing the next occurrence moves its time and preserves the monthly anchor and existing notes", t => {
    const { info, clock, knowledge, history, edit } = fixture(t);
    clock.now = repeatTime("2027-02-10T00:00") * 1000;
    const settings: RepeatSettings = { ...dailyRepeat, unit: "month" };
    const first = knowledge.create("editable", "Monthly", { schedule_start: repeatTime("2027-01-31T14:00"), schedule_end: repeatTime("2027-01-31T15:00") });
    const source = pageHistory(first.id);
    saveRepeat(first.id, "schedule_start", { version: null, settings }, source);
    let view = readRepeat(first.id, "schedule_start");
    const next = view.pendingId!, series = view.seriesId!, seriesSource = pageHistory(series), progress = view.rule!.progress;
    const save = (options: RepeatSettings, value?: number): void => {
        const version = readRepeat(series, "schedule_start").version;
        saveRepeat(series, "schedule_start", { version, settings: options, ...(value === undefined ? {} : { next: value }) }, seriesSource);
    };
    const end = { ...settings, end: { kind: "count", count: "5" } as const };
    save(end);
    assert.deepEqual(readRepeat(series, "schedule_start").rule!.progress, progress);
    assert.throws(() => save({ ...settings, every: "0" }), hasFailure("repeat-invalid"));
    assert.throws(() => save(settings, repeatTime("2027-02-09T00:00")), hasFailure("repeat-next-invalid"));
    assert.throws(() => save({ ...settings, end: { kind: "count", count: "1" } }), hasFailure("repeat-end-count"));
    assert.throws(() => save({ ...settings, end: { kind: "date", day: dayToSeconds("2027-02-15") } }), hasFailure("repeat-end-before-next"));
    knowledge.rename(next, "Edited this occurrence", workspaceHistory);
    save(end, repeatTime("2027-02-28T15:00"));
    assert.equal(knowledge.get(next).title, "Edited this occurrence");
    assert.equal(knowledge.get(next).attributes.schedule_end, repeatTime("2027-02-28T16:00"));
    assert.equal(history.apply(seriesSource, "undo").status, "saved");
    assert.equal(knowledge.get(next).attributes.schedule_end, repeatTime("2027-02-28T15:00"));
    assert.equal(history.apply(seriesSource, "redo").status, "saved");
    view = readRepeat(next, "schedule_start");
    assert.equal(view.rule!.anchorDay, dayToSeconds("2027-01-31"));
    edit(next, { schedule_start: repeatTime("2027-03-02T17:00"), schedule_end: repeatTime("2027-03-02T18:00") });
    assert.equal(readRepeat(first.id, "schedule_start").next?.value, repeatTime("2027-03-02T17:00"));
    clock.now = repeatTime("2027-02-28T15:00") * 1000;
    processRepeats(info.id);
    view = readRepeat(series, "schedule_start");
    assert.equal(view.next?.value, repeatTime("2027-03-31T15:00"));
    assert.equal(knowledge.get(next).attributes.schedule_start, repeatTime("2027-03-02T17:00"));
    assert.equal(history.state(seriesSource).canUndo, false);
});

test("due signals leave writing to the renderer request, catch up after reopening and preserve the stored timezone", async t => {
    const { info, clock, knowledge, check } = fixture(t);
    const wall = (day: string): number => repeatTime(day + "T14:00");
    clock.now = repeatTime("2026-12-14T09:00") * 1000;
    const p = knowledge.create("editable", "Group meeting", { schedule_start: wall("2026-12-14"), task_status: "done" });
    const source = pageHistory(p.id);
    saveRepeat(p.id, "schedule_start", { version: null, settings: { ...weeklyRepeat, end: { kind: "count", count: "10" } } }, source);
    const id = readRepeat(p.id, "schedule_start").seriesId!, template = knowledge.get(id);
    const body = template.blocks[template.children[0]];
    knowledge.commitEdit({ pageId: id, batch: 0, blocks: [{ ...body, payload: payload("paragraph", "Updated agenda") }] }, pageHistory(id));
    let signals = 0;
    const off = events.subscribe(event => {
        if (event.type === "repeats-due") signals++;
    });
    t.after(off);
    clock.now = wall("2026-12-14") * 1000;
    await check();
    assert.equal(signals, 1);
    assert.equal(readRepeat(id, "schedule_start").rule!.progress.count, 1);
    processRepeats(info.id);
    processRepeats(info.id);
    const next = readRepeat(id, "schedule_start");
    assert.equal(next.next?.value, wall("2026-12-21"));
    assert.equal(next.rule!.progress.count, 2);
    const generated = knowledge.get(next.pendingId!);
    assert.equal(blockText(generated.blocks[generated.children[0]]), "Updated agenda");
    clock.zone = "UTC";
    const reopen = (): void => {
        session.close();
        openWorkspace(info.path, info.id, { clock: () => clock.now, timeZone: () => clock.zone });
        processRepeats(info.id);
    };
    clock.now = wall("2027-01-06") * 1000;
    reopen();
    reopen();
    const later = readRepeat(id, "schedule_start");
    assert.equal(later.zone, "Asia/Shanghai");
    assert.equal(later.rule!.progress.count, 5);
    assert.equal(later.next?.value, wall("2027-01-11"));
    const dates = knowledge.backlinks(id).map(link => knowledge.get(link.sourceId).attributes.schedule_start);
    assert.deepEqual(dates.sort(), ["2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"].map(wall).sort());
    const tasks = overviewIndex({ date: "schedule_date", status: "task_status", recent: [id] });
    assert.ok(!tasks.taskIds.includes(id));
    assert.equal(tasks.recent[0].series, true);
    const list = (operator: "empty" | "not-empty"): string[] => viewIndex({ type: "library", language: "en", query: {
        conditions: [{ field: { kind: "attribute", id: "repeat_rule" }, operator, values: [] }], sort: []
    } }).ids;
    assert.deepEqual(list("not-empty"), [id]);
    assert.ok(!list("empty").includes(id));
});

test("skips a deleted occurrence, respects end dates, and restores a series without creating missed dates", t => {
    const { info, clock, knowledge, history } = fixture(t), wall = (day: string): number => repeatTime(day + "T09:00");
    clock.now = wall("2026-12-14") * 1000;
    const first = knowledge.create("editable", "Daily", { schedule_start: wall("2026-12-14") }), root = pageHistory(first.id);
    const cutoff: RepeatSettings = { ...dailyRepeat, end: { kind: "date", day: dayToSeconds("2026-12-20") } };
    saveRepeat(first.id, "schedule_start", { version: null, settings: cutoff }, root);
    const read = (): ReturnType<typeof readRepeat> => readRepeat(first.id, "schedule_start");
    const view = read(), id = view.seriesId!, skipped = view.pendingId!;
    const trash = (pageId: string): void => {
        const result = knowledge.trash([pageId], workspaceHistory);
        if (result.status === "confirmation") assert.equal(knowledge.trash([pageId], workspaceHistory, result.preview.token).status, "saved");
    };
    trash(skipped);
    processRepeats(info.id);
    assert.equal(read().rule!.progress.count, 2);
    assert.equal(read().next?.value, wall("2026-12-16"));
    saveRepeat(first.id, "schedule_start", { version: read().version, settings: cutoff }, root);
    assert.equal(read().rule!.progress.count, 2);
    clock.now = wall("2026-12-15") * 1000;
    processRepeats(info.id);
    assert.equal(read().next?.value, wall("2026-12-16"));
    assert.equal(read().rule!.progress.count, 3);
    trash(id);
    clock.now = wall("2026-12-21") * 1000;
    processRepeats(info.id);
    knowledge.restore([id], workspaceHistory);
    recalculateAll();
    processRepeats(info.id);
    assert.equal(read().rule!.progress.count, 3);
    saveRepeat(first.id, "schedule_start", { version: read().version, settings: dailyRepeat }, root);
    assert.equal(read().next?.value, wall("2026-12-22"));
    assert.equal(read().rule!.progress.count, 4);
    trash(id);
    clock.now = wall("2026-12-26") * 1000;
    assert.equal(knowledge.restore([id], workspaceHistory).status, "saved");
    assert.equal(read().next?.value, wall("2026-12-27"));
    assert.equal(read().rule!.progress.count, 5);
    assert.equal(history.apply(workspaceHistory, "undo").status, "saved");
    assert.equal(knowledge.get(id).attributes.deleted, true);
    assert.equal(history.apply(workspaceHistory, "redo").status, "saved");
    assert.equal(read().rule!.progress.count, 5);
    trash(id);
    const preview = purge([id]);
    assert.equal(preview.status, "confirmation");
    if (preview.status === "confirmation") assert.equal(purge([id], preview.token).status, "deleted");
    assert.equal(knowledge.get(first.id).attributes.repeat_series, undefined);
    assert.equal(read().rule, null);
    saveRepeat(first.id, "schedule_start", { version: null, settings: dailyRepeat }, root);
    assert.notEqual(read().seriesId, id);
});

test("due occurrences suppress expired reminders and arm passed leads for the coming occurrence", async t => {
    const { info, clock, knowledge, check, delivered, edit } = fixture(t), wall = (day: string): number => repeatTime(day + "T09:00");
    clock.now = (wall("2026-12-14") - 90000) * 1000;
    const page = knowledge.create("editable", "Daily", { schedule_start: wall("2026-12-14") });
    knowledge.timers.set(page.id, "schedule_start", 86400, true);
    knowledge.timers.set(page.id, "schedule_start", 900, true);
    saveRepeat(page.id, "schedule_start", { version: null, settings: dailyRepeat }, pageHistory(page.id));
    const series = readRepeat(page.id, "schedule_start").seriesId!;
    edit(page.id, { task_status: "done" });
    clock.now = (wall("2026-12-16") + 60) * 1000;
    processRepeats(info.id);
    await check();
    const upcoming = readRepeat(series, "schedule_start");
    assert.equal(upcoming.rule!.progress.count, 4);
    assert.equal(upcoming.next?.value, wall("2026-12-17"));
    assert.deepEqual(delivered.map(row => [row.pageId, row.leadSeconds]), [[upcoming.pendingId, 86400]]);
    clock.now = (wall("2026-12-17") - 900) * 1000;
    await check();
    assert.deepEqual(delivered.map(row => row.leadSeconds), [86400, 900]);
    assert.deepEqual(leads(knowledge.timers, series, "schedule_start"), [900, 86400]);
});

test("starting an expired series skips old dates across a reopen and resumes from the first future date", t => {
    const { info, clock, knowledge } = fixture(t);
    clock.now = repeatTime("2026-12-16T15:00") * 1000;
    const page = knowledge.create("editable", "Expired", { schedule_start: repeatTime("2026-12-01T14:00") });
    const source = pageHistory(page.id);
    const weekly = { ...weeklyRepeat, weekdays: [2] };
    const state = (): ReturnType<typeof readRepeat> => readRepeat(page.id, "schedule_start");
    saveRepeat(page.id, "schedule_start", { version: null, settings: {
        ...weekly, end: { kind: "date", day: dayToSeconds("2026-12-10") }
    } }, source);
    const seriesId = state().seriesId!;
    const timers = (): unknown[] => knowledge.statement("SELECT due_at FROM timers WHERE page_id=? AND attr_id='repeat_rule'").pluck().all(seriesId);
    assert.equal(state().rule?.skippedThrough, clock.now / 1000);
    assert.deepEqual(timers(), []);
    processRepeats(info.id);
    assert.deepEqual(knowledge.backlinks(seriesId).map(link => link.sourceId), [page.id]);

    session.close();
    openWorkspace(info.path, info.id, { clock: () => clock.now, timeZone: () => clock.zone });
    processRepeats(info.id);
    assert.equal(state().rule?.progress.count, 1);
    assert.deepEqual(timers(), []);
    saveRepeat(page.id, "schedule_start", { version: state().version, settings: weekly }, source);
    processRepeats(info.id);
    assert.equal(state().rule?.progress.count, 2);
    assert.deepEqual(timers(), [repeatTime("2026-12-22T14:00")]);
    assert.deepEqual(knowledge.backlinks(seriesId).map(link => knowledge.get(link.sourceId).attributes.schedule_start).sort(),
        [repeatTime("2026-12-01T14:00"), repeatTime("2026-12-22T14:00")]);
});

test("a failing series rolls back without blocking another due series or an ordinary reminder", async t => {
    const { info, clock, knowledge, database, check, delivered } = fixture(t);
    const at = repeatTime("2026-12-14T09:00");
    clock.now = (at - 900) * 1000;
    const rule: RepeatSettings = { ...dailyRepeat, end: { kind: "count", count: "3" } };
    const seeds = ["Broken", "Healthy"].map(title => knowledge.create("editable", title, { schedule_start: at }));
    for (const page of seeds) saveRepeat(page.id, "schedule_start", { version: null, settings: rule }, pageHistory(page.id));
    const [broken, healthy] = seeds.map(page => readRepeat(page.id, "schedule_start").seriesId!);
    const title = knowledge.get(broken).titleBlockId;
    database.prepare("UPDATE blocks SET content=? WHERE id=?").run(JSON.stringify({ schemaVersion: 99 }), title);
    const reminder = knowledge.create("editable", "Reminder", { schedule_start: at });
    knowledge.timers.set(reminder.id, "schedule_start", 0, true);
    const errors = t.mock.method(console, "error", () => {});
    clock.now = repeatTime("2026-12-25T12:00") * 1000;
    await check();
    processRepeats(info.id);
    assert.equal(errors.mock.callCount(), 1);
    assert.equal(readRepeat(broken, "schedule_start").rule!.progress.count, 1);
    assert.equal(readRepeat(healthy, "schedule_start").rule!.progress.count, 3);
    assert.equal(delivered[0].pageId, reminder.id);
    assert.equal(database.prepare("SELECT count(*) FROM timers WHERE page_id=? AND attr_id='repeat_rule'").pluck().get(healthy), 0);
});

test("date-only recurrence is due at midnight in the series timezone", async t => {
    const { info, clock, knowledge, check } = fixture(t);
    const day = dayToSeconds("2026-12-14");
    clock.now = repeatTime("2026-12-13T18:00") * 1000;
    const page = knowledge.create("editable", "Date only", { schedule_date: day });
    saveRepeat(page.id, "schedule_date", { version: null, settings: dailyRepeat }, pageHistory(page.id));
    clock.zone = "UTC";
    clock.now = (repeatTime("2026-12-14T00:00") - 1) * 1000;
    processRepeats(info.id);
    assert.equal(readRepeat(page.id, "schedule_date").rule!.progress.count, 1);
    clock.now += 1000;
    await check();
    processRepeats(info.id);
    const next = readRepeat(page.id, "schedule_date");
    assert.equal(next.next?.value, day + 86400);
    assert.equal(next.rule!.progress.count, 2);
});

test("editing cadence and the next calendar date moves or replaces just the upcoming page", t => {
    const { info, clock, knowledge, history } = fixture(t);
    clock.now = repeatTime("2026-12-16T15:00") * 1000;
    const page = knowledge.create("editable", "Weekly", { schedule_start: repeatTime("2026-12-14T14:00"), schedule_end: repeatTime("2026-12-14T15:00") });
    const source = pageHistory(page.id);
    const state = (): ReturnType<typeof readRepeat> => readRepeat(page.id, "schedule_start");
    saveRepeat(page.id, "schedule_start", { version: null, settings: weeklyRepeat }, source);
    const initial = state(), next = initial.pendingId!;
    const changed = { ...weeklyRepeat, weekdays: [3] };
    saveRepeat(page.id, "schedule_start", { version: initial.version, settings: changed }, source);
    assert.equal(state().pendingId, next);
    assert.equal(state().next?.value, repeatTime("2026-12-23T14:00"));
    assert.equal(history.apply(source, "undo").status, "saved");
    assert.equal(state().next?.value, repeatTime("2026-12-21T14:00"));
    assert.equal(history.apply(source, "redo").status, "saved");
    assert.equal(state().next?.value, repeatTime("2026-12-23T14:00"));
    const recycled = knowledge.trash([next], workspaceHistory);
    if (recycled.status === "confirmation") assert.equal(knowledge.trash([next], workspaceHistory, recycled.preview.token).status, "saved");
    assert.equal(state().next?.value, repeatTime("2026-12-30T14:00"));
    const newDate = repeatTime("2026-12-24T15:00");
    saveRepeat(page.id, "schedule_start", { version: state().version, settings: changed, next: newDate }, source);
    const replacement = state();
    assert.notEqual(replacement.pendingId, next);
    assert.equal(replacement.rule!.anchorDay, dayToSeconds("2026-12-24"));
    assert.equal(replacement.rule!.progress.count, 3);
    assert.equal(knowledge.get(replacement.pendingId!).attributes.schedule_end, repeatTime("2026-12-24T16:00"));
    clock.now = newDate * 1000;
    processRepeats(info.id);
    assert.equal(state().next?.value, repeatTime("2026-12-30T15:00"));
});