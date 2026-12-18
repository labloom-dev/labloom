import { omit } from "../shared/utils/omit";
import { pageHistory } from "./support/history";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import * as settings from "../main/settings/store";
import * as effects from "../main/settings/effects";
import { protectedChange, settingsImpact } from "../main/settings/impact";
import { workspaceHistory } from "../shared/history/ipc";
import { excess } from "../main/knowledge/historyState";
import * as workspaceSettings from "../main/workspaceSettings";
import * as startup from "../main/startup/startup";
import * as session from "../main/session";
import * as records from "../main/knowledge/records";
import * as edits from "../main/knowledge/edits";
import * as timers from "../main/knowledge/timers";
import * as history from "../main/knowledge/history";
import * as commit from "../main/knowledge/commit";
import * as events from "../main/knowledge/events";
import { defaultSettings, minWindowHeight, minWindowWidth } from "../shared/settings/defaults";
import { definitions, sections } from "../shared/settings/definitions";
import { dayToSeconds, wallToSeconds } from "../shared/content/time";
import { randomUUID } from "node:crypto";
import { hasFailure } from "./failures";
import { isCommand } from "../shared/content/commands";
import { createI18n } from "../shared/i18n";
import { chapters as englishHelp } from "../renderer/components/tabs/help/en";
import { chapters as chineseHelp } from "../renderer/components/tabs/help/zh-CN";

function folder(): string {
    return mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "settings-"));
}
function fixture(t: TestContext): string {
    const root = folder();
    settings.initialize(root);
    t.after(async () => {
        await settings.flush(settings.get().settingsRevision);
    });
    return root;
}
function stored(root: string): typeof defaultSettings {
    return JSON.parse(readFileSync(join(root, "settings.json"), "utf8"));
}

test("settings snapshots are frozen, merge groups, flush durably and leave config.json untouched", async t => {
    const root = fixture(t), legacy = "{\"version\":1,\"lastWorkspace\":{\"id\":\"ignored\"}}";
    writeFileSync(join(root, "config.json"), legacy);
    const first = settings.get();
    assert.equal(first.settings.appearance.readingSize, 15);
    assert.equal(Object.isFrozen(first), true);
    assert.equal(Object.isFrozen(first.settings.appearance), true);
    assert.equal(Reflect.set(first.settings.layout, "width", 400), false);
    const patches = [
        { history: { limit: 3 } }, { appearance: { theme: "dark" } }, { appearance: { readingSize: 18, motion: false } },
        { window: { width: 950, height: 730, maximized: true } }, { layout: { width: 310, collapsed: true } },
        { recentWorkspaces: [{ id: "one", name: "One", path: join(root, "one"), openedAt: 1 }] }
    ];
    for (const patch of patches) assert.equal(settings.update(patch).success, true);
    assert.equal(first.settings.appearance.theme, defaultSettings.appearance.theme);
    const snapshot = settings.get();
    assert.equal(snapshot.dirty, true);
    assert.equal((await settings.flush(snapshot.settingsRevision)).success, true);
    assert.deepEqual(stored(root), snapshot.settings);
    assert.equal(settings.get().savedRevision, snapshot.settingsRevision);
    assert.equal(settings.get().dirty, false);
    settings.initialize(root);
    assert.deepEqual(settings.get().settings, snapshot.settings);
    assert.equal(readFileSync(join(root, "config.json"), "utf8"), legacy);
    assert.equal(existsSync(join(root, "sessions")), false);
});

test("existing settings without a history limit retain their layout and default to unlimited", () => {
    const root = folder(), legacy = omit(defaultSettings, "history");
    const value = { ...legacy, appearance: { ...legacy.appearance, readingSize: 16 }, layout: { width: 311, collapsed: true } };
    writeFileSync(join(root, "settings.json"), JSON.stringify(value));
    assert.equal(settings.initialize(root).notice, undefined);
    assert.deepEqual(settings.get().settings, { ...value, history: { limit: null } });
});

test("missing preferences use defaults and one invalid value does not discard other settings", t => {
    const root = folder(), log = t.mock.method(console, "warn", () => {});
    writeFileSync(join(root, "settings.json"), JSON.stringify({
        version: 1, appearance: { theme: "dark", language: "en", zoom: 101 }, history: { limit: 9 }
    }));
    assert.equal(settings.initialize(root).notice, undefined);
    assert.deepEqual(settings.get().settings, {
        ...defaultSettings, appearance: { ...defaultSettings.appearance, theme: "dark", language: "en" }, history: { limit: 9 }
    });
    assert.equal(log.mock.calls.length, 1);
    assert.match(log.mock.calls[0].arguments.join(" "), /appearance.zoom/);
});

test("every setting validates individual choices, rejects invalid values and resets on disk", async t => {
    const root = fixture(t);
    for (const section of sections) for (const [key, item] of Object.entries(definitions[section])) {
        const change = (value: unknown): boolean => settings.update({ [section]: { [key]: value } }).success;
        const options = "options" in item ? item.options : typeof item.initial === "boolean" ? [true, false]
            : key === "limit" ? [null, 1, Number.MAX_SAFE_INTEGER]
                : key === "dateReminderTime" ? ["00:00", "08:30", "23:59"] : ["system", "UTC", "Asia/Singapore"];
        for (const option of options) assert.equal(change(option), true, key);
        for (const bad of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, "invalid", {}, undefined]) assert.equal(change(bad), false, key);
        assert.equal(change(options.find(option => option !== item.initial)), true);
    }
    await settings.flush(settings.get().settingsRevision);
    assert.notDeepEqual(stored(root), defaultSettings);
    for (const section of sections) assert.ok(settings.update({ [section]: defaultSettings[section] }).success);
    await settings.flush(settings.get().settingsRevision);
    assert.deepEqual(stored(root), defaultSettings);
});

test("non-object settings are backed up intact", () => {
    for (const text of ["[]", "null", "42"]) {
        const root = folder();
        writeFileSync(join(root, "settings.json"), text);
        const { notice } = settings.initialize(root);
        assert.equal(readFileSync(notice!.path, "utf8"), text);
        assert.deepEqual(settings.get().settings, defaultSettings);
    }
});

test("five rapid changes write once within 600ms of the final theme update", async t => {
    const readingSizes = definitions.appearance.readingSize.options;
    const root = fixture(t), saved: number[] = [];
    let previous = settings.get().savedRevision, completed = 0;
    t.after(settings.subscribe(snapshot => {
        if (snapshot.savedRevision !== previous) {
            previous = snapshot.savedRevision;
            saved.push(previous);
            completed = performance.now();
        }
    }));
    for (let i = 0; i < 5; i++) {
        assert.equal(settings.update({ appearance: { readingSize: readingSizes[i % readingSizes.length], theme: i % 2 ? "light" : "dark" } }).success, true);
        if (i < 4) await delay(25);
    }
    const start = performance.now();
    await delay(600);
    assert.equal(stored(root).appearance.theme, "dark");
    assert.equal(stored(root).appearance.readingSize, readingSizes[4 % readingSizes.length]);
    assert.ok(completed - start <= 600);
    assert.equal(saved.length, 1);
});

test("continuous updates reach the five-second maximum save delay", async t => {
    const root = fixture(t);
    t.mock.timers.enable({ apis: ["setTimeout"] });
    settings.update({ layout: { width: 200 } });
    for (let i = 1; i <= 12; i++) {
        t.mock.timers.tick(400);
        settings.update({ layout: { width: 200 + i } });
    }
    assert.equal(existsSync(join(root, "settings.json")), false);
    t.mock.timers.tick(200);
    assert.equal(settings.get().saving, true);
    for (let i = 0; i < 50 && settings.get().saving; i++) await new Promise(resolve => setImmediate(resolve));
    await settings.flush(settings.get().settingsRevision);
    assert.equal(stored(root).layout.width, 212);
});

test("invalid settings patches cannot change memory or disk", async t => {
    const root = fixture(t);
    await settings.flush(0);
    const before = settings.get(), bytes = readFileSync(join(root, "settings.json"));
    for (const patch of [null, [], {}, { version: 2 }, { appearance: {} }, { layout: { width: 169 } },
        ...[0, -1, 1.5, "3", Infinity].map(limit => ({ history: { limit } })),
        { window: { width: minWindowWidth - 1 } }, { window: { height: minWindowHeight - 1 } },
        { appearance: { readingSize: "18" } }, { appearance: { motion: 1 } }, { appearance: { language: "fr" } },
        ...["", null, "+08:00", "Mars/Base"].map(timeZone => ({ appearance: { timeZone } })),
        { layout: { collapsed: "true" } }, { recentWorkspaces: [{ id: "a", name: "A", path: "relative", openedAt: 1 }] }]) {
        const result = settings.update(patch);
        assert.equal(result.success, false, JSON.stringify(patch));
        assert.equal(result.snapshot, before);
    }
    assert.deepEqual(readFileSync(join(root, "settings.json")), bytes);
    assert.equal((await settings.flush(999)).success, false);
});

test("write failures retain accepted settings, report errors, clean temporary files and recover", async t => {
    const root = fixture(t), path = join(root, "settings.json");
    mkdirSync(path);
    settings.update({ appearance: { theme: "dark" } });
    const result = await settings.flush(settings.get().settingsRevision);
    assert.equal(result.success, false);
    assert.ok(settings.get().error);
    assert.equal(settings.get().settings.appearance.theme, "dark");
    assert.equal(settings.get().dirty, true);
    assert.equal(settings.get().saving, false);
    assert.equal(readdirSync(root).some(name => name.endsWith(".tmp")), false);
    rmdirSync(path);
    settings.update({ layout: { width: 300 } });
    assert.equal((await settings.flush(settings.get().settingsRevision)).success, true);
    assert.equal(stored(root).appearance.theme, "dark");
    assert.equal(stored(root).layout.width, 300);
    assert.equal(settings.get().error, null);
});

test("newer and unreadable settings are rejected without replacing their files", t => {
    const root = folder(), path = join(root, "settings.json"), text = JSON.stringify({ ...defaultSettings, version: 2 });
    writeFileSync(path, text);
    startup.initialize(root);
    const state = startup.restore();
    assert.equal(state.status, "needs-workspace");
    if (state.status !== "needs-workspace") throw new Error("Expected startup page");
    assert.equal(state.error?.kind, "config-newer-version");
    assert.equal(state.canChoose, false);
    assert.equal(settings.update({ appearance: { theme: "dark" } }).success, false);
    assert.equal(readFileSync(path, "utf8"), text);
    const unreadable = folder();
    mkdirSync(join(unreadable, "settings.json"));
    assert.throws(() => settings.initialize(unreadable));
    assert.equal(settings.update({ layout: { width: 200 } }).success, false);
    t.after(() => startup.close());
});

test("invalid settings are backed up intact and startup reports the backup path", () => {
    const root = folder(), text = "{\"version\":1,";
    writeFileSync(join(root, "settings.json"), text);
    startup.initialize(root);
    const state = startup.restore();
    assert.equal(state.status, "needs-workspace");
    if (state.status !== "needs-workspace") throw new Error("Expected startup page");
    assert.equal(state.notice?.kind, "config-backup");
    assert.ok(state.notice?.path.includes("settings.invalid-"));
    assert.equal(readFileSync(state.notice!.path, "utf8"), text);
    assert.deepEqual(settings.get().settings, defaultSettings);
    startup.close();
});

test("a settings change reports the undo records and reminders it would discard", async t => {
    fixture(t);
    effects.initialize();
    t.after(() => effects.release());
    settings.update({ appearance: { timeZone: "UTC" } });
    await settings.flush(settings.get().settingsRevision);
    let clock = Date.parse("2026-12-15T00:00:00Z");
    session.open(folder(), "create", { clock: () => clock });
    t.after(() => session.close());
    const page = edits.create(workspaceHistory, "A", { schedule_date: dayToSeconds("2026-12-15") });
    edits.create(workspaceHistory, "B");
    timers.set(page.id, "schedule_date", 0, true);
    const pending = (): number => session.getNative().prepare("SELECT count(*) FROM timers WHERE pending=1 AND state='enabled'").pluck().get() as number;
    assert.deepEqual(settingsImpact({ history: { limit: 1 } }), { records: 1, reminders: 0 });
    assert.deepEqual(settingsImpact({ history: { limit: 2 } }), { records: 0, reminders: 0 });
    assert.deepEqual(settingsImpact({ appearance: { dateReminderTime: "10:00" } }), { records: 0, reminders: 0 });
    clock = Date.parse("2026-12-15T08:00:00Z");
    assert.deepEqual(settingsImpact({ appearance: { dateReminderTime: "07:30" } }), { records: 0, reminders: 1 });
    assert.deepEqual(settingsImpact({ appearance: { timeZone: "Asia/Shanghai" } }), { records: 0, reminders: 1 });
    assert.equal(pending(), 1);
    const patch = { history: { limit: 1 }, appearance: { dateReminderTime: "07:30" } };
    const preview = protectedChange(patch);
    assert.ok("token" in preview);
    edits.create(workspaceHistory, "C");
    const revised = protectedChange(patch, preview.token);
    assert.ok("token" in revised);
    assert.equal(revised.impact.records, 2);
    assert.equal(settings.get().settings.history.limit, null);
    assert.ok("result" in protectedChange(patch, revised.token));
    assert.equal(excess(1), 2);
    assert.equal(pending(), 1);
    await settings.flush(settings.get().settingsRevision);
    assert.equal(excess(1), 0);
    assert.equal(pending(), 0);
});

test("time preferences recalculate and persist date reminders without shifting exact deadlines", async t => {
    const root = fixture(t), path = folder();
    effects.initialize();
    t.after(() => effects.release());
    assert.equal(settings.get().settings.appearance.dateReminderTime, "09:00");
    settings.update({ appearance: { timeZone: "UTC" } });
    await settings.flush(settings.get().settingsRevision);
    let clock = Date.parse("2026-12-15T00:00:00Z");
    session.open(path, "create", { clock: () => clock });
    t.after(() => session.close());
    const exact = wallToSeconds("2027-01-01T09:45", "UTC");
    const page = edits.createPage("editable", "A", { schedule_date: dayToSeconds("2027-01-01"), schedule_end: exact });
    timers.set(page.id, "schedule_date", 0, true);
    timers.set(page.id, "schedule_end", 0, true);
    const due = (field: string): number => session.getNative().prepare("SELECT due_at FROM timers WHERE page_id=? AND attr_id=?").pluck().get(page.id, field) as number;
    const before = due("schedule_date"), modified = records.get(page.id).attributes.modified_at;
    assert.equal(before, wallToSeconds("2027-01-01T09:00", "UTC"));
    const observed: events.Event[] = [];
    t.after(events.subscribe(event => observed.push(event)));
    const save = (): Promise<unknown> => settings.flush(settings.get().settingsRevision);
    settings.update({ appearance: { timeZone: "Asia/Shanghai", language: "en" } });
    assert.equal(due("schedule_date"), before);
    await save();
    assert.equal(due("schedule_date"), before - 8 * 3600);
    assert.equal(due("schedule_end"), exact);
    assert.ok(observed.some(event => event.type === "reminder-timers-due"));
    assert.equal(records.get(page.id).attributes.modified_at, modified);
    for (const bad of ["24:00", "8:30", "08:30:00", ""]) assert.equal(settings.update({ appearance: { dateReminderTime: bad } }).success, false);
    assert.equal(settings.update({ appearance: { dateReminderTime: "08:30" } }).success, true);
    await save();
    const changed = wallToSeconds("2027-01-01T08:30", "Asia/Shanghai");
    assert.equal(due("schedule_date"), changed);
    assert.equal(due("schedule_end"), exact);
    assert.equal((await settings.flush(settings.get().settingsRevision)).success, true);
    session.close();
    settings.initialize(root);
    session.open(path, "open", { clock: () => clock });
    assert.equal(settings.get().settings.appearance.dateReminderTime, "08:30");
    assert.equal(due("schedule_date"), changed);
    clock = changed * 1000;
    await timers.check();
    assert.ok(observed.some(event => event.type === "reminder" && event.notice.attrId === "schedule_date"));
    assert.ok(observed.every(event => event.type !== "reminder" || event.notice.attrId !== "schedule_end"));
});

test("workspace settings merge, survive reopen and stay out of page timestamps and undo", t => {
    const opened = session.open(folder(), "create");
    t.after(() => session.close());
    const page = edits.createPage(), modified = records.get(page.id).attributes.modified_at;
    const tabs = { groups: [{ id: "a", tabs: [], activeTabId: null }], focusedGroupId: "a", layout: { type: "group" as const, groupId: "a" } };
    commit.run({ history: false }, () => {
        workspaceSettings.saveTabs(tabs);
        workspaceSettings.update({ feedKeywords: ["  Large   Models ", "large models", "AI"] });
    });
    const expected = { tabs, feedKeywords: ["Large Models", "AI"] };
    assert.deepEqual(workspaceSettings.get(), expected);
    assert.deepEqual(JSON.parse(opened.database.prepare("SELECT settings FROM workspace_meta").pluck().get() as string), expected);
    assert.equal(history.state(pageHistory(page.id)).canUndo, false);
    assert.equal(records.get(page.id).attributes.modified_at, modified);
    assert.throws(() => commit.run({}, () => {
        workspaceSettings.update({ feedKeywords: ["rollback"] });
        throw new Error("rollback");
    }), /rollback/);
    assert.deepEqual(workspaceSettings.get(), expected);
    session.close();
    session.open(opened.info.path, "open");
    assert.deepEqual(workspaceSettings.get(), expected);
    assert.throws(() => workspaceSettings.saveTabs({ groups: [] }), hasFailure("tabs-invalid-layout"));
    const feedKeywords = Array.from({ length: 100 }, (_, index) => String(index).padStart(200, "a"));
    workspaceSettings.update({ feedKeywords });
    session.close();
    session.open(opened.info.path, "open");
    assert.deepEqual(workspaceSettings.get().feedKeywords, feedKeywords);
});

test("saved views validate names, preserve insertion order, and persist only shared configuration", t => {
    const opened = session.open(folder(), "create");
    t.after(() => session.close());
    const changes: ReturnType<typeof workspaceSettings.listSavedViews>[] = [];
    t.after(workspaceSettings.subscribeSavedViews(views => changes.push(views)));
    const config = {
        query: { conditions: [], sort: [], group: { field: { kind: "attribute" as const, id: "created_at" }, granularity: "day" as const, collapsed: ["group"] }, search: "temporary" },
        columns: [{ id: "title", width: 180, selected: true }]
    };
    const input = { ...config, name: "  Reading  ", source: "library" as const, selected: ["item"], scroll: 120 };
    const historyBefore = history.state(workspaceHistory);
    assert.throws(() => workspaceSettings.createSavedView({ ...input, name: " " }), hasFailure("saved-view-name-required"));
    const first = workspaceSettings.createSavedView(input);
    assert.equal(first.name, "Reading");
    assert.deepEqual(first.query.group?.collapsed, []);
    assert.deepEqual(first.columns, [{ id: "title", width: 180 }]);
    assert.equal(Object.hasOwn(first, "selected"), false);
    assert.equal(Object.hasOwn(first, "scroll"), false);
    assert.equal(Object.hasOwn(first.query, "search"), false);
    assert.throws(() => workspaceSettings.createSavedView({ ...input, name: "READING" }), hasFailure("saved-view-name-duplicate"));
    const second = workspaceSettings.createSavedView({ ...input, source: "papers" });
    assert.equal(second.name, first.name);
    const updated = workspaceSettings.updateSavedView(first.id, { columns: [{ id: "title", width: 240 }] });
    assert.deepEqual(updated.query, first.query);
    const renamed = workspaceSettings.renameSavedView(first.id, "In progress");
    assert.deepEqual(renamed.columns, updated.columns);
    const pinned = workspaceSettings.pinSavedView(first.id, true);
    const copy = workspaceSettings.copySavedView(first.id, "Next");
    assert.deepEqual(copy.query, pinned.query);
    assert.equal(copy.pinned, false);
    assert.equal(pinned.pinned, true);
    assert.throws(() => workspaceSettings.update({ savedViews: [] } as never), hasFailure("invalid-argument"));
    assert.deepEqual(workspaceSettings.listSavedViews().map(view => view.id), [first.id, second.id, copy.id]);
    workspaceSettings.deleteSavedView(second.id);
    assert.throws(() => workspaceSettings.deleteSavedView(second.id), hasFailure("saved-view-unavailable"));
    assert.deepEqual(changes.map(views => views.length), [1, 2, 2, 2, 2, 3, 2]);
    assert.deepEqual(history.state(workspaceHistory), historyBefore);
    const row = opened.database.prepare("SELECT settings FROM workspace_meta").pluck().get() as string;
    const stored = JSON.parse(row);
    assert.deepEqual(stored.savedViews, [pinned, copy]);
    opened.database.prepare("UPDATE workspace_meta SET settings=?").run(JSON.stringify({
        ...stored, savedViews: [pinned, { ...copy, id: randomUUID(), columns: [{ id: "title", width: 0 }] }, copy]
    }));
    session.close();
    const warnings = t.mock.method(console, "warn", () => { });
    session.open(opened.info.path, "open");
    assert.deepEqual(workspaceSettings.listSavedViews(), [pinned, copy]);
    assert.ok(warnings.mock.calls.some(call => call.arguments[0] === "Invalid saved view; skipping entry"));
});

test("invalid workspace tab layout falls back independently of valid keywords and logs the problem", t => {
    const opened = session.open(folder(), "create");
    t.after(() => session.close());
    opened.database.prepare("UPDATE workspace_meta SET settings=?").run(JSON.stringify({ tabs: { groups: "bad" }, feedKeywords: ["AI"] }));
    session.close();
    const warnings = t.mock.method(console, "warn", () => { });
    session.open(opened.info.path, "open");
    assert.deepEqual(workspaceSettings.get(), { tabs: null, feedKeywords: ["AI"] });
    assert.ok(warnings.mock.callCount() > 0);
});

test("startup can stop before opening a valid last workspace and still honor a manual retry", t => {
    const root = folder(), { info } = session.open(folder(), "create");
    session.close();
    const recent = { ...info, openedAt: 1 };
    writeFileSync(join(root, "settings.json"), JSON.stringify({ version: 1, recentWorkspaces: [recent], startup: { openLastWorkspace: false } }));
    startup.initialize(root);
    t.after(() => startup.close());
    const state = startup.restore();
    assert.ok(state.status === "needs-workspace" && state.canChoose);
    assert.deepEqual(state.recentWorkspaces, [recent]);
    assert.equal(session.ready(), false);
    const opened = startup.restore(true);
    assert.ok(opened.status === "ready");
    assert.deepEqual(opened.workspace, info);
    assert.equal(opened.recentWorkspaces[0].id, info.id);
    assert.equal(startup.restore().status, "ready");
});

test("retrying workspace restore keeps accepted settings that have not reached disk yet", async t => {
    const root = folder(), workspace = session.open(folder(), "create");
    workspace.database.exec("ALTER TABLE blocks ADD COLUMN obsolete TEXT");
    session.close();
    writeFileSync(join(root, "settings.json"), JSON.stringify({ ...defaultSettings, recentWorkspaces: [{ ...workspace.info, openedAt: 1 }] }));
    startup.initialize(root);
    t.after(() => startup.close());
    assert.equal(startup.restore().status, "needs-workspace");
    settings.update({ appearance: { theme: "dark" } });
    const revision = settings.get().settingsRevision;
    startup.restore();
    assert.equal(settings.get().settings.appearance.theme, "dark");
    assert.equal(settings.get().settingsRevision, revision);
    assert.equal((await settings.flush(revision)).success, true);
    assert.equal(stored(root).appearance.theme, "dark");
});

test("workspace keywords are read only from feedKeywords", t => {
    const opened = session.open(folder(), "create");
    t.after(() => session.close());
    const warnings = t.mock.method(console, "warn", () => {});
    const cases = [
        { value: { feed: { keywords: ["old"] } }, expected: [] },
        { value: { feedKeywords: [" AI ", "ai"], feed: { keywords: ["old"] } }, expected: ["AI"] },
        { value: { feedKeywords: null, feed: { keywords: ["old"] } }, expected: [] }
    ];
    for (const { value, expected } of cases) {
        session.getNative().prepare("UPDATE workspace_meta SET settings=?").run(JSON.stringify(value));
        session.close();
        session.open(opened.info.path, "open");
        assert.deepEqual(workspaceSettings.get().feedKeywords, expected);
    }
    assert.equal(warnings.mock.callCount(), 1);
});

test("workspace navigation restores expanded groups and the last fifty distinct page visits", t => {
    const opened = session.open(folder(), "create");
    t.after(() => session.close());
    assert.deepEqual(workspaceSettings.loadNavigation(), { expandedGroups: ["pinned", "independent"], recentPages: [] });
    const tabs = { groups: [], focusedGroupId: "A", layout: { type: "group" as const, groupId: "A" } };
    const entries = Array.from({ length: 55 }, (_, i) => ({ id: randomUUID(), openedAt: i }));
    workspaceSettings.saveTabs(tabs, { expandedGroups: ["tag:A"], recentPages: [...entries, { ...entries[1], openedAt: Number.MAX_SAFE_INTEGER }, { ...entries[0], openedAt: 99 }] });
    workspaceSettings.update({ feedKeywords: ["A"] });
    session.close();
    session.open(opened.info.path, "open");
    const navigation = workspaceSettings.loadNavigation();
    assert.deepEqual(navigation.expandedGroups, ["tag:A"]);
    assert.deepEqual(navigation.recentPages.map(entry => entry.id), [entries[0], ...entries.slice(-49).reverse()].map(entry => entry.id));
    assert.equal(navigation.recentPages[0].openedAt, 99);
    workspaceSettings.saveTabs(tabs, { ...navigation, expandedGroups: [] });
    session.close();
    session.open(opened.info.path, "open");
    assert.deepEqual(workspaceSettings.loadNavigation().expandedGroups, []);
});

test("offline help has the same eight chapters and valid UI references in both languages", () => {
    const ids = ["pages", "links", "papers", "feeds", "planning", "views", "packages", "backups"];
    assert.deepEqual(chineseHelp.map(chapter => chapter.id), ids);
    assert.deepEqual(englishHelp.map(chapter => chapter.id), ids);
    for (const [language, chapters] of [["zh-CN", chineseHelp], ["en", englishHelp]] as const) {
        const i18n = createI18n(language);
        for (const chapter of chapters) {
            assert.ok(chapter.heading.length && chapter.intro.length && chapter.steps.length);
            for (const part of [...chapter.intro, ...chapter.steps.flat()]) {
                if (typeof part === "string") continue;
                if ("command" in part) {
                    assert.ok(isCommand(part.command), part.command);
                    assert.ok(i18n.getResource(language, "translation", "command." + part.command), part.command);
                }
                else assert.ok(i18n.getResource(language, "translation", part.label), part.label);
            }
        }
    }
    const references = (chapters: typeof chineseHelp): string[][] => chapters.map(chapter =>
        [...chapter.intro, ...chapter.steps.flat()].flatMap(part => typeof part === "string" ? [] :
            "command" in part ? [part.command + ":" + String(part.shortcut)] : [part.label]).sort());
    assert.deepEqual(references(chineseHelp), references(englishHelp));
});