import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { open as openFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import Database from "better-sqlite3";
import { backupDatabaseName, backupManifestName, createBackup } from "../main/workspace/createBackup";
import { attachmentPath } from "../main/storage/files";
import * as session from "../main/session";
import * as edits from "../main/knowledge/edits";
import * as purge from "../main/knowledge/purge";
import * as records from "../main/knowledge/records";
import * as attachments from "../main/attachments/service";
import { type WorkspaceBackup } from "../shared/workspace/backup";
import { payload } from "../shared/content/blocks";
import { randomUUID } from "node:crypto";
import { workspaceHistory } from "./support/history";
import { hasFailure } from "./failures";
import { denyFileCreation } from "./support/unwritable";
import { workspaceSpace } from "../main/workspace/space";
import { queueOperation, list } from "../main/operations";
import { toFailureInfo } from "../shared/failure";

const folder = (): string => mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "backup-"));
function makeAttachment(name: string, data: string, trackedSize = Buffer.byteLength(data)): string {
    const id = randomUUID(), path = attachmentPath(session.getPath(), name);
    writeFileSync(path, data);
    session.getNative().prepare("INSERT INTO attachments VALUES (?,?,?,?,?)").run(id, name, name, "text/plain", trackedSize);
    return id;
}
function useAttachment(name: string, value: string): { page: string; id: string } {
    const page = edits.create(workspaceHistory, name);
    const id = makeAttachment(name + ".txt", value);
    const block = randomUUID();
    edits.commitEdit({
        pageId: page.id, batch: 1, pageChildren: [block],
        blocks: [{ id: block, type: "file", children: [], payload: { ...payload("file"), media: { fileId: id } } }]
    }, workspaceHistory);
    return { page: page.id, id };
}
function manifest(path: string): WorkspaceBackup {
    return JSON.parse(readFileSync(join(path, backupManifestName), "utf8"));
}

test("a snapshot retains attachment rows and bytes even after pages change and are purged", async t => {
    const origin = folder(), destination = folder();
    const current = session.open(origin, "create");
    t.after(() => session.close());
    const { page, id } = useAttachment("DeleteMe", "during-copy");
    const editable = edits.create(workspaceHistory, "before");
    const titleBlock = records.get(editable.id).titleBlockId;
    let changed = false;
    const result = await createBackup(destination, { appVersion: "test", report: progress => {
        if (changed || progress.stage !== "copy") return;
        changed = true;
        edits.commitEdit({ pageId: editable.id, batch: 1, blocks: [{ id: titleBlock, type: "title", children: [], payload: payload("title", "after") }] }, workspaceHistory);
        edits.create(workspaceHistory, "new while copying");
        const removal = edits.trash([page], workspaceHistory);
        if (removal.status === "confirmation") edits.trash([page], workspaceHistory, removal.preview.token);
        const deletion = purge.purge([page]);
        if (deletion.status === "confirmation") assert.equal(purge.purge([page], deletion.token).status, "deleted");
        assert.ok(attachments.storedAttachment(id));
    } });
    assert.equal(changed, true);
    const listing = manifest(result);
    assert.equal(listing.workspace.id, current.info.id);
    assert.equal(listing.attachments.length, 1);
    assert.equal(readFileSync(join(result, "attachments", "DeleteMe.txt"), "utf8"), "during-copy");
    const db = new Database(join(result, backupDatabaseName), { readonly: true, fileMustExist: true });
    try {
        assert.equal(db.prepare("SELECT count(*) FROM attachments").pluck().get(), 1);
        assert.equal(db.prepare("SELECT count(*) FROM pages").pluck().get(), 2);
        assert.match(db.prepare("SELECT content FROM blocks WHERE id=?").pluck().get(titleBlock) as string, /before/);
    }
    finally {
        db.close();
    }
    attachments.withFileCleanup(current.db, origin, collect => collect([]));
    assert.equal(attachments.storedAttachment(id), undefined);
    assert.equal(records.get(editable.id).title, "after");
});

test("missing and wrong-sized files are reported together, including the pages that refer to them", async t => {
    const origin = folder(), destination = folder();
    session.open(origin, "create");
    t.after(() => session.close());
    const a = useAttachment("Missing", "missing");
    const b = useAttachment("WrongSize", "wrong size");
    unlinkSync(attachmentPath(origin, "Missing.txt"));
    writeFileSync(attachmentPath(origin, "WrongSize.txt"), "less");
    await assert.rejects(createBackup(destination, { appVersion: "test" }), (error: { failure?: { kind: string; files: unknown[] } }) => {
        assert.equal(error.failure?.kind, "backup-attachments-missing");
        assert.deepEqual(error.failure?.files, [
            { name: "Missing.txt", pages: [{ id: a.page, title: "Missing" }] },
            { name: "WrongSize.txt", pages: [{ id: b.page, title: "WrongSize" }] }
        ]);
        return true;
    });
    assert.deepEqual(readdirSync(destination), []);
});

test("low disk space, in-workspace destinations, cancellations, and changed copies leave no manifest", async t => {
    const origin = folder(), destination = folder();
    session.open(origin, "create");
    t.after(() => session.close());
    const id = makeAttachment("Big.txt", "one", 2 ** 52);
    await assert.rejects(createBackup(destination, { appVersion: "test" }), hasFailure("backup-space"));
    session.getNative().prepare("UPDATE attachments SET size=3 WHERE id=?").run(id);
    await assert.rejects(createBackup(join(origin, "attachments"), { appVersion: "test" }), hasFailure("backup-location-inside"));
    const controller = new AbortController();
    await assert.rejects(createBackup(destination, { appVersion: "test", signal: controller.signal, report: progress => {
        if (progress.stage === "copy" && progress.bytes === progress.total) controller.abort();
    } }));
    assert.deepEqual(readdirSync(destination), []);
    await assert.rejects(createBackup(destination, { appVersion: "test", report: progress => {
        if (progress.stage === "verify") writeFileSync(join(destination, readdirSync(destination)[0], "attachments", "Big.txt"), "two");
    } }), hasFailure("backup-file-changed"));
    assert.deepEqual(readdirSync(destination), []);
    assert.ok(edits.create(workspaceHistory, "still usable").id);
});

test("a backup location without write permission is left empty", { skip: process.getuid?.() === 0 }, async t => {
    const origin = folder(), denied = folder();
    const current = session.open(origin, "create");
    t.after(() => session.close());
    const restore = denyFileCreation(denied);
    try {
        await assert.rejects(createBackup(denied, { appVersion: "test" }), error => toFailureInfo(error).kind === "file-access-denied");
        assert.deepEqual(readdirSync(denied), []);
        assert.equal(session.getInfo().id, current.info.id);
    }
    finally {
        restore();
    }
});

test("ten thousand small attachments can be backed up while another page saves", { timeout: 600000 }, async t => {
    const origin = folder(), destination = folder();
    session.open(origin, "create");
    t.after(() => session.close());
    const add = session.getNative().prepare("INSERT INTO attachments VALUES (?,?,?,?,?)");
    for (let start = 0; start < 10000; start += 100) {
        const files = Array.from({ length: 100 }, (_, offset) => "small-" + (start + offset) + ".txt");
        await Promise.all(files.map(async name => {
            const file = await openFile(attachmentPath(origin, name), "wx");
            try {
                await file.writeFile(name);
            }
            finally {
                await file.close();
            }
        }));
        session.getNative().transaction(() => {
            for (const name of files) add.run(randomUUID(), name, name, "text/plain", name.length);
        })();
    }
    let edit = "";
    const result = await createBackup(destination, { appVersion: "test", report: progress => {
        if (!edit && progress.stage === "copy") edit = edits.create(workspaceHistory, "during a large backup").id;
    } });
    assert.equal(manifest(result).attachments.length, 10000);
    assert.equal(records.get(edit).title, "during a large backup");
});

test("workspace space reads database sidecars, existing attachments, missing files, and link-only papers", async t => {
    const origin = folder();
    session.open(origin, "create");
    t.after(() => session.close());
    useAttachment("Existing", "現");
    useAttachment("Missing", "gone");
    unlinkSync(attachmentPath(origin, "Missing.txt"));
    edits.createPage("paper", "Link only", { paper_url: "https://example.invalid/paper" });
    const database = ["workspace.sqlite", "workspace.sqlite-wal", "workspace.sqlite-shm"].reduce((size, name) => {
        const path = join(origin, name);
        return size + (existsSync(path) ? statSync(path).size : 0);
    }, 0);
    assert.deepEqual(await workspaceSpace(), { database, attachments: 1, bytes: 3, missing: 1, linkedPapers: 1 });
});

test("a backup can no longer be cancelled once its manifest is being written", async t => {
    const origin = folder(), destination = folder();
    session.open(origin, "create");
    t.after(() => session.close());
    const operation = queueOperation("backup", "Backup");
    operation.start();
    const result = await createBackup(destination, { appVersion: "test", signal: operation.signal, writing() {
        operation.writing();
        operation.cancel();
        assert.equal(operation.signal.aborted, false);
        assert.equal(list()[0].status, "writing");
    } });
    operation.complete();
    assert.equal(list()[0].status, "completed");
    assert.ok(existsSync(join(result, backupManifestName)));
    session.close();
    assert.deepEqual(list(), []);
});