import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import Database from "better-sqlite3";
import * as session from "../main/session";
import * as settings from "../main/workspaceSettings";
import * as startup from "../main/startup/startup";
import * as edits from "../main/knowledge/edits";
import * as records from "../main/knowledge/records";
import * as timers from "../main/knowledge/timers";
import { readRepeat, saveRepeat } from "../main/knowledge/repeat";
import { baselineVersion } from "../main/storage/migrations/generated";
import { closeWorkspace } from "../main/storage/workspace";
import { backupDatabaseName, backupManifestName, createBackup } from "../main/workspace/createBackup";
import { inspectBackup, looksLikeBackup, prepareBackup } from "../main/workspace/restoreBackup";
import { parseBackup } from "../main/startup/ipc";
import { createI18n, type Translate } from "../shared/i18n";
import { failureText, toFailureInfo } from "../shared/failure";
import { type WorkspaceBackup } from "../shared/workspace/backup";
import { pageHistory, workspaceHistory } from "./support/history";
import { feedServices } from "./support/session";
import { payload } from "../shared/content/blocks";
import { hasFailure } from "./failures";

const folder = (): string => mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "backup-restore-"));

test("a version 1 workspace and complete backup migrate plans, notification state and background rules once", async t => {
    let now = 1800000000;
    const origin = folder(), oldBackup = folder(), upgraded = folder();
    const options = {
        timeZone: () => "UTC", clock: () => now * 1000,
        loadFeed: async (request: { url: string }) => ({ title: "Subscription", url: request.url, entries: [], etag: null, lastModified: null })
    };
    const { info } = session.open(origin, "create", options);
    t.after(() => session.close());
    const page = edits.create(workspaceHistory, "Legacy reminders", { schedule_start: now + 3600 });
    const repeated = edits.create(workspaceHistory, "Recurring", { schedule_start: now + 7200 });
    saveRepeat(repeated.id, "schedule_start", { version: null, settings: { every: "1", unit: "day", weekdays: [], end: { kind: "never" } } }, pageHistory(repeated.id));
    const rule = readRepeat(repeated.id, "schedule_start");
    const feed = await feedServices().saveSource({ name: "Subscription", url: "https://example.org/feed", intervalMinutes: 60 });
    const background = session.getNative().prepare("SELECT page_id,attr_id,due_at FROM timers ORDER BY attr_id").all();
    assert.equal(background.length, 2);
    session.close();

    const file = join(origin, "workspace.sqlite");
    const versionOne = new Database(file, { fileMustExist: true });
    // The exact timers table and index shipped with format 1.
    versionOne.exec(`CREATE TEMP TABLE background AS SELECT page_id,attr_id,lead_seconds,due_at FROM timers;
        DROP TABLE feed_schedule;
        DROP TABLE notifications;
        DROP TABLE timers;
        CREATE TABLE \`timers\` (
	\`page_id\` text NOT NULL,
	\`attr_id\` text NOT NULL,
	\`lead_seconds\` integer DEFAULT 0 NOT NULL,
	\`due_at\` integer,
	\`fired_at\` integer,
	\`seen\` integer DEFAULT false NOT NULL,
	PRIMARY KEY(\`page_id\`, \`attr_id\`, \`lead_seconds\`),
	FOREIGN KEY (\`page_id\`,\`attr_id\`) REFERENCES \`page_attrs\`(\`page_id\`,\`attr_id\`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "timers_lead_seconds" CHECK("timers"."lead_seconds" >= 0),
	CONSTRAINT "timers_seen" CHECK("timers"."seen" IN (0, 1))
);
        CREATE INDEX \`timers_due\` ON \`timers\` (\`due_at\`);
        INSERT INTO timers(page_id,attr_id,lead_seconds,due_at) SELECT * FROM background;
        DROP TABLE background;
        PRAGMA user_version=1;`);
    const legacy = versionOne.prepare("INSERT INTO timers VALUES (?,'schedule_start',?,?,?,?)");
    legacy.run(page.id, 0, now + 3600, null, 0);
    legacy.run(page.id, 600, null, now - 120, 1);
    legacy.run(page.id, 1200, null, now - 60, 0);
    versionOne.close();
    const beforePrepare = hash(file), pendingWorkspace = session.prepare(origin, "open", info.id);
    assert.equal(pendingWorkspace.action, "open");
    closeWorkspace(pendingWorkspace.workspace);
    assert.equal(hash(file), beforePrepare);

    const active = folder(), invalid = folder();
    const invalidFile = join(invalid, "workspace.sqlite");
    mkdirSync(join(invalid, "attachments"));
    cpSync(file, invalidFile);
    const broken = new Database(invalidFile, { fileMustExist: true });
    broken.pragma("foreign_keys = OFF");
    broken.exec("INSERT INTO timers(page_id,attr_id,due_at) VALUES ('missing','schedule_start',1)");
    broken.close();
    const beforeFailure = hash(invalidFile);
    session.open(active, "create", options);
    assert.throws(() => session.open(invalid, "open", options), /FOREIGN KEY constraint failed/);
    assert.equal(session.getPath(), active);
    assert.equal(hash(invalidFile), beforeFailure);
    session.close();

    const oldSnapshot = join(oldBackup, backupDatabaseName);
    mkdirSync(join(oldBackup, "attachments"));
    cpSync(file, oldSnapshot);
    const oldDigest = hash(oldSnapshot);
    const manifest: WorkspaceBackup = {
        type: "labloom-workspace-backup", formatVersion: 1, databaseVersion: 1, appVersion: "legacy",
        workspace: { id: info.id, name: info.name }, createdAt: new Date().toISOString(), timeZone: "UTC",
        database: { size: readFileSync(oldSnapshot).length, sha256: oldDigest }, attachments: [], linkedPapers: 0
    };
    writeFileSync(join(oldBackup, backupManifestName), JSON.stringify(manifest));
    const signal = new AbortController().signal;
    await prepareBackup(await inspectBackup(oldBackup, parseBackup, signal), upgraded, { signal });
    assert.equal(hash(join(upgraded, "workspace.sqlite")), oldDigest);
    const open = (path: string): void => {
        session.open(path, "open", options, info.id);
    };
    for (const path of [origin, upgraded]) {
        open(path);
        const sql = session.getNative();
        assert.equal(sql.pragma("user_version", { simple: true }), baselineVersion);
        assert.deepEqual(sql.pragma("foreign_key_check"), []);
        assert.deepEqual(sql.prepare("SELECT page_id,attr_id,due_at FROM timers WHERE attr_id IN ('feed_refresh','repeat_rule') ORDER BY attr_id").all(), background);
        assert.deepEqual(readRepeat(repeated.id, "schedule_start").rule, rule.rule);
        assert.equal(records.header(feed).kind, "feed");
        assert.deepEqual(timers.notices().map(notice => [notice.leadSeconds, notice.seen, notice.attrValue, notice.dueAt]),
            [[1200, false, now + 3600, null], [600, true, now + 3600, null]]);
        assert.equal(timers.nextReminderDue(), now + 3600);
        await timers.check("reminders");
        assert.equal(timers.notices().length, 2);
        session.close();
    }
    assert.equal(hash(oldSnapshot), oldDigest);

    open(upgraded);
    const pending = timers.settings(page.id), previous = timers.notices();
    const backup = await createBackup(folder(), { appVersion: "test" });
    const restored = folder(), checked = await inspectBackup(backup, parseBackup, signal);
    assert.equal(checked.manifest.databaseVersion, baselineVersion);
    await prepareBackup(checked, restored, { signal });
    open(restored);
    assert.deepEqual(timers.settings(page.id), pending);
    assert.deepEqual(timers.notices(), previous);
    now += 3600;
    await timers.check("reminders");
    assert.equal(timers.notices().length, 3);
    open(restored);
    await timers.check("reminders");
    assert.equal(timers.notices().length, 3);
});

test("prepared and reopened workspaces preserve inline and display formula source", async t => {
    const origin = folder(), prepared = folder(), source = String.raw`  \alpha{中}\$\%  `;
    startup.initialize(folder());
    startup.restore();
    assert.equal(startup.choose(origin, "create").status, "ready");
    t.after(() => startup.close());
    const page = edits.create(workspaceHistory, "Math");
    const paragraph = page.children[0], formula = randomUUID();
    const inline = [{ type: "formula", attrs: { source } }] as const;
    const display = payload("formula", `\n${source}\n`);
    assert.equal(edits.commitEdit({ pageId: page.id, batch: 1, pageChildren: [paragraph, formula], blocks: [
        { id: paragraph, type: "paragraph", children: [], payload: { ...payload("paragraph"), inline: [...inline] } },
        { id: formula, type: "formula", children: [], payload: display }
    ] }, workspaceHistory).status, "saved");
    const backup = await createBackup(folder(), { appVersion: "test" });
    const signal = new AbortController().signal;
    await prepareBackup(await inspectBackup(backup, parseBackup, signal), prepared, { signal, currentPath: origin });
    startup.close();
    startup.initialize(folder());
    startup.restore();
    assert.equal(startup.choose(prepared, "open").status, "ready");
    const restored = records.get(page.id);
    assert.deepEqual(restored.blocks[paragraph].payload.inline, inline);
    assert.deepEqual(restored.blocks[formula].payload, display);
});
const hash = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex");
function fingerprints(path: string): Record<string, string> {
    const files = readdirSync(path, { recursive: true, withFileTypes: true }).filter(item => item.isFile());
    return Object.fromEntries(files.map(file => {
        const path = join(file.parentPath, file.name);
        return [path, hash(path)];
    }));
}
async function fixture(t: TestContext): Promise<{ origin: string; backup: string; page: string; id: string }> {
    const origin = folder();
    startup.initialize(folder());
    startup.restore();
    assert.equal(startup.choose(origin, "create").status, "ready");
    t.after(() => startup.close());
    const first = edits.create(workspaceHistory, "Backup page", { schedule_start: Math.floor(Date.now() / 1000) + 600 });
    const second = edits.create(workspaceHistory, "Shared page");
    timers.set(first.id, "schedule_start", 0, true);
    const recycled = edits.create(workspaceHistory, "Recycled");
    const trash = edits.trash([recycled.id], workspaceHistory);
    if (trash.status === "confirmation") edits.trash([recycled.id], workspaceHistory, trash.preview.token);
    const id = randomUUID(), block = randomUUID();
    writeFileSync(join(origin, "attachments", "asset.txt"), "backed up");
    session.getNative().prepare("INSERT INTO attachments VALUES (?,?,?,?,?)").run(id, "asset.txt", "asset.txt", "text/plain", 9);
    for (const page of [first, second]) edits.commitEdit({
        pageId: page.id, batch: 1, pageChildren: [block],
        blocks: [{ id: block, type: "file", children: [], payload: { ...payload("file"), media: { fileId: id } } }]
    }, workspaceHistory);
    edits.create(workspaceHistory, "Link only", { paper_url: "https://example.org/paper" }, undefined, "paper");
    settings.saveTabs({ groups: [], layout: { type: "group", groupId: "origin" }, focusedGroupId: "origin" },
        { expandedGroups: ["overview"], recentPages: [{ id: first.id, openedAt: 100 }] });
    settings.update({ feedKeywords: ["in backup"] });
    const backup = await createBackup(folder(), { appVersion: "test" });
    return { origin, backup, page: first.id, id: session.getInfo().id };
}

test("verified preparation preserves the SQLite bytes and only opens the copied workspace on request", async t => {
    const { origin, backup, page, id } = await fixture(t);
    const before = fingerprints(backup), current = fingerprints(origin);
    const prepared = folder();
    const signal = new AbortController().signal;
    assert.equal(await looksLikeBackup(backup), true);
    const checked = await inspectBackup(backup, parseBackup, signal);
    assert.equal(checked.manifest.linkedPapers, 1);
    const result = await prepareBackup(checked, prepared, { signal, currentPath: origin });
    assert.equal(result.pages, 4);
    assert.equal(result.attachments, 1);
    assert.equal(hash(join(prepared, "workspace.sqlite")), checked.manifest.database.sha256);
    assert.equal(hash(join(prepared, "attachments", "asset.txt")), checked.manifest.attachments[0].sha256);
    assert.deepEqual(fingerprints(backup), before);
    assert.deepEqual(fingerprints(origin), current);
    assert.equal(session.getPath(), origin);
    // Cancel at confirmation: the prepared folder is available to ordinary Open Workspace.
    startup.close();
    startup.initialize(folder());
    startup.restore();
    assert.equal(startup.choose(prepared, "open").status, "ready");
    assert.equal(session.getInfo().id, id);
    assert.equal(settings.loadTabs()?.focusedGroupId, "origin");
    assert.deepEqual(settings.loadNavigation().recentPages.map(entry => entry.id), [page]);
    assert.deepEqual(settings.get().feedKeywords, ["in backup"]);
});

test("backup preflight and restore leave the source and target workspace untouched when inputs are invalid", async t => {
    const { origin, backup } = await fixture(t);
    const current = fingerprints(origin);
    const signal = new AbortController().signal;
    const cases: { expected: Parameters<typeof hasFailure>[0]; alter: (root: string, manifest: WorkspaceBackup) => void }[] = [
        { expected: "backup-file-changed", alter(root) {
            const filename = join(root, "attachments", "asset.txt"), bytes = readFileSync(filename);
            bytes[0] ^= 1;
            writeFileSync(filename, bytes);
        } },
        { expected: "file-missing", alter(root) {
            unlinkSync(join(root, "attachments", "asset.txt"));
        } },
        { expected: "backup-file-extra", alter(root) {
            writeFileSync(join(root, "attachments", "extra.txt"), "extra");
        } },
        { expected: "backup-file-invalid", alter(_root, manifest) {
            manifest.attachments[0].name = "../asset.txt";
        } },
        { expected: "backup-file-invalid", alter(_root, manifest) {
            manifest.attachments[0].name = join(origin, "attachments", "asset.txt");
        } },
        { expected: "backup-file-invalid", alter(_root, manifest) {
            manifest.attachments.push({ ...manifest.attachments[0], name: "ASSET.txt" });
        } },
        { expected: "workspace-format-newer", alter(_root, manifest) {
            manifest.databaseVersion += 1;
        } },
        { expected: "backup-database-mismatch", alter(root, manifest) {
            renameSync(join(root, "attachments", "asset.txt"), join(root, "attachments", "alias.txt"));
            manifest.attachments[0].name = "alias.txt";
        } }
    ];
    for (const { expected, alter } of cases) {
        const copy = folder(), target = folder();
        cpSync(backup, copy, { recursive: true });
        const manifestPath = join(copy, backupManifestName);
        const manifest: WorkspaceBackup = JSON.parse(readFileSync(manifestPath, "utf8"));
        alter(copy, manifest);
        writeFileSync(manifestPath, JSON.stringify(manifest));
        const before = fingerprints(copy);
        await assert.rejects(async () => {
            const checked = await inspectBackup(copy, parseBackup, signal);
            await prepareBackup(checked, target, { signal, currentPath: origin });
        }, hasFailure(expected));
        assert.deepEqual(readdirSync(target), []);
        assert.deepEqual(fingerprints(copy), before);
        assert.deepEqual(fingerprints(origin), current);
    }
    const existing = folder();
    writeFileSync(join(existing, "keep.txt"), "keep");
    const checked = await inspectBackup(backup, parseBackup, signal);
    await assert.rejects(prepareBackup(checked, existing, { signal }), hasFailure("workspace-folder-not-empty"));
    assert.deepEqual(readdirSync(existing), ["keep.txt"]);
    const inside = join(backup, "inside");
    mkdirSync(inside);
    await assert.rejects(prepareBackup(checked, inside, { signal }), hasFailure("backup-location-inside"));
    assert.deepEqual(fingerprints(origin), current);
});

test("opening a workspace or backup reports its incompatible format in both languages without changing the source", async t => {
    const { origin, backup } = await fixture(t);
    session.close();
    for (const { version, sql, kind, zh, en } of [
        { version: 103, sql: "", kind: "workspace-format-newer", zh: "格式 103，当前支持格式 3", en: "format 103, currently supported format 3" },
        { version: 0, sql: "", kind: "workspace-format-unsupported", zh: "格式 0，当前支持格式 3", en: "format 0, currently supported format 3" },
        { version: baselineVersion, sql: "DROP INDEX page_attrs_by_value;", kind: "workspace-format-schema",
            zh: "数据库结构与格式 3 不符", en: "database schema does not match format 3" }
    ] as const) {
        const workspace = folder(), source = folder(), destination = folder();
        cpSync(origin, workspace, { recursive: true });
        cpSync(backup, source, { recursive: true });
        const manifestPath = join(source, backupManifestName);
        const manifest: WorkspaceBackup = JSON.parse(readFileSync(manifestPath, "utf8"));
        manifest.databaseVersion = version;
        for (const file of [join(workspace, "workspace.sqlite"), join(source, backupDatabaseName)]) {
            const db = new Database(file);
            db.exec(sql + "PRAGMA user_version=" + version);
            db.close();
        }
        const backupFile = join(source, backupDatabaseName);
        manifest.database = { size: statSync(backupFile).size, sha256: hash(backupFile) };
        writeFileSync(manifestPath, JSON.stringify(manifest));
        const workspaceFile = join(workspace, "workspace.sqlite");
        const before = [hash(workspaceFile), fingerprints(source)];
        const check = (error: unknown): boolean => {
            const failure = toFailureInfo(error);
            assert.equal(failure.kind, kind);
            assert.deepEqual(failure, { kind, version, supported: baselineVersion });
            for (const language of ["zh-CN", "en"] as const) {
                const locale = createI18n(language), t: Translate = (key, args) => locale.t(key, args);
                assert.ok(failureText(t, failure, language).includes(language === "en" ? en : zh));
            }
            return true;
        };
        assert.throws(() => session.prepare(workspace, "open"), check);
        const signal = new AbortController().signal;
        await assert.rejects(async () => {
            const checked = await inspectBackup(source, parseBackup, signal);
            await prepareBackup(checked, destination, { signal });
        }, check);
        assert.deepEqual([hash(workspaceFile), fingerprints(source)], before);
        assert.deepEqual(readdirSync(destination), []);
    }
});

test("backup preflight does not follow a linked attachments directory", async t => {
    const { origin, backup } = await fixture(t);
    const linked = folder();
    for (const name of [backupManifestName, backupDatabaseName]) cpSync(join(backup, name), join(linked, name));
    symlinkSync(join(origin, "attachments"), join(linked, "attachments"), process.platform === "win32" ? "junction" : "dir");
    await assert.rejects(inspectBackup(linked, parseBackup, new AbortController().signal), hasFailure("backup-file-invalid"));
});

test("cancelling during preparation leaves no workspace and preserves the original backup", async t => {
    const { backup } = await fixture(t);
    const before = fingerprints(backup), target = folder();
    const controller = new AbortController(), { signal } = controller;
    const checked = await inspectBackup(backup, parseBackup, signal);
    await assert.rejects(prepareBackup(checked, target, { signal, report: progress => {
        if (progress.stage === "copy" && progress.bytes > 0) controller.abort();
    } }));
    assert.equal(existsSync(join(target, "workspace.sqlite")), false);
    assert.deepEqual(readdirSync(target), []);
    assert.deepEqual(fingerprints(backup), before);
});

test("format 2 retains scheduled deadlines and upgrades manual subscriptions with a disabled 60 minute interval", async t => {
    const root = folder(), now = Date.UTC(2026, 10, 15, 14);
    const options = { clock: () => now, loadFeed: async ({ url }: { url: string }) => ({ title: "News", url, entries: [], etag: null, lastModified: null }) };
    session.open(root, "create", options);
    t.after(() => session.close());
    const service = feedServices();
    const manual = await service.saveSource({ name: "Manual", url: "https://example.org/manual", autoRefresh: false });
    const active = await service.saveSource({ name: "Auto", url: "https://example.org/auto", intervalMinutes: 85 });
    session.close();
    const db = new Database(join(root, "workspace.sqlite"), { fileMustExist: true });
    db.exec("DROP TABLE feed_schedule; PRAGMA user_version=2");
    db.prepare("UPDATE page_attrs SET value=NULL WHERE page_id=? AND attr_id='feed_refresh'").run(manual);
    db.close();
    for (let round = 0; round < 2; round++) {
        session.open(root, "open", options);
        const rows = service.getState({}).sources;
        const off = rows.find(row => row.id === manual)!, on = rows.find(row => row.id === active)!;
        assert.deepEqual([off.autoRefresh, off.intervalMinutes, off.nextRefresh], [false, 60, null]);
        assert.deepEqual([on.autoRefresh, on.intervalMinutes, on.nextRefresh], [true, 85, now + 85 * 60000]);
        assert.equal(session.getNative().pragma("user_version", { simple: true }), baselineVersion);
        session.close();
    }
});