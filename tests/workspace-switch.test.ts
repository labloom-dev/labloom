import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import Database from "better-sqlite3";
import * as startup from "../main/startup/startup";
import * as session from "../main/session";
import * as settings from "../main/settings/store";
import * as edits from "../main/knowledge/edits";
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
        assert.equal((await startup.change(candidates[1], "create", hooks())).error?.kind, "workspace-folder-not-empty");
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

test("new workspace checks write permission before asking the current editor to save", { skip: process.getuid?.() === 0 }, async t => {
    const { origin } = fixture(t);
    const denied = folder();
    const restore = denyFileCreation(denied);
    try {
        const state = await startup.change(denied, "create", {
            ...hooks(), save: async () => assert.fail("The editor should not be asked to save for an unwritable target")
        });
        assert.equal(state.error?.kind, "file-access-denied");
        assert.deepEqual(readdirSync(denied), []);
        assert.equal(session.getPath(), origin);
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
    const missing = folder();
    await startup.change(missing, "create", hooks());
    await startup.change(clone, "open", hooks());
    renameSync(missing, missing + "-moved");
    const ref = startup.state.recentWorkspaces[1];
    assert.equal((await startup.change(ref.path, "open", hooks(), ref.id)).error?.kind, "workspace-folder-missing");
    assert.equal(startup.state.recentWorkspaces[1].path, missing);
});