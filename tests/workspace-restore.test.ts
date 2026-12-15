import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import * as session from "../main/session";
import * as settings from "../main/workspaceSettings";
import * as startup from "../main/startup/startup";
import * as edits from "../main/knowledge/edits";
import * as records from "../main/knowledge/records";
import * as timers from "../main/knowledge/timers";
import { backupDatabaseName, backupManifestName, createBackup } from "../main/workspace/createBackup";
import { inspectBackup, looksLikeBackup, prepareBackup } from "../main/workspace/restoreBackup";
import { parseBackup } from "../main/startup/ipc";
import { type WorkspaceBackup } from "../shared/workspace/backup";
import { workspaceHistory } from "./support/history";
import { payload } from "../shared/content/blocks";
import { hasFailure } from "./failures";

const folder = (): string => mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "backup-restore-"));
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
        { expected: "workspace-incompatible", alter(_root, manifest) {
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