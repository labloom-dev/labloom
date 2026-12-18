import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createOperations, type Operation } from "../shared/operations";

test("operations enforce transitions, ignore late cancellation during writes and retain final results", async () => {
    const observed: Operation[][] = [], registry = createOperations(rows => observed.push(rows));
    const complete = registry.queueOperation("pdfImport", "A");
    const failed = registry.queueOperation("pdfImport", "B");
    const cancelled = registry.queueOperation("pdfImport", "C");
    const skipped = registry.queueOperation("pdfImport", "D");
    complete.complete();
    complete.writing();
    assert.equal(registry.list().find(row => row.id === complete.id)?.status, "waiting");
    for (const handle of [complete, failed, cancelled]) handle.start();
    complete.writing();
    registry.cancel(complete.id);
    assert.equal(complete.signal.aborted, false);
    complete.complete("paper");
    failed.fail({ kind: "pdf-unavailable" });
    registry.cancel(cancelled.id);
    assert.equal(cancelled.signal.aborted, true);
    cancelled.complete();
    skipped.skip();
    assert.deepEqual(Object.fromEntries(registry.list().map(row => [row.name, row.status])), {
        A: "completed", B: "failed", C: "cancelled", D: "unprocessed"
    });
    assert.equal(registry.list().find(row => row.id === complete.id)?.pageId, "paper");
    assert.deepEqual(registry.list().find(row => row.id === failed.id)?.error, { kind: "pdf-unavailable" });
    await Promise.resolve();
    assert.equal(observed.length, 1);
    assert.equal(observed[0].length, 4);
    registry.clearFinished();
    assert.deepEqual(registry.list(), []);
});

test("operations coalesce progress and discard old updates after the workspace resets", async () => {
    const observed: Operation[][] = [], registry = createOperations(rows => observed.push(rows));
    registry.reset();
    await Promise.resolve();
    assert.equal(observed.length, 0);
    const feed = registry.queueOperation("feed", "Feed");
    feed.start();
    await Promise.resolve();
    for (let n = 0; n <= 100; n++) feed.progress(n, 100, "items");
    assert.equal(observed.length, 1);
    assert.deepEqual(registry.list()[0].progress, { unit: "items", done: 100, total: 100 });
    await delay(100);
    assert.equal(observed.length, 2);
    assert.deepEqual(observed[1][0].progress, { unit: "items", done: 100, total: 100 });
    feed.complete();
    feed.dismiss();
    assert.deepEqual(registry.list(), []);
    const pending = registry.queueOperation("attachmentDownload", "Pending");
    pending.start();
    pending.progress(7);
    registry.reset();
    assert.equal(pending.signal.aborted, true);
    const current = registry.queueOperation("backup", "Current");
    pending.progress(10);
    pending.complete();
    pending.fail({ kind: "attachment-unavailable" });
    await Promise.resolve();
    assert.deepEqual(registry.list().map(row => row.id), [current.id]);
    assert.deepEqual(observed.at(-1)?.map(row => row.id), [current.id]);
});