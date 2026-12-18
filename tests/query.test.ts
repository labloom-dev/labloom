import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import * as settings from "../main/settings/store";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { releaseHandoffs, stagePaths } from "../main/attachments/service";
import { create, rename } from "../main/knowledge/edits";
import { moveViewCards } from "../main/knowledge/board";
import { purge } from "../main/knowledge/purge";
import { calendarIndex, trashIndex, viewIndex } from "../main/knowledge/query";
import { builtinAttrs } from "../shared/attrs/builtins";
import { defaultMetadata } from "../shared/attrs/values";
import { dayToSeconds, secondsPerDay as day, startOfWeek, timeToSeconds } from "../shared/content/time";
import { payload, references, validateBlock } from "../shared/content/blocks";
import { workspaceHistory } from "../shared/history/ipc";
import { type AttributeDefinition, type AttributeMetadata, type AttributeType, type AttributeValue } from "../shared/types/attributes";
import { type ContentBlock } from "../shared/types/content";
import { type TimePrecision } from "../shared/content/time";
import { type GroupValue, type QueryDate, type QueryOperator, type QueryValue, type ViewCondition, type ViewField, type ViewQuery } from "../shared/workspace/query";
import { dateBounds } from "../shared/workspace/queryTime";
import { viewCreation } from "../shared/workspace/queryCreate";
import { columnField, defaultTable, invalidViewFilters, repairTableFields, type TableParams, type TrashLookup, type ViewLookup } from "../shared/workspace/table";
import { defaultBlockView, readBlockView, switchBlockView, type BlockView } from "../shared/workspace/viewBlock";
import { calendarDefinitions, defaultCalendar, type CalendarLookup, type CalendarSettings } from "../shared/workspace/calendar";
import { calendarCreation, calendarCreationPoint, calendarEdit } from "../shared/workspace/calendarTime";
import { calendarWeek } from "../renderer/components/Knowledge/calendarWeek";
import { historyServices, knowledgeServices, openTest, watchKnowledge } from "./support/session";
import { hasFailure } from "./failures";

const absolute = (precision: TimePrecision, seconds: number): QueryDate => ({ kind: "absolute", precision, seconds });
const seconds = (text: string): number => Date.parse(text) / 1000;
const condition = (field: ViewField, operator: QueryOperator, ...values: QueryValue[]): ViewCondition => ({ field, operator, values });
function lookup(conditions: ViewCondition[], options: Partial<ViewQuery> = {}, keyword?: string): ReturnType<typeof viewIndex> {
    return viewIndex({ type: "library", language: "en", keyword, query: { conditions, sort: [], ...options } });
}
function fixture(t: TestContext, zone: () => string = () => "UTC", clock?: () => number): {
    service: ReturnType<typeof knowledgeServices>;
    define: (type: AttributeType, metadata?: AttributeMetadata) => string;
    definitions: () => Map<string, AttributeDefinition>;
    options: { id: string; name: string }[];
} {
    openTest(t, { timeZone: zone, clock });
    const service = knowledgeServices();
    const options = [{ id: "b", name: "Beta" }, { id: "a", name: "Alpha" }, { id: "c", name: "Empty" }];
    function define(type: AttributeType, metadata = defaultMetadata(type)): string {
        const id = "custom:" + randomUUID();
        assert.equal(service.attributes.applyDefinition(id, { id, name: type, type, metadata }), null);
        return id;
    }
    const definitions = (): Map<string, AttributeDefinition> => new Map(service.attributes.definitions().map(def => [def.id, def]));
    return { service, define, definitions, options };
}

function makeView(view: BlockView): ContentBlock {
    return { id: randomUUID(), type: "view", children: [], payload: { ...payload("view"), view } };
}

test("a shared view block uses each display page and ignores filter operands for links and retention", t => {
    const { service, define } = fixture(t);
    const link = define("page-link"), field = columnField(link);
    const a = service.create("editable", "A"), b = service.create("editable", "B"), target = service.create("editable", "Target");
    const q = service.create("editable", "Q", { [link]: a.id });
    const r = service.create("editable", "R", { [link]: b.id });
    const view = defaultBlockView();
    view.query.conditions = [condition(field, "in", { kind: "current-page" }, target.id)];
    const block = makeView(view);
    service.commitEdit({ pageId: a.id, batch: 0, blocks: [block], pageChildren: [block.id] }, false);
    service.commitEdit({ pageId: b.id, batch: 0, blocks: [], pageChildren: [block.id], sync: [block.id] }, false);
    const bytes = (): unknown => service.sql.prepare("SELECT content FROM blocks WHERE id=?").pluck().get(block.id);
    const original = bytes();
    assert.deepEqual(service.viewBlock(a.id, block.id), service.viewBlock(b.id, block.id));
    assert.equal(service.viewBlock(q.id, block.id), null);
    const query = (pageId: string): ReturnType<typeof viewIndex> => viewIndex({ type: "user", pageId, language: "en", query: view.query, session: block.id });
    assert.deepEqual(query(a.id).ids, [q.id]);
    assert.deepEqual(query(b.id).ids, [r.id]);
    assert.deepEqual(references(block), []);
    assert.deepEqual(service.outgoing({ kind: "block", id: block.id }), []);
    assert.deepEqual(service.backlinks(target.id), []);
    const edit = { pageId: target.id, batch: 0, blocks: [], attributes: { independent: false } };
    const preview = service.commitEdit(edit, false);
    assert.equal(preview.status, "confirmation");
    service.commitEdit(edit, false, preview.preview.token);
    assert.ok(service.flags(target.id).deleted);
    assert.equal(query(a.id).missingPages, undefined);
    const removal = purge([target.id]);
    if (removal.status === "confirmation") purge([target.id], removal.token);
    assert.deepEqual(query(a.id).missingPages, [target.id]);
    assert.deepEqual(query(a.id).ids, [q.id]);
    assert.equal(bytes(), original);
    const recycled = service.trash([a.id], workspaceHistory);
    if (recycled.status === "confirmation") service.trash([a.id], workspaceHistory, recycled.preview.token);
    assert.equal(service.viewBlock(a.id, block.id), null);
    assert.ok(service.viewBlock(b.id, block.id));
    service.restore([a.id], workspaceHistory);
    assert.ok(service.viewBlock(a.id, block.id));
});

test("view blocks validate structure, recover corrupt settings and retain widths during layout changes", t => {
    const { service, define, definitions } = fixture(t);
    const page = service.create("editable", "Owner"), view = defaultBlockView(), attr = define("select");
    view.columns = [{ id: "title", width: 144 }, { id: attr, width: 220 }];
    const block = makeView(view);
    validateBlock(block);
    assert.throws(() => validateBlock({ ...block, children: [randomUUID()] }), /block-no-children/);
    assert.throws(() => validateBlock({ ...block, type: "paragraph", payload: { ...payload("paragraph"), view } }), /block-invalid-view/);
    for (const broken of [{ ...view, type: "calendar" }, { ...view, height: 10 },
        { ...view, columns: [{ id: "title", width: 20 }] }, { ...view, query: { conditions: [{ operator: "unknown" }], sort: [] } }]) {
        assert.throws(() => validateBlock({ ...block, payload: { ...block.payload, view: broken } }), /block-invalid-view/);
        assert.deepEqual(readBlockView(broken), defaultBlockView(broken.type === "calendar" ? "calendar" : "table"));
    }
    const board = switchBlockView(view, "board", definitions().values()), table = switchBlockView(board, "table", definitions().values());
    assert.equal(board.query.group?.field.kind === "attribute" && board.query.group.field.id, "task_status");
    assert.deepEqual(table.columns, view.columns);
    assert.deepEqual(table.query, board.query);
    service.commitEdit({ pageId: page.id, batch: 0, blocks: [block], pageChildren: [block.id] }, false);
    const corrupt = JSON.stringify({ ...block.payload, view: { type: "board", columns: { bad: true } } });
    service.sql.prepare("UPDATE blocks SET content=? WHERE id=?").run(corrupt, block.id);
    assert.deepEqual(service.get(page.id).blocks[block.id].payload.view, defaultBlockView("board"));
    service.commitEdit({ pageId: page.id, batch: 0, blocks: [], attributes: { pinned: true } }, false);
    assert.equal(service.sql.prepare("SELECT content FROM blocks WHERE id=?").pluck().get(block.id), corrupt);
});

test("board moves replace source membership, clear empty columns and retain wall time", t => {
    const zone = "Asia/Singapore", { service, define, options } = fixture(t, () => zone);
    const a = service.create("editable", "A"), b = service.create("editable", "B");
    const owner = service.create("editable", "Owner"), card = service.create("editable", "Card");
    const source = { kind: "page", id: owner.id } as const;
    const status = define("status", { options: options.map(option => ({ ...option, group: "incomplete" })) });
    service.attributes.applyDefinition("tags", { id: "tags", ...builtinAttrs.tags, metadata: { options } });
    const board = defaultBlockView("board");
    const block = makeView(board);
    function group(id: string): void {
        board.query.group = { field: columnField(id), collapsed: [] };
        service.commitEdit({ pageId: owner.id, batch: 0, blocks: [block], pageChildren: [block.id] }, false);
    }
    const toDay = dayToSeconds("2026-11-28"), fromDay = dayToSeconds("2026-11-27");
    const first = (precision: "minute" | "hour"): number => timeToSeconds(precision, precision === "hour" ? "2026-11-27 17:00" : "2026-11-27 17:42", zone);
    const next = (precision: "minute" | "hour"): number => timeToSeconds(precision, precision === "hour" ? "2026-11-28 17:00" : "2026-11-28 17:42", zone);
    const cases: { id: string; before: AttributeValue; from: GroupValue; to: GroupValue; after: AttributeValue; cleared: AttributeValue | undefined }[] = [
        { id: define("select", { options }), before: "a", from: "a", to: "b", after: "b", cleared: null },
        { id: status, before: "a", from: "a", to: "b", after: "b", cleared: null },
        { id: define("multiselect", { options }), before: ["a", "c"], from: "a", to: "b", after: ["c", "b"], cleared: ["c"] },
        { id: "tags", before: ["a", "b"], from: "a", to: "b", after: ["b"], cleared: [] },
        { id: define("page-link"), before: a.id, from: a.id, to: b.id, after: b.id, cleared: null },
        { id: define("page-links"), before: [a.id, b.id], from: a.id, to: b.id, after: [b.id], cleared: [] },
        { id: define("boolean"), before: false, from: false, to: true, after: true, cleared: undefined },
        { id: define("day"), before: fromDay, from: fromDay, to: toDay, after: toDay, cleared: null },
        { id: define("minute"), before: first("minute"), from: fromDay, to: toDay, after: next("minute"), cleared: null },
        { id: define("hour"), before: first("hour"), from: fromDay, to: toDay, after: next("hour"), cleared: null },
        { id: define("month"), before: dayToSeconds("2026-10-01"), from: dayToSeconds("2026-10-01"),
            to: dayToSeconds("2026-11-01"), after: dayToSeconds("2026-11-01"), cleared: null },
        { id: define("year"), before: dayToSeconds("2025-01-01"), from: dayToSeconds("2025-01-01"),
            to: dayToSeconds("2026-01-01"), after: dayToSeconds("2026-01-01"), cleared: null }
    ];
    for (const { id, before, from, to, after, cleared } of cases) {
        group(id);
        service.attributes.write(card.id, { [id]: before });
        assert.equal(moveViewCards({ pageId: owner.id, blockId: block.id, cards: [{ id: card.id, from }], to }).status, "saved");
        assert.deepEqual(service.get(card.id).attributes[id], after, id);
        assert.equal(moveViewCards({ pageId: owner.id, blockId: block.id, cards: [{ id: card.id, from: to }], to: null }).status, "saved");
        assert.deepEqual(service.get(card.id).attributes[id], cleared, id);
    }
    group(status);
    service.attributes.write(a.id, { [status]: "a" });
    service.attributes.write(b.id, { [status]: "a" });
    const changes: string[][] = [], off = watchKnowledge(change => changes.push(change.pages));
    moveViewCards({ pageId: owner.id, blockId: block.id, cards: [{ id: a.id, from: "a" }, { id: b.id, from: "a" }], to: "b" });
    off();
    assert.equal(changes.length, 1);
    assert.deepEqual(new Set(changes[0]), new Set([a.id, b.id]));
    historyServices().apply(source, "undo");
    assert.equal(service.get(a.id).attributes[status], "a");
    assert.equal(service.get(b.id).attributes[status], "a");
    group("kind");
    assert.throws(() => moveViewCards({ pageId: owner.id, blockId: block.id, cards: [{ id: a.id, from: "editable" }], to: "paper" }), /board-invalid-move/);
});

test("view edits enter affected and owner history once, including a self edit", t => {
    const { service, define } = fixture(t), field = define("string");
    const a = service.create("editable", "A"), q = service.create("editable", "Q"), self = service.create("editable", "Self");
    const source = { kind: "page", id: a.id } as const, target = { kind: "page", id: q.id } as const;
    const history = historyServices();
    service.commitEdit({ pageId: q.id, batch: 0, blocks: [], attributes: { [field]: "first" } }, source);
    assert.ok(history.state(source).canUndo && history.state(target).canUndo);
    assert.equal(history.state(workspaceHistory).canUndo, false);
    history.apply(target, "undo");
    assert.equal(service.get(q.id).attributes[field], undefined);
    history.apply(target, "redo");
    history.apply(source, "undo");
    assert.equal(service.get(q.id).attributes[field], undefined);
    const own = { kind: "page", id: self.id } as const;
    service.commitEdit({ pageId: self.id, batch: 0, blocks: [], attributes: { [field]: "self" } }, own);
    history.apply(own, "undo");
    assert.deepEqual(history.state(own), { canUndo: false, canRedo: true });
});

const monday = dayToSeconds("2026-11-23");
function calendarLookup(settings: CalendarSettings = defaultCalendar, patch: Partial<CalendarLookup> = {}): CalendarLookup {
    return { conditions: settings.conditions, date: settings.date, start: settings.start, end: settings.end, status: settings.status,
        from: monday, to: monday + 7 * day, language: "en", ...patch };
}

test("calendar sessions combine search, workspace conditions, current-page operands and committed changes", t => {
    const { service, define } = fixture(t), link = define("page-link");
    const a = service.create("editable", "A"), b = service.create("editable", "B");
    const q = service.create("editable", "Meeting Q", { schedule_date: monday, [link]: a.id });
    const r = service.create("paper", "Meeting R", { schedule_date: monday, [link]: b.id });
    service.create("editable", "Other", { schedule_date: monday, [link]: a.id });
    service.create("editable", "Meeting later", { schedule_date: monday + 14 * day, [link]: a.id });
    const settings = { ...defaultCalendar, conditions: [condition(columnField(link), "in", { kind: "current-page" }), condition(columnField("pinned"), "equals", false)] };
    const view = defaultBlockView("calendar");
    view.query.conditions = settings.conditions;
    const block = makeView(view);
    service.commitEdit({ pageId: a.id, batch: 0, blocks: [block], pageChildren: [block.id] }, false);
    service.commitEdit({ pageId: b.id, batch: 0, blocks: [], pageChildren: [block.id], sync: [block.id] }, false);
    assert.deepEqual(service.viewBlock(a.id, block.id), service.viewBlock(b.id, block.id));
    const left = calendarLookup(settings, { session: randomUUID(), pageId: a.id, keyword: "meeting" });
    const right = { ...left, session: randomUUID(), pageId: b.id };
    const ids = (input: CalendarLookup): string[] => calendarIndex(input).rows.map(row => row.id);
    assert.deepEqual(ids(left), [q.id]);
    assert.deepEqual(ids(right), [r.id]);
    assert.deepEqual(ids({ ...left, session: undefined, pageId: undefined }), []);
    service.commitEdit({ pageId: q.id, batch: 0, blocks: [], attributes: { pinned: true } }, false);
    assert.deepEqual(ids(left), []);
    service.commitEdit({ pageId: q.id, batch: 0, blocks: [], attributes: { pinned: false } }, false);
    assert.deepEqual(ids(left), [q.id]);
    const move = service.trash([r.id], workspaceHistory);
    if (move.status === "confirmation") service.trash([r.id], workspaceHistory, move.preview.token);
    assert.deepEqual(ids(right), []);
});

test("Sunday start changes cross-month and cross-year weeks, cached queries and board creation", t => {
    for (const [sunday, previous] of [["2027-01-03", "2026-12-28"], ["2026-11-01", "2026-10-26"]]) {
        assert.equal(startOfWeek(dayToSeconds(sunday), 1), dayToSeconds(previous));
        assert.equal(startOfWeek(dayToSeconds(sunday), 0), dayToSeconds(sunday));
    }
    const now = dayToSeconds("2027-01-03"), sunday = now, previous = now - day;
    const { service, definitions } = fixture(t, () => "UTC", () => now * 1000);
    settings.initialize(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "week-")));
    t.after(() => {
        settings.update({ time: { weekStartsOn: 1 } });
    });
    const a = service.create("editable", "Saturday", { schedule_date: previous });
    const b = service.create("editable", "Sunday", { schedule_date: sunday });
    const field = columnField("schedule_date");
    const conditions = [condition(field, "equals", { kind: "relative", period: "this-week" })];
    const query: ViewQuery = { conditions, sort: [], group: { field, granularity: "week", collapsed: [] } };
    const input: ViewLookup = { type: "user", pageId: a.id, language: "en", board: true, session: randomUUID(), query };
    const calendar = calendarLookup({ ...defaultCalendar, conditions }, { session: randomUUID(), from: previous, to: now + 2 * day });
    const before = viewIndex(input);
    assert.deepEqual(new Set(before.ids), new Set([a.id, b.id]));
    assert.equal(before.groups?.find(group => group.count)?.value, now - 6 * day);
    assert.equal(calendarIndex(calendar).rows.length, 2);
    assert.equal(viewCreation(query, definitions(), "UTC", now, 1).initial.schedule_date, undefined);
    assert.ok(settings.update({ time: { weekStartsOn: 0 } }).success);
    const after = viewIndex(input);
    assert.deepEqual(after.ids, [b.id]);
    assert.deepEqual(calendarIndex(calendar).rows.map(row => row.id), [b.id]);
    const group = after.groups?.find(group => group.count)?.value;
    assert.equal(group, sunday);
    const creation = viewCreation({ ...query, conditions: [] }, definitions(), "UTC", now, 0, group);
    const added = service.create(creation.kind, "New card", creation.initial);
    assert.equal(service.get(added.id).attributes.schedule_date, sunday);
    assert.ok(viewIndex(input).ids.includes(added.id));
});

test("timed calendars use local half-open weeks, index overlaps and split events at midnight", t => {
    let zone = "Asia/Singapore";
    const { service } = fixture(t, () => zone);
    const before = monday - day;
    assert.equal(startOfWeek(before, 1), monday - 7 * day);
    assert.equal(startOfWeek(monday + 5 * day, 1), monday);
    const at = (text: string): number => timeToSeconds("minute", text, zone);
    const a = service.create("editable", "A", { schedule_start: at("2026-11-22 23:45"), schedule_end: at("2026-11-23 00:30") });
    const b = service.create("editable", "B", { schedule_start: at("2026-11-15 08:00"), schedule_end: at("2026-12-01 07:00") });
    const c = service.create("editable", "C", { schedule_start: at("2026-11-22 23:45") });
    const d = service.create("editable", "D", { schedule_start: at("2026-11-22 23:00"), schedule_end: at("2026-11-23 00:00") });
    const e = service.create("editable", "E", { schedule_start: at("2026-11-23 00:15"), schedule_end: at("2026-11-23 01:15") });
    const zero = at("2026-11-22 23:50");
    const f = service.create("editable", "F", { schedule_start: zero, schedule_end: zero });
    const lookup = calendarLookup({ ...defaultCalendar, date: defaultCalendar.start!, end: { kind: "attribute", type: "minute", id: "schedule_end" } }, { session: randomUUID() });
    const previous = calendarIndex({ ...lookup, to: monday, from: monday - 7 * day }).rows;
    assert.deepEqual(new Set(previous.map(row => row.id)), new Set([a.id, b.id, c.id, d.id, f.id]));
    const mondayRows = calendarIndex(lookup).rows;
    assert.deepEqual(new Set(mondayRows.map(row => row.id)), new Set([a.id, b.id, c.id, e.id]));
    const compare = new Intl.Collator("en").compare;
    const [sun, mon] = calendarWeek([...new Map([...previous, ...mondayRows].map(row => [row.id, row])).values()], [before, monday], "minute", zone, compare);
    assert.deepEqual(sun.filter(row => row.page.id === a.id).map(({ from, to, last }) => [from, to, last]), [[1425, 1440, false]]);
    assert.deepEqual(mon.filter(row => row.page.id === a.id).map(({ from, to, last }) => [from, to, last]), [[0, 30, true]]);
    assert.deepEqual(sun.filter(row => row.page.id === f.id).map(({ from, to, last }) => [from, to, last]), [[1430, 1430, true]]);
    const overlapping = mon.filter(row => row.from <= 15 && row.to > 15);
    assert.equal(new Set(overlapping.map(row => row.lane)).size, overlapping.length);
    zone = "UTC";
    assert.deepEqual(calendarIndex(lookup).rows.map(item => item.id), [b.id]);
});

test("calendar relative dates refresh across local midnight with the same session", t => {
    let now = seconds("2026-11-23T04:59:00Z");
    const { service } = fixture(t, () => "America/New_York", () => now * 1000);
    const a = service.create("editable", "A", { schedule_date: monday - day });
    const b = service.create("editable", "B", { schedule_date: monday });
    const input = calendarLookup({ ...defaultCalendar, conditions: [condition(columnField("schedule_date"), "equals", { kind: "relative", period: "today" })] },
        { session: randomUUID(), from: monday - day });
    assert.deepEqual(calendarIndex(input).rows.map(row => row.id), [a.id]);
    now += 120;
    assert.deepEqual(calendarIndex(input).rows.map(row => row.id), [b.id]);
});

test("dragging calendar entries commits a single edit in both histories and observes precision and readonly fields", t => {
    const zone = "Asia/Kolkata", { service, definitions, define } = fixture(t, () => zone);
    const at = (text: string): number => timeToSeconds("minute", text, zone);
    const start = at("2026-11-23 23:40") + 15, end = at("2026-11-24 00:20") + 15;
    const owner = service.create("editable", "Owner"), page = service.create("editable", "Event", { schedule_date: monday, schedule_start: start, schedule_end: end });
    const source = { kind: "page", id: owner.id } as const, target = { kind: "page", id: page.id } as const;
    const fields = calendarDefinitions(defaultCalendar, definitions());
    const minuteSettings: CalendarSettings = { ...defaultCalendar, date: defaultCalendar.start!, end: { kind: "attribute", type: "minute", id: "schedule_end" } };
    const timed = calendarDefinitions(minuteSettings, definitions()), read = (): Record<string, AttributeValue> => service.get(page.id).attributes;
    assert.deepEqual(calendarEdit(timed, read(), { day: monday, minute: 1425 }, zone, "resize"), { schedule_end: at("2026-11-24 00:00") });
    function edit(next: Record<string, AttributeValue> | undefined): void {
        assert.ok(next);
        assert.equal(service.commitEdit({ pageId: page.id, batch: 0, blocks: [], attributes: next }, source).status, "saved");
    }
    edit(calendarEdit(fields, read(), { day: monday + day, minute: 0 }, zone, "move"));
    assert.equal(read().schedule_start, at("2026-11-24 23:40") + 15);
    assert.equal(read().schedule_end, at("2026-11-25 00:20") + 15);
    assert.ok(historyServices().state(source).canUndo && historyServices().state(target).canUndo);
    historyServices().apply(source, "undo");
    assert.equal(read().schedule_date, monday);
    assert.equal(read().schedule_start, start);
    assert.equal(read().schedule_end, end);
    assert.equal(historyServices().state(source).canUndo, false);
    const beforeFailure = calendarIndex(calendarLookup(defaultCalendar)).rows;
    assert.throws(() => edit({ schedule_date: monday + day, schedule_start: at("2026-11-24 23:40") }), hasFailure("schedule-end-before-start"));
    assert.deepEqual(calendarIndex(calendarLookup(defaultCalendar)).rows, beforeFailure);
    assert.equal(historyServices().state(source).canUndo, false);
    const invalidMove = calendarEdit({ ...fields, start: { ...fields.start!, readonly: true } }, read(), { day: monday + day, minute: 0 }, zone, "move");
    assert.equal(invalidMove, undefined);
    const targetPoint = { day: monday + day, minute: 71 };
    assert.deepEqual(calendarEdit({ ...timed, end: undefined }, read(), targetPoint, zone, "move"), calendarEdit(timed, read(), targetPoint, zone, "move"));
    edit(calendarEdit(timed, read(), targetPoint, zone, "move"));
    const moved = at("2026-11-24 01:15");
    assert.equal(read().schedule_start, moved);
    assert.equal(read().schedule_end, moved + end - start);
    const resized = calendarEdit(timed, read(), { day: monday + day, minute: 60 }, zone, "resize");
    assert.deepEqual(resized, { schedule_end: moved + 900 });
    edit(resized);
    assert.equal(read().schedule_start, moved);
    historyServices().apply(source, "undo");
    assert.equal(read().schedule_end, moved + end - start);
    const locked = { ...timed, end: { ...timed.end!, readonly: true } };
    assert.equal(calendarEdit(locked, read(), { day: monday + day, minute: 124 }, zone, "move"), undefined);
    assert.equal(calendarEdit(locked, read(), { day: monday + day, minute: 124 }, zone, "resize"), undefined);
    assert.equal(calendarEdit({ ...timed, date: { ...timed.date!, readonly: true } }, read(), { day: monday + day, minute: 125 }, zone, "move"), undefined);
    const hour = define("hour"), hourEnd = define("hour");
    const hourFields = calendarDefinitions({ ...defaultCalendar, date: { kind: "attribute", type: "hour", id: hour }, end: { kind: "attribute", type: "hour", id: hourEnd } }, definitions());
    assert.deepEqual(calendarEdit(hourFields, { [hour]: at("2026-11-23 08:00"), [hourEnd]: at("2026-11-23 10:00") },
        { day: monday + day, minute: 515 }, zone, "move"), { [hour]: at("2026-11-24 09:00"), [hourEnd]: at("2026-11-24 11:00") });
    const dstZone = "America/New_York", dstDay = dayToSeconds("2026-03-07"), dstNext = { day: dstDay + day, minute: 0 };
    const first = timeToSeconds("minute", "2026-03-07 01:30", dstZone) + 15;
    const shifted = timeToSeconds("minute", "2026-03-08 01:30", dstZone) + 15;
    assert.deepEqual(calendarEdit(fields, { schedule_date: dstDay, schedule_start: first, schedule_end: first + 7200 }, dstNext, dstZone, "move"),
        { schedule_date: dstNext.day, schedule_start: shifted, schedule_end: shifted + 7200 });
    assert.throws(() => calendarEdit(fields, { schedule_date: dstDay, schedule_start: first + 3600 }, dstNext, dstZone, "move"), hasFailure("time-dst-gap"));
});

test("calendar creation writes location and inferred conditions across layouts", t => {
    const { service, definitions } = fixture(t), zone = "Asia/Singapore";
    const host = service.create("editable", "Host");
    const clock = { day: monday + 2 * day, minute: 550 }, now = monday + 2 * day;
    const conditions = [condition(columnField("kind"), "in", "paper"), condition(columnField("task_status"), "in", "todo"),
        condition(columnField("links"), "any", { kind: "current-page" })];
    const month = { ...defaultCalendar, conditions }, week: CalendarSettings = { ...month, layout: "week" };
    const timed: CalendarSettings = { ...week, date: defaultCalendar.start!, end: { kind: "attribute", id: "schedule_end", type: "minute" } };
    const first = monday, to = first + 7 * day;
    const monthPoint = calendarCreationPoint("day", first, to, clock, { day: first + day, minute: 0 });
    const weekPoint = calendarCreationPoint("day", first, to, clock);
    const timedPoint = calendarCreationPoint("minute", first, to, clock);
    const create = (settings: CalendarSettings, point: typeof clock): ReturnType<typeof service.create> => {
        const values = calendarCreation(settings, definitions(), point, zone, now, 1, host.id)!;
        return service.create(values.kind, "", values.initial);
    };
    const a = create(month, monthPoint), b = create(week, weekPoint), c = create(timed, timedPoint);
    assert.equal(a.attributes.schedule_date, monday + day);
    assert.equal(b.attributes.schedule_date, clock.day);
    assert.equal(c.attributes.schedule_start, timeToSeconds("minute", "2026-11-25 10:00", zone));
    assert.equal(c.attributes.schedule_end, Number(c.attributes.schedule_start) + 1800);
    for (const page of [a, b, c]) {
        assert.equal(page.kind, "paper");
        assert.equal(page.attributes.task_status, "todo");
        assert.deepEqual(page.attributes.links, [host.id]);
    }
    assert.deepEqual(calendarCreationPoint("hour", first + 7 * day, to + 7 * day, clock), { day: first + 7 * day, minute: 480 });
    assert.equal(calendarCreation({ ...month, date: { kind: "attribute", type: "minute", id: "created_at" } }, definitions(), clock, zone, now, 1), undefined);
});

test("repairing calendar settings only affects the display and switching preserves the saved day layout and columns", t => {
    const { service, definitions, define } = fixture(t), date = define("day"), wrongEnd = define("hour");
    const host = service.create("editable", "Host"), event = service.create("editable", "Event", { schedule_date: monday, [date]: monday, schedule_start: monday });
    const board = defaultBlockView("board");
    board.query.conditions = [condition(columnField("title"), "contains", "event")];
    board.columns = [{ id: "title", width: 161 }, { id: date, width: 185 }];
    const view = switchBlockView(board, "calendar", definitions().values());
    assert.deepEqual(view.query.conditions, board.query.conditions);
    assert.deepEqual(switchBlockView(view, "board", definitions().values()), board);
    assert.deepEqual(switchBlockView(view, "table", definitions().values()).columns, board.columns);
    view.calendar = { ...view.calendar!, layout: "week", date: { kind: "attribute", type: "day", id: date },
        end: { kind: "attribute", type: "hour", id: wrongEnd } };
    const block = makeView(view);
    service.commitEdit({ pageId: host.id, batch: 0, blocks: [block], pageChildren: [block.id] }, false);
    const bytes = (): unknown => service.sql.prepare("SELECT content FROM blocks WHERE id=?").pluck().get(block.id);
    const original = bytes();
    const settings = { ...view.calendar, conditions: view.query.conditions };
    const timed = { ...settings, date: defaultCalendar.start! };
    assert.equal(calendarDefinitions(timed, definitions()).end, undefined);
    assert.equal(timed.layout, "week");
    assert.equal({ ...timed, date: settings.date }.layout, "week");
    const retype = { ...definitions().get(date)!, type: "string" as const };
    const preview = service.setDefinition(date, retype)!;
    service.setDefinition(date, retype, preview.token);
    assert.equal(service.get(event.id).attributes[date], "");
    assert.equal(calendarIndex(calendarLookup(settings)).rows[0]?.id, event.id);
    assert.equal(calendarDefinitions(settings, definitions()).date?.id, "schedule_date");
    const remove = service.setDefinition(date, null);
    if (remove) service.setDefinition(date, null, remove.token);
    assert.equal(calendarIndex(calendarLookup(settings)).rows[0]?.id, event.id);
    assert.equal(bytes(), original);
});

test("query operators use stored values, type-specific empties and incomplete operands", async t => {
    const { service, define, options } = fixture(t);
    const text = define("string"), url = define("url"), number = define("number"), logical = define("boolean"), json = define("json");
    const select = define("select", { options }), multi = define("multiselect", { options });
    const status = define("status", { options: options.map(option => ({ ...option, group: option.id === "b" ? "complete" : "incomplete" })) });
    const link = define("page-link"), links = define("page-links"), file = define("file"), files = define("files");
    service.attributes.applyDefinition("tags", { id: "tags", ...builtinAttrs.tags, metadata: { options } });
    const path = join(process.env.LABLOOM_TEST_ROOT!, "query-test.txt");
    writeFileSync(path, "A");
    const staged = await stagePaths([path], false, true);
    const fileId = staged.files[0].id;
    const a = service.create("editable", "Älpha Survey", { [text]: "ÄLPHA % literal", [url]: "https://alpha.example/A",
        [number]: 3, [logical]: true, [json]: { sample: 1 }, [select]: "a", [multi]: ["a", "b"], [status]: "a", [file]: fileId,
        [files]: [fileId], tags: ["a", "b"] });
    const b = service.create("paper", "Beta", { [text]: "BETA", [url]: "https://beta.example/", [number]: 9, [logical]: false,
        [select]: "b", [multi]: ["b"], [status]: "b", [link]: a.id, [links]: [a.id], tags: ["b"] });
    const c = service.create("editable", "", { [text]: "", [url]: "", [number]: null, [select]: null, [multi]: [], [status]: null,
        [link]: null, [links]: [], [file]: null, [files]: [], tags: [] });
    const d = service.create("feed", "Delta");
    service.attributes.write(a.id, { [link]: b.id, [links]: [a.id, b.id] });
    releaseHandoffs([fileId]);
    const pages = [a, b, c, d];
    function check(field: ViewField, operator: QueryOperator, values: QueryValue[], expected: number[]): void {
        const result = lookup([condition(field, operator, ...values)]);
        assert.deepEqual(new Set(result.ids), new Set(expected.map(i => pages[i].id)), JSON.stringify({ field, operator, values }));
    }
    for (const [id, term, exact] of [["title", " älpha ", a.title], [text, "älpha", "ÄLPHA % literal"], [url, "ExAmPlE/A", "https://alpha.example/A"]]) {
        const field = columnField(id), empty = id === "title" ? [2] : [2, 3];
        check(field, "contains", [term], [0]);
        check(field, "contains", [term, "beTa"], [0, 1]);
        check(field, "not-contains", [term], [1, 2, 3]);
        check(field, "equals", [exact], [0]);
        check(field, "not-equals", [exact], [1, 2, 3]);
        check(field, "empty", [], empty);
        check(field, "not-empty", [], [0, 1, 2, 3].filter(i => !empty.includes(i)));
        check(field, "contains", [null], [0, 1, 2, 3]);
    }
    check(columnField(text), "contains", ["%"], [0]);
    for (const [operator, values, expected] of [
        ["equals", [3, 9], [0, 1]], ["not-equals", [3], [1, 2, 3]], ["greater", [3], [1]],
        ["greater-or-equal", [3], [0, 1]], ["less", [9], [0]], ["less-or-equal", [9], [0, 1]],
        ["empty", [], [2, 3]], ["not-empty", [], [0, 1]], ["greater", [], [0, 1, 2, 3]]
    ] as const) check(columnField(number), operator, [...values], [...expected]);
    check(columnField(logical), "equals", [true], [0]);
    check(columnField(logical), "equals", [false], [1]);
    check(columnField(logical), "equals", [], [0, 1, 2, 3]);
    for (const [id, x, y] of [[select, "a", "b"], [status, "a", "b"], [link, b.id, a.id]]) {
        check(columnField(id), "in", [x], [0]);
        check(columnField(id), "in", [x, y], [0, 1]);
        check(columnField(id), "not-in", [x, y], [2, 3]);
        check(columnField(id), "empty", [], [2, 3]);
        check(columnField(id), "not-empty", [], [0, 1]);
        check(columnField(id), "in", [], [0, 1, 2, 3]);
    }
    check(columnField(status), "incomplete", [], [0]);
    check(columnField(status), "complete", [], [1]);
    for (const [id, x, y] of [[multi, "a", "b"], ["tags", "a", "b"], [links, b.id, a.id]]) {
        check(columnField(id), "any", [x, y], [0, 1]);
        check(columnField(id), "all", [x, y], [0]);
        check(columnField(id), "none", [x], [1, 2, 3]);
        check(columnField(id), "empty", [], [2, 3]);
        check(columnField(id), "not-empty", [], [0, 1]);
        check(columnField(id), "all", [], [0, 1, 2, 3]);
    }
    check(columnField("kind"), "in", ["editable", "paper"], [0, 1, 2]);
    check(columnField("kind"), "not-in", ["editable", "paper"], [3]);
    check(columnField("kind"), "not-in", [], [0, 1, 2, 3]);
    for (const id of [file, files, "feed_refresh"]) {
        const filled = id === "feed_refresh" ? 3 : 0;
        check(columnField(id), "not-empty", [], [filled]);
        check(columnField(id), "empty", [], [0, 1, 2, 3].filter(i => i !== filled));
    }
    check(columnField(link), "in", [{ kind: "current-page" }], []);
    check(columnField(links), "none", [{ kind: "current-page" }], []);
    check(columnField(json), "not-empty", [], [0, 1, 2, 3]);
    check(columnField("recycled_at"), "not-empty", [], [0, 1, 2, 3]);
    assert.deepEqual(lookup([condition(columnField(multi), "all", "a", "b"), condition(columnField(text), "contains", "ÄL")], {}, "SURVEY").ids, [a.id]);
    const long = Array.from({ length: 75 }, () => condition(columnField(text), "contains", "älpha"));
    assert.deepEqual(lookup(long).ids, [a.id]);
});

test("date operators compare each precision, including both endpoints and unfinished ranges", t => {
    const { service, define } = fixture(t);
    const a = service.create("editable", "A"), b = service.create("editable", "B"), c = service.create("editable", "C"), d = service.create("editable", "D");
    for (const precision of ["minute", "hour", "day", "month", "year"] as const) {
        const id = define(precision), field = columnField(id);
        const first = dayToSeconds("2024-01-01"), second = dayToSeconds("2026-01-01");
        const offset = precision === "hour" ? 1450 : precision === "minute" ? 59 : 0;
        service.attributes.write(a.id, { [id]: first + offset });
        service.attributes.write(b.id, { [id]: second + offset });
        service.attributes.write(c.id, { [id]: null });
        const x = absolute(precision, first), y = absolute(precision, second);
        for (const [operator, values, expected] of [
            ["equals", [x], [a.id]], ["equals", [x, y], [a.id, b.id]], ["before", [y], [a.id]], ["after", [x], [b.id]],
            ["on-or-after", [x], [a.id, b.id]], ["on-or-before", [y], [a.id, b.id]], ["between", [x, y], [a.id, b.id]],
            ["empty", [], [c.id, d.id]], ["not-empty", [], [a.id, b.id]], ["between", [null, y], [a.id, b.id, c.id, d.id]]
        ] as const) assert.deepEqual(new Set(lookup([condition(field, operator, ...values)]).ids), new Set(expected), precision + " " + operator);
    }
});

test("relative dates use fresh time, Monday and calendar boundaries in the application timezone", t => {
    let zone = "America/New_York", now = seconds("2026-12-31T23:30:00Z");
    t.mock.method(Date, "now", () => now * 1000);
    const { service, define } = fixture(t, () => zone), id = define("minute"), civil = define("day");
    const cases = [
        "2026-12-27T18:00:00Z", "2026-12-28T05:00:00Z", "2026-12-31T05:00:00Z", "2026-12-31T16:00:00Z",
        "2027-01-01T04:59:59Z", "2027-01-01T05:00:00Z", "2027-01-03T19:00:00Z", "2027-01-04T05:00:00Z"
    ];
    const pages = cases.map((text, i) => service.create("editable", String(i), { [id]: seconds(text), [civil]: dayToSeconds(text.slice(0, 10)) }));
    const eq = (value: QueryDate, expected: number[], field = id): void => {
        assert.deepEqual(new Set(lookup([condition(columnField(field), "equals", value)]).ids), new Set(expected.map(i => pages[i].id)));
    };
    const period = (period: Exclude<Extract<QueryDate, { kind: "relative" }>["period"], "past-days" | "next-days">): QueryDate => ({ kind: "relative", period });
    eq(period("today"), [2, 3, 4]);
    eq(period("yesterday"), []);
    eq(period("tomorrow"), [5]);
    eq(period("this-week"), [1, 2, 3, 4, 5, 6]);
    eq(period("last-week"), [0]);
    eq(period("next-week"), [7]);
    eq(period("this-month"), [0, 1, 2, 3, 4]);
    eq(period("last-month"), []);
    eq(period("next-month"), [5, 6, 7]);
    eq({ kind: "relative", period: "past-days", days: 4 }, [1, 2, 3, 4]);
    eq({ kind: "relative", period: "next-days", days: 2 }, [2, 3, 4, 5]);
    eq(absolute("day", dayToSeconds("2026-12-31")), [2, 3], civil);
    zone = "Asia/Singapore";
    eq(period("today"), [3, 4, 5]);
    eq(period("this-month"), [3, 4, 5, 6, 7]);
    eq(period("this-week"), [0, 1, 2, 3, 4, 5]);
    eq(absolute("day", dayToSeconds("2026-12-31")), [2, 3], civil);
    now += day;
    eq(period("today"), []);
    const dst = dateBounds(period("today"), "minute", "America/New_York", seconds("2026-03-08T16:00:00Z"), 1);
    assert.deepEqual(dst, [seconds("2026-03-08T05:00:00Z"), seconds("2026-03-09T04:00:00Z")]);
});

test("group orders, empty option groups and duplicate membership preserve multi-level order", t => {
    const { service, define, options } = fixture(t);
    const multi = define("multiselect", { options }), select = define("select", { options }), number = define("number");
    const status = define("status", { options: options.map(option => ({ ...option, group: option.id === "b" ? "complete" : "incomplete" })) });
    const link = define("page-link"), links = define("page-links"), date = define("day");
    const monday = dayToSeconds("2026-01-05");
    const a = service.create("editable", "Beta", { [multi]: ["a", "b"], [select]: "a", [status]: "a", [number]: 2, pinned: true, [date]: monday + day });
    const b = service.create("paper", "Alpha", { [multi]: ["b"], [select]: "b", [status]: "b", [number]: 2, pinned: false, [date]: monday });
    const c = service.create("editable", "Gamma", { [multi]: ["a"], [select]: "a", [number]: 1, pinned: true, [date]: monday - day });
    const d = service.create("editable", "", { [multi]: [], [number]: null });
    service.attributes.write(a.id, { [link]: b.id, [links]: [a.id, b.id] });
    service.attributes.write(b.id, { [link]: a.id, [links]: [a.id] });
    const sort = [{ field: columnField(number), direction: "asc" }, { field: columnField("title"), direction: "desc" }] as const;
    const sorted = lookup([], { sort: [...sort] });
    assert.deepEqual(sorted.ids, [c.id, a.id, b.id, d.id]);
    function group(id: string, granularity?: "week"): [GroupValue, string[]][] | undefined {
        const result = lookup([], { sort: [...sort], group: { field: columnField(id), granularity, collapsed: [] } });
        return result.groups?.map(({ value, start, count }) => [value, result.ids.slice(start, start + count)]);
    }
    assert.deepEqual(group(multi), [["b", [a.id, b.id]], ["a", [c.id, a.id]], ["c", []], [null, [d.id]]]);
    assert.deepEqual(group(select), [["b", [b.id]], ["a", [c.id, a.id]], ["c", []], [null, [d.id]]]);
    assert.deepEqual(group(status), [["a", [a.id]], ["c", []], ["b", [b.id]], [null, [c.id, d.id]]]);
    assert.deepEqual(group("pinned"), [[true, [c.id, a.id]], [false, [b.id, d.id]]]);
    assert.deepEqual(group("kind"), [["editable", [c.id, a.id, d.id]], ["paper", [b.id]]]);
    assert.deepEqual(group(link), [[b.id, [a.id]], [a.id, [b.id]], [null, [c.id, d.id]]]);
    assert.deepEqual(group(links), [[b.id, [a.id]], [a.id, [a.id, b.id]], [null, [c.id, d.id]]]);
    assert.deepEqual(group(date, "week"), [[monday - 7 * day, [c.id]], [monday, [a.id, b.id]], [null, [d.id]]]);
    const first = viewIndex({ type: "library", language: "en", query: { conditions: [], sort: [...sort], group: { field: columnField(multi), collapsed: ["b"] } } }, ["title"]);
    assert.deepEqual(first.initial?.map(row => row.id), [c.id, a.id, d.id]);
});

test("deleted and retyped attributes repair only the settings that depend on them", t => {
    const { service, define, definitions, options } = fixture(t);
    const deleted = define("string"), changed = define("select", { options }), retained = define("number");
    const keep = condition(columnField(retained), "equals", 9);
    const params: TableParams = { columns: [{ id: "title" }, { id: deleted, width: 142 }, { id: changed, width: 90 }],
        showProperties: false, infoWidth: 335, query: {
            conditions: [condition(columnField(deleted), "contains", "abc"), condition(columnField(changed), "in", "a"), keep],
            sort: [{ field: columnField(changed), direction: "asc" }, { field: columnField(deleted), direction: "desc" }],
            group: { field: columnField(changed), collapsed: ["a"] }
        } };
    assert.equal(repairTableFields(params, definitions(), "library"), params);
    assert.equal(service.attributes.applyDefinition(deleted, null), null);
    const next = { id: changed, name: "Number", type: "number" as const, metadata: {} };
    const preview = service.attributes.applyDefinition(changed, next)!;
    assert.equal(service.attributes.applyDefinition(changed, next, preview.token), null);
    const repaired = repairTableFields(params, definitions(), "library");
    assert.deepEqual(repaired, { ...params, columns: [params.columns![0], params.columns![2]],
        query: { conditions: [keep], sort: [params.query.sort[0]] } });
    assert.equal(repairTableFields(repaired, definitions(), "library"), repaired);
});

test("only newly opened library and paper tables start with a removable independent filter", t => {
    const { service } = fixture(t);
    const parent = service.create("editable", "Parent");
    const nested = service.create("paper", "Nested", { independent: false }, parent.id);
    const paper = service.create("paper", "Standalone");
    for (const type of ["library", "papers"] as const) {
        const params = defaultTable(type);
        const request = { type, language: "en", query: params.query } as const;
        assert.deepEqual(params.query.conditions, [condition(columnField("independent"), "equals", true)]);
        const ids = viewIndex(request).ids;
        assert.ok(ids.includes(paper.id) && !ids.includes(nested.id));
        params.query.conditions = [condition(columnField("independent"), "equals", false)];
        assert.deepEqual(viewIndex(request).ids, [nested.id]);
        params.query.conditions = [];
        assert.ok(viewIndex(request).ids.includes(nested.id));
    }
    assert.deepEqual(defaultBlockView().query.conditions, []);
    assert.deepEqual(defaultBlockView("board").query.conditions, []);
});

test("invalid saved view filters remain removable and cannot expose unfiltered rows", t => {
    const { service, definitions, define, options } = fixture(t);
    const category = define("select", { options }), field = columnField(category);
    const page = service.create("editable", "First", { [category]: "a" });
    service.create("editable", "Other");
    const params: TableParams = { viewId: randomUUID(), columns: [{ id: "title" }, { id: category }], query: {
        conditions: [condition(field, "in", "a")], sort: [{ field, direction: "asc" }], group: { field, collapsed: [] }
    } };
    const request: ViewLookup = { type: "library", viewId: params.viewId, query: params.query, language: "en", session: randomUUID() };
    assert.deepEqual(viewIndex(request).ids, [page.id]);
    assert.equal(invalidViewFilters(params.query, definitions()), false);
    const missing = { ...params.query, conditions: [condition(field, "in", "a", "gone")] };
    assert.ok(invalidViewFilters(missing, definitions()));
    assert.deepEqual(viewIndex({ ...request, query: missing }).ids, []);
    const preview = service.attributes.applyDefinition(category, null);
    if (preview) assert.equal(service.attributes.applyDefinition(category, null, preview.token), null);
    const repaired = repairTableFields(params, definitions(), "library");
    assert.deepEqual(repaired.columns, [{ id: "title" }]);
    assert.deepEqual(repaired.query, { conditions: params.query.conditions, sort: [] });
    assert.ok(invalidViewFilters(repaired.query, definitions()));
    assert.deepEqual(viewIndex(request).ids, []);
    assert.deepEqual(repairTableFields({ ...params, viewId: undefined }, definitions(), "library").query.conditions, []);
    assert.ok(viewIndex({ ...request, query: { conditions: [], sort: [] } }).ids.includes(page.id));
});

test("papers apply their fixed scope with filters, search terms, sorting and grouping", t => {
    const { service, define, options } = fixture(t);
    const tag = define("multiselect", { options }), kept = { [tag]: ["a"] };
    const green = service.create("paper", "Green signal", kept);
    const amber = service.create("paper", "Amber signal", { [tag]: ["a", "b"] });
    service.create("paper", "Amber signal", { [tag]: ["b"] });
    service.create("paper", "Unrelated", kept);
    const note = service.create("editable", "Note about a signal", kept);
    const query: ViewQuery = { conditions: [condition(columnField(tag), "any", "a")],
        sort: [{ field: columnField("title"), direction: "asc" }], group: { field: columnField(tag), collapsed: [] } };
    const request = { query, language: "en", keyword: "signal" } as const;
    const result = viewIndex({ ...request, type: "papers" }, ["title"]);
    assert.deepEqual(result.ids, [amber.id, amber.id, green.id]);
    assert.deepEqual(result.groups, [{ value: "b", start: 0, count: 1 }, { value: "a", start: 1, count: 2 }, { value: "c", start: 3, count: 0 }]);
    assert.deepEqual(result.initial?.map(page => page.id), [amber.id, green.id]);
    assert.ok(viewIndex({ ...request, type: "library" }).ids.includes(note.id));
});

test("papers repair page-type fields without removing user criteria or layout", t => {
    const { service, definitions } = fixture(t);
    const paper = service.create("paper", "Alpha"), field = columnField("kind"), title = columnField("title");
    const keep = condition(title, "contains", "Alpha");
    const params: TableParams = { columns: [{ id: "title", width: 140 }, { id: "kind" }], infoWidth: 300, query: {
        conditions: [condition(field, "in", "editable"), keep],
        sort: [{ field, direction: "desc" }, { field: title, direction: "asc" }], group: { field, collapsed: ["paper"] }
    } };
    assert.equal(repairTableFields(params, definitions(), "library"), params);
    assert.deepEqual(repairTableFields(params, definitions(), "papers"), { ...params, columns: [params.columns![0]],
        query: { conditions: [keep], sort: [params.query.sort[1]] } });
    assert.deepEqual(viewIndex({ type: "papers", query: params.query, language: "en" }).ids, [paper.id]);
});

test("incremental paper lookups remove recycled pages and restore them without admitting notes", t => {
    const { service } = fixture(t);
    const paper = service.create("paper", "Paper signal"), note = service.create("editable", "Note signal");
    const input: ViewLookup = { type: "papers", language: "en", keyword: "signal", query: { conditions: [], sort: [] } };
    const cached = { ...input, session: randomUUID() };
    assert.deepEqual(viewIndex(cached).ids, [paper.id]);
    rename(note.id, "Note signal again", workspaceHistory);
    const preview = service.trash([paper.id], workspaceHistory);
    assert.equal(preview.status, "confirmation");
    service.trash([paper.id], workspaceHistory, preview.preview.token);
    const hidden = viewIndex(cached);
    assert.deepEqual(hidden.ids, []);
    assert.deepEqual(hidden, viewIndex(input));
    service.restore([paper.id], workspaceHistory);
    assert.deepEqual(viewIndex(cached), viewIndex(input));
    assert.deepEqual(viewIndex(cached).ids, [paper.id]);
});

test("refresh rechecks changed membership and ordering, with a full read across midnight", t => {
    let now = dayToSeconds("2026-11-26") + 12 * 3600;
    const { service, define, options } = fixture(t, () => "UTC", () => now * 1000);
    const field = define("day"), group = define("multiselect", { options });
    const today = dayToSeconds("2026-11-26");
    const a = service.create("editable", "A", { [field]: today, [group]: ["a", "b"] });
    const b = service.create("editable", "B", { [field]: today - day, [group]: ["b"] });
    const c = service.create("editable", "C", { [field]: today + day });
    const query: ViewQuery = {
        conditions: [condition(columnField(field), "equals", { kind: "relative", period: "today" })],
        sort: [{ field: columnField("title"), direction: "asc" }],
        group: { field: columnField(group), collapsed: ["a"] }
    };
    const request = { type: "library", query, language: "en" } as const;
    const cached = { ...request, session: randomUUID() };
    assert.deepEqual(viewIndex(cached).ids, [a.id, a.id]);
    service.attributes.write(a.id, { [field]: today - day });
    service.attributes.write(b.id, { [field]: today });
    assert.deepEqual(viewIndex(cached, ["title"]), viewIndex(request, ["title"]));
    now += day;
    assert.deepEqual(viewIndex(cached).ids, [c.id]);
    assert.deepEqual(viewIndex(cached, ["title"]), viewIndex(request, ["title"]));
});

test("a page edited in another tab invalidates cached text, sorting keys and group membership", t => {
    const { service, define, options } = fixture(t);
    const value = define("select", { options });
    const a = service.create("editable", "Alpha signal", { [value]: "a" }), b = service.create("editable", "Beta signal", { [value]: "b" });
    const request: ViewLookup = { type: "library", language: "en", keyword: "signal", query: { conditions: [],
        sort: [{ field: columnField("title"), direction: "asc" }], group: { field: columnField(value), collapsed: [] } } };
    const cached = { ...request, session: randomUUID() }, columns = ["title", value];
    const before = viewIndex(cached, columns);
    assert.deepEqual(before.ids, [b.id, a.id]);
    assert.equal(rename(a.id, "Revised signal", { kind: "page", id: a.id }).status, "saved");
    assert.equal(service.commitEdit({ pageId: a.id, batch: 0, blocks: [], detach: [value] }, { kind: "page", id: a.id }).status, "saved");
    const after = viewIndex(cached, columns);
    assert.deepEqual(after, viewIndex(request, columns));
    assert.deepEqual(after.titles, [b.title, "Revised signal"]);
    assert.equal(after.groups?.at(-1)?.value, null);
});

test("a changed attribute definition invalidates the cached result and search", t => {
    const { service, define, options } = fixture(t);
    const field = define("select", { options });
    const tagged = service.create("editable", "Tagged", { [field]: "a" });
    const request: ViewLookup = { type: "library", language: "en", keyword: "Alpha", query: { conditions: [],
        sort: [{ field: columnField(field), direction: "asc" }], group: { field: columnField(field), collapsed: [] } } };
    const cached = { ...request, session: randomUUID() };
    assert.deepEqual(viewIndex(cached).ids, [tagged.id]);
    const metadata = { options: options.map(option => option.id === "a" ? { ...option, name: "Orange" } : option) };
    assert.equal(service.attributes.applyDefinition(field, { id: field, name: "Tag", type: "select", metadata }), null);
    assert.deepEqual(viewIndex(cached).ids, []);
    assert.deepEqual(viewIndex(cached, [field]), viewIndex(request, [field]));
    assert.deepEqual(viewIndex({ ...cached, keyword: "Orange" }), viewIndex({ ...request, keyword: "Orange" }));
});

test("language changes use the same collation for already opened and fresh tables", t => {
    const { service } = fixture(t);
    const a = service.create("editable", "阿"), b = service.create("editable", "波");
    const request: ViewLookup = { type: "library", language: "en", query: { conditions: [], sort: [{ field: columnField("title"), direction: "asc" }] } };
    const cached = { ...request, session: randomUUID() };
    assert.deepEqual(viewIndex(cached).ids, [b.id, a.id]);
    const translated = { ...request, language: "zh-CN" } as const;
    const result = viewIndex({ ...translated, session: cached.session });
    assert.deepEqual(result.ids, [a.id, b.id]);
    assert.deepEqual(result, viewIndex(translated));
});

test("time-zone changes recalculate membership and grouping for an open table", t => {
    let zone = "UTC";
    const { service, define } = fixture(t, () => zone, () => seconds("2026-11-26T02:00:00Z") * 1000);
    const minute = define("minute"), field = columnField(minute);
    const a = service.create("paper", "A", { [minute]: seconds("2026-11-25T20:00:00Z") });
    const b = service.create("paper", "B", { [minute]: seconds("2026-11-26T10:00:00Z") });
    const request: ViewLookup = { type: "papers", language: "en", query: { conditions: [condition(field, "equals", { kind: "relative", period: "today" })],
        sort: [{ field, direction: "asc" }], group: { field, collapsed: [] } } };
    const cached = { ...request, session: randomUUID() };
    assert.deepEqual(viewIndex(cached).ids, [b.id]);
    zone = "America/Los_Angeles";
    assert.deepEqual(viewIndex(cached).ids, [a.id]);
    assert.deepEqual(viewIndex(cached, [minute]), viewIndex(request, [minute]));
});

test("permanent deletion invalidates the cached trash result", t => {
    const { service } = fixture(t);
    const page = service.create("paper", "Disposable signal");
    const preview = service.trash([page.id], workspaceHistory);
    assert.equal(preview.status, "confirmation");
    service.trash([page.id], workspaceHistory, preview.preview.token);
    const input: TrashLookup = { language: "en", keyword: "signal", sort: [] };
    const cached = { ...input, session: randomUUID() };
    assert.deepEqual(trashIndex(cached, ["title"]).ids, [page.id]);
    const removing = purge([page.id]);
    assert.equal(removing.status, "confirmation");
    assert.equal(purge([page.id], removing.token).status, "deleted");
    assert.deepEqual(trashIndex(cached, ["title"]).ids, []);
    assert.deepEqual(trashIndex(cached, ["title"]), trashIndex(input, ["title"]));
});

test("in-place creation writes inferred attributes and one undo, with cell edits in both histories", t => {
    const { service, define, definitions, options } = fixture(t);
    const tags = define("multiselect", { options }), status = define("status", { options: [{ id: "todo", name: "To do", group: "incomplete" }] });
    const date = define("day"), number = define("number"), text = define("string"), checked = define("boolean");
    const now = seconds("2026-12-31T20:00:00Z"), expectedDate = dayToSeconds("2027-01-01");
    const query: ViewQuery = {
        conditions: [condition(columnField("kind"), "in", "paper"), condition(columnField(tags), "any", "a"), condition(columnField(status), "in", "todo"),
            condition(columnField(date), "equals", { kind: "relative", period: "today" }), condition(columnField(checked), "equals", true),
            condition(columnField(text), "contains", "ignored"), condition(columnField(number), "between", 0, 5)],
        sort: [], group: { field: columnField(tags), collapsed: [] }
    };
    const { kind, initial } = viewCreation(query, definitions(), "Asia/Singapore", now, 1, "b");
    assert.equal(kind, "paper");
    assert.deepEqual(initial, { [tags]: ["a", "b"], [status]: "todo", [date]: expectedDate, [checked]: true });
    const identity = { id: randomUUID(), writeId: randomUUID() };
    const page = create(workspaceHistory, "", initial, undefined, kind, identity);
    assert.equal(page.id, identity.id);
    assert.equal(page.title, "");
    for (const [id, value] of Object.entries(initial)) assert.deepEqual(page.attributes[id], value);
    const history = historyServices(), local = { kind: "page", id: page.id } as const;
    assert.equal(history.state(workspaceHistory).canUndo, true);
    history.apply(workspaceHistory, "undo");
    assert.equal(service.get(page.id).attributes.deleted, true);
    assert.equal(history.state(workspaceHistory).canUndo, false);
    history.apply(workspaceHistory, "redo");
    assert.equal(service.get(page.id).attributes.deleted, false);
    assert.equal(rename(page.id, "A", workspaceHistory).status, "saved");
    history.apply(workspaceHistory, "undo");
    assert.equal(service.get(page.id).title, "");
    history.apply(workspaceHistory, "redo");
    assert.equal(service.get(page.id).title, "A");
    assert.equal(history.state(local).canUndo, true);
    history.apply(local, "undo");
    assert.equal(service.get(page.id).title, "");

    const ambiguous = viewCreation({ conditions: [condition(columnField("kind"), "in", "editable", "paper"), condition(columnField(text), "equals", "A"),
        condition(columnField(text), "equals", "B"), condition(columnField(date), "before", absolute("day", expectedDate))], sort: [] },
    definitions(), "UTC", now, 1);
    assert.deepEqual(ambiguous, { kind: "editable", initial: {} } satisfies { kind: string; initial: Record<string, AttributeValue> });
});