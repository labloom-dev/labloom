import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { type Notification } from "electron";
import { events, knowledgeServices, openTest, session } from "./support/session";
import * as scheduler from "../main/knowledge/scheduler";
import * as reminders from "../main/ui/reminders";
import * as settings from "../main/settings/store";

test("the nearest alarm follows earlier inserts, postponement, cancellation, resume and clock rollback", async t => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
    const base = Date.UTC(2026, 11, 10) / 1000;
    let now = base;
    openTest(t, { clock: () => now * 1000 });
    const k = knowledgeServices(), started: string[] = [], delivered: string[] = [];
    t.after(events.subscribe(event => {
        if (event.type === "reminder-checking") started.push(event.id);
        if (event.type === "reminder") delivered.push(event.notice.title);
    }));
    const plan = (name: string, offset: number): string => {
        const page = k.create("editable", name, { schedule_start: base + offset });
        k.timers.set(page.id, "schedule_start", { kind: "relative", leadSeconds: 0 }, true);
        return page.id;
    };
    const advance = async (seconds: number): Promise<void> => {
        now += seconds;
        t.mock.timers.tick(seconds * 1000);
        await Promise.resolve();
    };
    plan("last", 12);
    await Promise.resolve();
    const first = plan("first", 2);
    const id = k.timers.settings(first).schedule_start[0].id;
    await Promise.resolve();
    await advance(2);
    assert.deepEqual(started, [id]);
    assert.deepEqual(delivered, ["first"]);
    const next = plan("next", 3);
    await Promise.resolve();
    const original = k.timers.settings(next).schedule_start[0];
    k.timers.set(next, "schedule_start", { kind: "absolute", at: base + 7 }, true, original.id);
    await Promise.resolve();
    await advance(1);
    assert.equal(started.length, 1);
    const updated = k.timers.settings(next).schedule_start[0];
    k.timers.set(next, "schedule_start", updated.timing, false, updated.id);
    await Promise.resolve();
    await advance(4);
    assert.equal(started.length, 1);
    now += 10;
    scheduler.resume();
    await Promise.resolve();
    assert.deepEqual(delivered, ["first", "last"]);
    now = base;
    scheduler.resume();
    await advance(15);
    assert.equal(started.length, 2);
    assert.equal(k.timers.nextReminderDue(), null);
    plan("closed", 16);
    await Promise.resolve();
    session.close();
    await advance(2);
    assert.equal(started.length, 2);
});

test("system notifications group a batch, degrade independently, and isolate stale clicks", async t => {
    let now = Date.UTC(2026, 11, 10) / 1000;
    const shown: WeakRef<Stub>[] = [], opened: (string | null)[] = [];
    class Stub extends EventEmitter {
        static supported = true;
        static throws = false;
        static isSupported(): boolean {
            return Stub.supported;
        }
        constructor(readonly options: { body: string }) {
            super();
        }
        show(): void {
            if (Stub.throws) throw new Error("delivery failed");
            shown.push(new WeakRef(this));
            this.emit("show");
        }
    }
    settings.initialize(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "delivery-")));
    t.after(async () => {
        await settings.flush(settings.get().settingsRevision);
    });
    openTest(t, { clock: () => now * 1000 });
    t.after(reminders.initialize(id => opened.push(id), Stub as unknown as typeof Notification));
    const k = knowledgeServices();
    async function batch(...titles: string[]): Promise<void> {
        for (const title of titles) {
            const page = k.create("editable", title, { schedule_start: now + 1 });
            k.timers.set(page.id, "schedule_start", { kind: "relative", leadSeconds: 0 }, true);
        }
        now++;
        scheduler.resume();
        await Promise.resolve();
    }
    await batch("first", "second");
    assert.equal(shown.length, 1);
    assert.match(shown[0].deref()!.options.body, /2/);
    shown[0].deref()!.emit("click");
    assert.deepEqual(opened, [null]);
    assert.equal(k.timers.unreadCount(), 2);
    await batch("single");
    shown[1].deref()!.emit("close", { reason: "timedOut" });
    if (globalThis.gc) {
        await setImmediate();
        globalThis.gc();
    }
    const timedOut = shown[1].deref();
    assert.ok(timedOut, "a timed-out notification is held for a later click");
    timedOut.emit("click");
    assert.deepEqual(opened, [null, k.timers.notices().find(row => row.title === "single")!.pageId]);
    assert.equal(k.timers.unreadCount(), 2);
    settings.update({ reminders: { systemNotifications: false } });
    await batch("off");
    assert.equal(shown.length, 2);
    assert.equal(reminders.systemDeliveryFailed(), false);
    settings.update({ reminders: { systemNotifications: true } });
    Stub.supported = false;
    await batch("unsupported");
    assert.equal(reminders.systemDeliveryFailed(), true);
    Stub.supported = true;
    await batch("restored");
    assert.equal(reminders.systemDeliveryFailed(), false);
    shown[2].deref()!.emit("failed");
    assert.equal(reminders.systemDeliveryFailed(), true);
    const log = t.mock.method(console, "error", () => {});
    Stub.throws = true;
    await batch("throws");
    assert.equal(log.mock.callCount(), 1);
    assert.equal(k.timers.notices().length, 7);
    Stub.throws = false;
    await batch("stale");
    const stale = shown[3].deref()!;
    stale.emit("close");
    openTest(t);
    stale.emit("click");
    assert.equal(opened.length, 2);
    assert.equal(k.timers.unreadCount(), 0);
});