import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test, type TestContext } from "node:test";
import Database from "better-sqlite3";
import * as startup from "../main/startup/startup";
import * as session from "../main/session";
import * as settings from "../main/settings/store";
import { createWorkspace, closeWorkspace } from "../main/storage/workspace";
import { createBackup } from "../main/workspace/createBackup";
import { writeUnsavedCopy } from "../main/workspace/unsaved";
import { fixture } from "./support/ipc";
import { createI18n, type Translate } from "../shared/i18n";
import { failureText } from "../shared/failure";
import { startupChannels } from "../shared/ipc";
import { activeWorkspace, observeDatabaseFailure } from "../main/workspaceState";
import { initializeRecovery, recoveryNotice, submitUnsaved, waitForRecovery } from "../main/workspace/recovery";

const folder = (): string => mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "workspace-correction-"));
const hooks = (): Parameters<typeof startup.change>[2] => ({ save: async () => false, isolate: () => {}, reload: async () => {} });

function workspaces(t: TestContext): { directories: string[]; ids: string[]; settingsPath: string } {
    const directories = [folder(), folder(), folder()];
    const entries = directories.map((path, index) => {
        const workspace = createWorkspace(path);
        closeWorkspace(workspace);
        return { ...workspace.info, openedAt: 10 - index };
    });
    const profile = folder();
    const settingsPath = join(profile, "settings.json");
    writeFileSync(settingsPath, JSON.stringify({ version: 1, recentWorkspaces: entries, startup: { openLastWorkspace: false } }));
    startup.initialize(profile);
    startup.restore();
    t.after(async () => {
        startup.close();
        await settings.flush(settings.get().settingsRevision);
    });
    return { directories, ids: entries.map(item => item.id), settingsPath };
}

test("retry opens the recent workspace that actually failed", async t => {
    const { directories, ids } = workspaces(t);
    const missing = directories[2] + "-moved";
    renameSync(directories[2], missing);
    const ipc = fixture(t);
    const state = await ipc.call<ReturnType<typeof startup.restore>>(startupChannels.openRecent, { index: 2, openedAt: 8 });
    assert.equal(state.attemptedPath, directories[2]);
    renameSync(missing, directories[2]);
    const retried = await ipc.call<ReturnType<typeof startup.restore>>(startupChannels.retry);
    assert.ok(retried.status === "ready");
    assert.equal(retried.workspace.id, ids[2]);
});

test("an initialized workspace retries opening with its original identity", async t => {
    const { directories } = workspaces(t);
    const ipc = fixture(t);
    const parent = folder(), newDirectory = join(parent, "New");
    const prepare = Database.prototype.prepare;
    const fault = t.mock.method(Database.prototype, "prepare", function (this: Database.Database, sql: string) {
        if (this.name === join(newDirectory, "workspace.sqlite") && sql.startsWith("SELECT 1 FROM timers WHERE due_at")) {
            throw new Error("first activation failed");
        }
        return prepare.call(this, sql);
    });
    const failed = await startup.create(parent, "New");
    assert.equal(failed.status, "needs-workspace");
    assert.equal(failed.attemptedPath, newDirectory);
    const initialized = failed.initializedWorkspace;
    assert.ok(initialized);
    fault.mock.restore();
    const created = await ipc.call<ReturnType<typeof startup.restore>>(startupChannels.retry);
    assert.ok(created.status === "ready");
    assert.deepEqual(created.workspace, initialized);
    startup.close();
    startup.restore();
    const moved = directories[2] + "-moved";
    renameSync(directories[2], moved);
    const missing = await ipc.call<ReturnType<typeof startup.restore>>(startupChannels.openRecent, { index: 3, openedAt: 8 });
    assert.equal(missing.error?.kind, "workspace-folder-missing");
    mkdirSync(directories[2]);
    closeWorkspace(createWorkspace(directories[2]));
    const replaced = await ipc.call<ReturnType<typeof startup.restore>>(startupChannels.retry);
    assert.equal(replaced.error?.kind, "workspace-changed");
    assert.equal(replaced.attemptedPath, directories[2]);
});

test("retry reloads application settings when no target could be read", async t => {
    const profile = folder(), path = join(profile, "settings.json");
    const workspace = createWorkspace(folder());
    closeWorkspace(workspace);
    writeFileSync(path, JSON.stringify({ version: 99 }));
    startup.initialize(profile);
    const ipc = fixture(t);
    t.after(async () => settings.flush(settings.get().settingsRevision));
    const initial = startup.restore();
    assert.equal(initial.error?.kind, "config-newer-version");
    assert.equal(initial.attemptedPath, undefined);
    writeFileSync(path, JSON.stringify({ version: 1, recentWorkspaces: [{ ...workspace.info, openedAt: 10 }] }));
    const result = await ipc.call<ReturnType<typeof startup.restore>>(startupChannels.retry);
    assert.ok(result.status === "ready");
    assert.equal(result.workspace.id, workspace.info.id);
});

test("the next ready-workspace operation drops stale errors and launch-page removal drops the matching error", async t => {
    const { directories } = workspaces(t);
    startup.choose(directories[0], "open");
    const failure = await startup.change(folder(), "open", hooks());
    assert.equal(failure.error?.kind, "workspace-not-workspace");
    const unchanged = await startup.change(directories[0], "open", hooks());
    assert.equal(unchanged.error, undefined);
    startup.close();
    startup.restore();
    const moved = directories[2] + "-missing";
    renameSync(directories[2], moved);
    const missing = await startup.change(directories[2], "open", hooks());
    assert.equal(missing.error?.kind, "workspace-folder-missing");
    const gone = await startup.removeRecent({ index: 2, openedAt: 8 });
    assert.equal(gone.attemptedPath, undefined);
    assert.equal(gone.error, undefined);
});

test("a failed activation is shown once on reload and retry still points to the target if reopening also fails", async t => {
    const { directories, ids } = workspaces(t);
    startup.choose(directories[0], "open");
    const prepare = Database.prototype.prepare;
    let failOrigin = false;
    const mock = t.mock.method(Database.prototype, "prepare", function (this: Database.Database, sql: string) {
        if (this.name === join(directories[1], "workspace.sqlite") && sql.startsWith("SELECT 1 FROM timers WHERE due_at")) {
            throw new Error("Activation failure");
        }
        if (failOrigin && this.name === join(directories[0], "workspace.sqlite")) throw new Error("Reopen failure");
        return prepare.call(this, sql);
    });
    let shown: ReturnType<typeof startup.readState> | undefined;
    await startup.change(directories[1], "open", { ...hooks(), reload: async () => {
        shown = startup.readState();
    } });
    assert.equal(shown?.status, "ready");
    assert.equal(shown.error?.diagnostic, "Activation failure");
    assert.equal(startup.readState().error, undefined);
    failOrigin = true;
    const missing = await startup.change(directories[1], "open", hooks());
    assert.ok(missing.status === "needs-workspace");
    assert.equal(missing.fallback?.error.diagnostic, "Reopen failure");
    assert.equal(missing.attemptedPath, directories[1]);
    mock.mock.restore();
    const result = startup.retry();
    assert.ok(result.status === "ready");
    assert.equal(result.workspace.id, ids[1]);
});

test("an error writing the recent list reaches the reloaded workspace once", async t => {
    const { directories, settingsPath } = workspaces(t);
    startup.choose(directories[0], "open");
    await settings.flush(settings.get().settingsRevision);
    unlinkSync(settingsPath);
    mkdirSync(settingsPath);
    try {
        let shown: ReturnType<typeof startup.readState> | undefined;
        await startup.change(directories[1], "open", { ...hooks(), reload: async () => {
            shown = startup.readState();
        } });
        assert.ok(shown?.status === "ready");
        assert.equal(shown.workspace.path, directories[1]);
        assert.equal(shown.error?.kind, "workspace-recents-not-saved");
        assert.equal(startup.readState().error, undefined);
    }
    finally {
        rmdirSync(settingsPath);
    }
});

for (const [zone, expected] of [["Asia/Shanghai", "2026-12-14 15-04-05"], ["America/New_York", "2026-12-14 02-04-05"]] as const) {
    test("backup, draft and recovery names use " + zone, async t => {
        workspaces(t);
        session.open(folder(), "create");
        settings.update({ appearance: { timeZone: zone } });
        t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T07:04:05Z") });
        const output = await createBackup(folder(), { appVersion: "test" });
        const copy = await writeUnsavedCopy(folder(), { pages: [] });
        assert.ok(basename(output).endsWith(" " + expected), output);
        assert.ok(basename(copy.text).startsWith("unsaved-" + expected + "-"), copy.text);
        initializeRecovery(folder(), "test", "test OS");
        observeDatabaseFailure(activeWorkspace(), new Database.SqliteError("test I/O error", "SQLITE_IOERR_READ"));
        const notice = recoveryNotice()!;
        assert.ok(basename(notice.report.path).startsWith("recovery-" + expected + "-"), notice.report.path);
        submitUnsaved(notice.id, { pages: [] });
        await waitForRecovery();
    });
}

test("insufficient space is translated with the corresponding human-readable sizes", () => {
    for (const language of ["en", "zh-CN"] as const) {
        const i18n = createI18n(language);
        const t: Translate = (key, options) => i18n.t(key, { ...options, lng: language });
        const cases = [[0, "0 B"], [999, "999 B"], [1000, "1 KB"], [1200000000, "1.2 GB"]] as const;
        for (const [needed, label] of cases) {
            assert.ok(failureText(t, { kind: "backup-space", needed, available: 3400000000 }, language).includes(label));
        }
        const mismatch = failureText(t, { kind: "backup-file-size", file: "file", expected: 1200000000, actual: 1200000001 }, language);
        assert.match(mismatch, /1200000000/);
        assert.match(mismatch, /1200000001/);
    }
});