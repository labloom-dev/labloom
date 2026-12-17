import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import Database from "better-sqlite3";
import * as startup from "../main/startup/startup";
import * as session from "../main/session";
import * as settings from "../main/settings/store";
import * as edits from "../main/knowledge/edits";
import * as history from "../main/knowledge/history";
import * as records from "../main/knowledge/records";
import * as timers from "../main/knowledge/timers";
import * as events from "../main/knowledge/events";
import * as feed from "../main/feed/service";
import * as locks from "../main/storage/workspaceLock";
import { openWorkspace, closeWorkspace } from "../main/storage/workspace";
import { type FeedResult } from "../main/feed/parser";
import { workspaceHistory } from "./support/history";
import { saveFeed } from "./support/session";
import { hasFailure } from "./failures";
import { denyFileCreation } from "./support/unwritable";

const folder = (): string => mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "switch-"));
function fixture(t: TestContext): { profile: string; origin: string; target: string } {
    const profile = folder(), origin = folder(), target = folder();
    const workspace = session.open(target, "create");
    session.close();
    startup.initialize(profile);
    startup.restore();
    assert.equal(startup.choose(origin, "create").status, "ready");
    t.after(async () => {
        await settings.flush(settings.get().settingsRevision);
        startup.close();
    });
    return { profile, origin, target: workspace.info.path };
}
const hooks = (): Parameters<typeof startup.change>[2] => ({ save: async () => false, isolate: () => {}, reload: async () => {} });

test("switch locks the target before saving and releases it on return", async t => {
    const { origin, target } = fixture(t);
    const original = session.getNative();
    await startup.change(target, "open", {
        save: async () => {
            assert.equal(session.getNative(), original);
            assert.throws(() => locks.acquire(target), hasFailure("workspace-in-use"));
            return true;
        },
        isolate: () => assert.fail(),
        reload: async () => assert.fail()
    });
    assert.equal(session.getPath(), origin);
    closeWorkspace(openWorkspace(target));
});

test("a delayed feed refresh cannot write to the next workspace and saved input stays in the original", async t => {
    const { origin, target } = fixture(t);
    const signal = Promise.withResolvers<AbortSignal>();
    const response = Promise.withResolvers<FeedResult>();
    session.open(origin, "open", { loadFeed: async request => {
        if (request.discover) return { title: "Feed", url: request.url, entries: [], etag: null, lastModified: null };
        signal.resolve(request.signal!);
        return response.promise;
    } });
    const feedId = await saveFeed({ name: "Feed", url: "https://example.org/feed" });
    const initialTag = records.get(feedId).attributes.feed_etag;
    const pending = feed.refresh(feedId);
    const captured = await signal.promise;
    let pageId = "";
    await startup.change(target, "open", { ...hooks(), save: async () => {
        pageId = edits.create(workspaceHistory, "saved before switching").id;
        return false;
    } });
    assert.equal(captured.aborted, true);
    response.resolve({ title: "Late", url: "https://example.org/feed", entries: [], etag: "late", lastModified: null });
    await pending;
    assert.equal(session.getPath(), target);
    assert.throws(() => records.get(feedId));
    await startup.change(origin, "open", hooks());
    assert.equal(records.get(pageId).title, "saved before switching");
    assert.equal(records.get(feedId).attributes.feed_etag, initialTag);
});

test("invalid targets and occupied workspaces leave the session and recent list intact", async t => {
    const { origin, target } = fixture(t);
    const candidates = [folder(), folder()];
    writeFileSync(join(candidates[1], "keep.txt"), "keep");
    const expected = settings.get().settings.recentWorkspaces;
    const held = locks.acquire(target);
    try {
        const locked = await startup.change(target, "open", hooks());
        assert.equal(locked.error?.kind, "workspace-in-use");
        const bad = await startup.change(candidates[0], "open", hooks());
        assert.equal(bad.error?.kind, "workspace-not-workspace");
        await assert.rejects(startup.change(candidates[1], "create", hooks()), hasFailure("workspace-create-active"));
        assert.deepEqual(readdirSync(candidates[1]), ["keep.txt"]);
    }
    finally {
        locks.release(held);
    }
    const db = new Database(join(target, "workspace.sqlite"), { fileMustExist: true });
    db.pragma("user_version = 4096");
    db.close();
    assert.equal((await startup.change(target, "open", hooks())).error?.kind, "workspace-incompatible");
    assert.equal(session.getPath(), origin);
    assert.deepEqual(settings.get().settings.recentWorkspaces, expected);
});

test("new workspace checks permission and preserves the parent", { skip: process.getuid?.() === 0 }, async t => {
    fixture(t);
    await startup.returnToStartup(hooks());
    const denied = folder();
    const restore = denyFileCreation(denied);
    try {
        const state = await startup.create(denied, "New");
        assert.equal(state.error?.kind, "file-access-denied");
        assert.deepEqual(readdirSync(denied), []);
        assert.equal(session.ready(), false);
    }
    finally {
        restore();
    }
});

test("activation failure reopens the previous workspace and delivers newly due reminders once", async t => {
    const { origin, target } = fixture(t);
    const now = Date.now();
    const clock = t.mock.method(Date, "now", () => now);
    const page = edits.create(workspaceHistory, "due on return", { schedule_start: Math.floor(now / 1000) + 60 });
    timers.set(page.id, "schedule_start", 0, true);
    const notifications: string[] = [];
    const unsubscribe = events.subscribe(event => {
        if (event.type === "reminder") notifications.push(event.notice.pageId);
    });
    t.after(unsubscribe);
    const prepare = Database.prototype.prepare;
    t.mock.method(Database.prototype, "prepare", function (this: Database.Database, sql: string) {
        if (this.name === join(target, "workspace.sqlite") && sql.startsWith("SELECT 1 FROM timers WHERE due_at")) {
            clock.mock.mockImplementation(() => now + 70000);
            throw new Error("target activation failed");
        }
        return prepare.call(this, sql);
    });
    let reloads = 0;
    const state = await startup.change(target, "open", { ...hooks(), reload: async () => {
        reloads++;
    } });
    assert.equal(state.status, "ready");
    assert.equal(state.error?.diagnostic, "target activation failed");
    assert.equal(session.getPath(), origin);
    assert.equal(reloads, 1);
    assert.deepEqual(notifications, [page.id]);
    closeWorkspace(openWorkspace(target));
    session.open(origin, "open");
    assert.deepEqual(notifications, [page.id]);
});

test("one workspace id can appear at two paths, and recent removals survive restarting", async t => {
    const { profile, origin, target } = fixture(t);
    const clone = folder();
    cpSync(join(origin, "workspace.sqlite"), join(clone, "workspace.sqlite"));
    cpSync(join(origin, "attachments"), join(clone, "attachments"), { recursive: true });
    await startup.change(clone, "open", hooks());
    const clonedPage = edits.create(workspaceHistory, "only in the copy");
    await startup.change(origin, "open", hooks());
    assert.throws(() => records.get(clonedPage.id));
    await startup.change(target, "open", hooks());
    await startup.change(clone, "open", hooks());
    assert.equal(records.get(clonedPage.id).title, "only in the copy");
    const [first, other, original] = startup.state.recentWorkspaces;
    assert.equal(first.id, original.id);
    assert.equal(first.path, clone);
    assert.equal(original.path, origin);
    await startup.removeRecent({ index: 1, openedAt: other.openedAt });
    assert.ok(existsSync(target));
    startup.close();
    startup.initialize(profile);
    assert.equal(startup.restore().status, "ready");
    assert.equal(session.getPath(), clone);
    assert.deepEqual(startup.state.recentWorkspaces.map(item => item.path), [clone, origin]);
    const parent = folder();
    await startup.returnToStartup(hooks());
    const created = await startup.create(parent, "Missing");
    assert.equal(created.status, "ready");
    const missing = join(parent, "Missing");
    await startup.change(clone, "open", hooks());
    renameSync(missing, missing + "-moved");
    const ref = startup.state.recentWorkspaces[1];
    assert.equal((await startup.change(ref.path, "open", hooks(), ref.id)).error?.kind, "workspace-folder-missing");
    assert.equal(startup.state.recentWorkspaces[1].path, missing);
});

test("closing preserves saved data and recents, then creates a separate workspace", async t => {
    const { origin, profile } = fixture(t);
    const original = session.getInfo();
    const page = edits.create(workspaceHistory, "original");
    assert.equal(history.state(workspaceHistory).canUndo, true);
    let savedId = "";
    let isolated = 0, reloaded = 0;
    const closeHooks = {
        save: async () => false,
        isolate: () => {
            isolated++;
        },
        reload: async () => {
            reloaded++;
        }
    };
    await startup.returnToStartup({ ...closeHooks, save: async () => true });
    assert.equal(session.getInfo().id, original.id);
    assert.equal(isolated, 0);
    assert.equal(reloaded, 0);
    const closed = await startup.returnToStartup({ ...closeHooks, save: async () => {
        savedId = edits.create(workspaceHistory, "saved while closing").id;
        return false;
    } });
    assert.equal(closed.status, "needs-workspace");
    assert.equal(closed.recentWorkspaces[0].id, original.id);
    assert.equal(session.ready(), false);
    assert.equal(isolated, 1);
    assert.equal(reloaded, 1);
    closeWorkspace(openWorkspace(origin, original.id));

    const parent = folder();
    writeFileSync(join(parent, "keep.txt"), "keep");
    const created = await startup.create(parent, "  Research  ");
    assert.equal(created.status, "ready");
    assert.equal(created.workspace.path, join(parent, "Research"));
    assert.notEqual(created.workspace.id, original.id);
    assert.throws(() => records.get(page.id));
    assert.equal(readFileSync(join(parent, "keep.txt"), "utf8"), "keep");

    await startup.returnToStartup(hooks());
    startup.close();
    startup.initialize(profile);
    assert.equal(startup.restore().status, "ready");
    assert.equal(session.getInfo().id, created.workspace.id);
    await startup.change(origin, "open", hooks(), original.id);
    assert.equal(records.get(page.id).title, "original");
    assert.equal(records.get(savedId).title, "saved while closing");
    assert.deepEqual(history.state(workspaceHistory), { canUndo: false, canRedo: false });
});

test("creating validates name, parent, nesting and existing targets before initialization", async t => {
    const { origin } = fixture(t);
    await assert.rejects(startup.create(origin, "New"), hasFailure("workspace-create-active"));
    await startup.returnToStartup(hooks());
    const parent = folder();
    const nested = join(origin, "nested");
    mkdirSync(nested);
    writeFileSync(join(parent, "file"), "keep");
    mkdirSync(join(parent, "directory"));
    const invalidNames = [" ", ".", "..", "nested/child", "nested\\child"];
    if (process.platform === "win32") invalidNames.push("NUL.txt", "Trailing.", "x:y");
    for (const name of invalidNames) assert.equal((await startup.create(parent, name)).error?.kind, "workspace-name-invalid");
    assert.equal((await startup.create("relative", "New")).error?.kind, "workspace-parent-absolute");
    assert.equal((await startup.create(join(parent, "absent"), "New")).error?.kind, "workspace-folder-missing");
    for (const location of [origin, nested]) {
        assert.equal((await startup.create(location, "New")).error?.kind, "workspace-create-nested");
        assert.equal(existsSync(join(location, "New")), false);
    }
    for (const name of ["file", "directory"]) assert.equal((await startup.create(parent, name)).error?.kind, "workspace-create-exists");
    assert.equal(readFileSync(join(parent, "file"), "utf8"), "keep");
    assert.deepEqual(readdirSync(join(parent, "directory")), []);
    assert.equal(session.ready(), false);
});

test("initialization failure cleans up only its own artifacts and reports a remaining path", async t => {
    fixture(t);
    await startup.returnToStartup(hooks());
    const parent = folder();
    const file = join(parent, "keep.txt");
    writeFileSync(file, "keep");
    const pragma = Database.prototype.pragma;
    t.mock.method(Database.prototype, "pragma", function (this: Database.Database, source: string, options?: Database.PragmaOptions) {
        if (source.startsWith("application_id =")) {
            if (this.name === join(parent, "Residual", "workspace.sqlite")) {
                writeFileSync(join(parent, "Residual", "keep.txt"), "added during initialization");
            }
            throw Object.assign(new Error("Simulated full disk"), { code: "SQLITE_FULL" });
        }
        return pragma.call(this, source, options);
    });
    assert.equal((await startup.create(parent, "Failed")).error?.kind, "disk-full");
    assert.equal(existsSync(join(parent, "Failed")), false);
    assert.equal(readFileSync(file, "utf8"), "keep");

    const remaining = (await startup.create(parent, "Residual")).error;
    assert.equal(remaining?.kind, "workspace-create-remains");
    assert.equal(remaining.path, join(parent, "Residual"));
    assert.deepEqual(readdirSync(remaining.path), ["keep.txt"]);
    assert.equal(readFileSync(join(remaining.path, "keep.txt"), "utf8"), "added during initialization");
});