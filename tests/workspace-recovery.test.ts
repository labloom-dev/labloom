import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { test, type TestContext } from "node:test";
import Database from "better-sqlite3";
import * as session from "../main/session";
import * as edits from "../main/knowledge/edits";
import * as records from "../main/knowledge/records";
import * as feed from "../main/feed/service";
import * as timers from "../main/knowledge/timers";
import * as attachments from "../main/attachments/service";
import * as workspaceSettings from "../main/workspaceSettings";
import { activeFault, observeDatabaseFailure } from "../main/workspaceState";
import { copyRecovery, initializeRecovery, recoveryNotice, recheckRecovery, submitUnsaved, waitForRecovery } from "../main/workspace/recovery";
import { pagesChannels } from "../shared/ipc";
import { payload } from "../shared/content/blocks";
import { sqliteFaultCode, toFailureInfo } from "../shared/failure";
import { fixture as ipcFixture } from "./support/ipc";
import { workspaceHistory } from "./support/history";
import { hasFailure } from "./failures";
import { denyFileCreation } from "./support/unwritable";

const folder = (): string => mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "database-fault-"));
function fixture(t: TestContext): ReturnType<typeof session.open> {
    initializeRecovery(folder(), "test", "test OS");
    const opened = session.open(folder(), "create");
    t.after(async () => {
        await waitForRecovery();
        session.close();
    });
    return opened;
}

test("extended SQLite diagnostics preserve the specific fault group", () => {
    for (const [code, kind] of [
        ["SQLITE_CORRUPT_VTAB", "workspace-corrupt"], ["SQLITE_NOTADB", "workspace-corrupt"],
        ["SQLITE_IOERR_READ", "database-io"], ["SQLITE_FULL", "disk-full"],
        ["SQLITE_READONLY_DBMOVED", "database-readonly"], ["SQLITE_CANTOPEN_ISDIR", "file-access-denied"]
    ] as const) {
        const error = new Database.SqliteError("SQLite diagnostic", code);
        assert.equal(toFailureInfo(error).kind, kind);
        assert.equal(sqliteFaultCode(error), code);
    }
    assert.equal(sqliteFaultCode(new Database.SqliteError("conflict", "SQLITE_CONSTRAINT_FOREIGNKEY")), undefined);
    assert.equal(sqliteFaultCode(Object.assign(new Error("file"), { code: "ENOSPC" })), undefined);
});

test("SQLITE_FULL rolls back the batch, preserves a verified database, and resumes after a write probe", async t => {
    const { database } = fixture(t);
    const page = edits.create(workspaceHistory, "title before failure");
    const original = records.get(page.id);
    const title = records.get(page.id).titleBlockId, child = randomUUID();
    const marker = "UNSAVED-CONTENT-MARKER";
    const edit = {
        pageId: page.id, batch: 1, pageChildren: [child],
        blocks: [
            { id: title, type: "title" as const, children: [], payload: payload("title", marker) },
            { id: child, type: "paragraph" as const, children: [], payload: payload("paragraph", "x".repeat(256 * 1024)) }
        ]
    };
    database.pragma("max_page_count = " + database.pragma("page_count", { simple: true }));
    assert.throws(() => edits.commitEdit(edit, workspaceHistory), error => toFailureInfo(error).kind === "disk-full");
    assert.equal(database.pragma("query_only", { simple: true }), 1);
    assert.equal(records.get(page.id).title, "title before failure");
    assert.deepEqual(records.get(page.id).children, original.children);
    assert.equal(database.inTransaction, false);
    assert.throws(() => edits.create(workspaceHistory, "blocked"), hasFailure("workspace-saving-stopped"));
    assert.throws(() => workspaceSettings.update({ feedKeywords: ["blocked"] }), hasFailure("workspace-saving-stopped"));
    assert.throws(() => timers.set(page.id, "schedule_start", 0, true), hasFailure("workspace-saving-stopped"));
    await assert.rejects(feed.refresh(), hasFailure("workspace-saving-stopped"));
    await assert.rejects(attachments.downloadFile("https://example.org/no-request"), hasFailure("workspace-saving-stopped"));
    const notice = recoveryNotice()!;
    assert.equal(notice.reason.kind, "disk-full");
    submitUnsaved(notice.id, { pages: [{ id: page.id, title: marker, properties: [], body: [], batches: [edit], input: [] }] });
    await waitForRecovery();
    const { materials } = recoveryNotice()!.report;
    for (const item of Object.values(materials)) assert.equal(item.status, "saved");
    assert.equal(materials.database.verified, true);
    assert.doesNotMatch(readFileSync(materials.diagnosis.paths![0], "utf8"), new RegExp(marker));
    assert.match(readFileSync(materials.draft.paths![1], "utf8"), new RegExp(marker));
    await assert.rejects(recheckRecovery(), error => toFailureInfo(error).kind === "disk-full");
    assert.equal(database.pragma("query_only", { simple: true }), 1);
    database.pragma("max_page_count = 100000");
    await recheckRecovery();
    assert.equal(activeFault(), undefined);
    assert.equal(database.pragma("query_only", { simple: true }), 0);
    assert.equal(edits.commitEdit(edit, workspaceHistory).status, "saved");
    assert.equal(records.get(page.id).title, marker);
    assert.deepEqual(database.pragma("integrity_check"), [{ integrity_check: "ok" }]);
});

test("a read error starts one recovery, raw files are marked unverified, and material copies can be retried", async t => {
    const { database } = fixture(t);
    const created = edits.create(workspaceHistory, "Existing");
    const ipc = ipcFixture();
    t.after(() => ipc.contents.emit("destroyed"));
    const statement = records.statement("SELECT id, kind, title_block_id AS titleBlockId FROM pages WHERE id = ?");
    const get = statement.get.bind(statement);
    let injected = true;
    t.mock.method(statement, "get", (...args: unknown[]) => {
        if (injected) {
            injected = false;
            throw new Database.SqliteError("read interrupted", "SQLITE_IOERR_READ");
        }
        return get(...args);
    });
    t.mock.method(database, "backup", async () => {
        throw new Database.SqliteError("could not capture verified database", "SQLITE_CORRUPT");
    });
    const reply = await ipc.invoke(pagesChannels.get, created.id);
    assert.equal(reply.ok, false);
    if (reply.ok) assert.fail();
    assert.equal(reply.failure.kind, "database-io");
    const fault = activeFault()!;
    const initial = recoveryNotice()!;
    const second = new Database.SqliteError("second fault", "SQLITE_FULL");
    observeDatabaseFailure(fault.workspace, second);
    assert.equal(recoveryNotice()?.id, initial.id);
    submitUnsaved(initial.id, { pages: [] });
    await waitForRecovery();
    const db = recoveryNotice()!.report.materials.database;
    assert.equal(db.status, "saved");
    assert.equal(db.verified, false);
    assert.deepEqual(readFileSync(db.paths![0]), readFileSync(database.name));
    const location = folder(), file = join(location, "not-a-directory");
    writeFileSync(file, "");
    const restore = process.getuid?.() === 0 ? undefined : denyFileCreation(location);
    const failed = await copyRecovery(restore ? location : file).finally(() => restore?.());
    assert.ok(Object.values(failed.materials).every(item => item.status === "failed"));
    const retried = await copyRecovery(folder());
    assert.ok(Object.values(retried.materials).every(item => item.status === "saved"));
    assert.equal(retried.materials.database.verified, false);
    assert.equal(records.get(created.id).title, "Existing");
    assert.ok(activeFault());
});