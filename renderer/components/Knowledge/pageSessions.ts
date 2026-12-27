import { SvelteMap } from "svelte/reactivity";
import { type HistorySource } from "../../../shared/history/ipc";
import { LabloomError, type FailureInfo } from "../../../shared/failure";
import * as i18n from "../../i18n.svelte";
import * as activity from "../Tab/activity.svelte";
import * as state from "../Tab/state.svelte";
import * as pageSession from "./pageSession.svelte";
import * as feedback from "./feedback.svelte";
import { sessionKey } from "./sessionViews";
import { pendingWrites, trackWrite } from "./writeTracker";
import { type UnsavedPage } from "../../../shared/workspace/unsaved";
import * as recoveryState from "../layout/recoveryState.svelte";

const sessions = new SvelteMap<string, pageSession.PageSession>();
export function mountedSession(tabId: string, pageId: string): pageSession.PageSession | undefined {
    return sessions.get(sessionKey(tabId, pageId));
}
export function session(tabId: string, pageId: string, source: HistorySource): pageSession.PageSession {
    return sessionFor(sessionKey(tabId, pageId), tabId, pageId, source);
}
function sessionFor(key: string, tabId: string, pageId: string, source: HistorySource): pageSession.PageSession {
    let value = sessions.get(key);
    if (!value) {
        value = pageSession.makeSession(tabId, pageId, source, write, () => sessions.delete(key));
        sessions.set(key, value);
    }
    return value;
}

// An inspector borrows the same page write machinery and releases it after its last edit is saved.
const inspections = new Map<pageSession.PageSession, number>();
export function inspectPage(tabId: string, pageId: string, source: HistorySource = { kind: "page", id: pageId }): { current: pageSession.PageSession; release(): void } {
    const key = source.kind === "page" && source.id === pageId ? sessionKey(tabId, pageId) : JSON.stringify([tabId, pageId, source]);
    const current = sessionFor(key, tabId, pageId, source);
    inspections.set(current, (inspections.get(current) ?? 0) + 1);
    void activity.settleTab(tabId);
    return { current, release() {
        const count = (inspections.get(current) ?? 1) - 1;
        if (count) {
            inspections.set(current, count);
            return;
        }
        inspections.delete(current);
        const release = (): void => {
            const tab = state.tabState.groups.flatMap(group => group.tabs).find(tab => tab.id === tabId);
            const ownsPage = tab?.view.type === "page" && tab.view.params.page.id === pageId;
            if ((!ownsPage || key !== sessionKey(tabId, pageId)) && !inspections.has(current) && sessions.get(key) === current) current.release();
        };
        if (current.state.dirty || current.state.saving) void trackWrite(current.flush()).then(ok => {
            if (ok) release();
            else feedback.knowledgeState.error = current.state.error || { kind: "page-unsaved" };
        });
        else release();
    } };
}
export function syncInspected(ids: string[]): void {
    if (!inspections.size) return;
    for (const current of inspections.keys()) {
        const id = current.state.page?.id;
        if (!id || !ids.includes(id)) continue;
        for (const other of sessions.values()) if (other.state.page?.id === id) void activity.settleTab(other.tabId);
    }
}

export async function syncViewOwners(blockId: string, origin: string): Promise<void> {
    const visible = new Set<string | null>(state.tabState.groups.map(group => group.activeTabId));
    const owners = [...sessions.values()].filter(current => current.tabId !== origin && visible.has(current.tabId) && current.state.page?.blocks[blockId]);
    await Promise.all(owners.map(current => activity.settleTab(current.tabId)));
}

function sessionsFor(tabId?: string): pageSession.PageSession[] {
    return [...sessions.values()].filter(current => tabId === undefined || current.tabId === tabId);
}

async function flushPages(tabId?: string): Promise<void> {
    window.dispatchEvent(new Event("workspace-flush"));
    const saves = sessionsFor(tabId).map(async value => {
        // Buffered keystrokes become page edits when a visit finishes reading.
        if (value.input.isWaiting() && (!await activity.settleTab(value.tabId) || value.input.isWaiting())) {
            throw new LabloomError({ kind: "page-pending-input" });
        }
        if (!await value.flush()) throw new LabloomError(value.state.error || { kind: "page-composing" });
    });
    await waitForSaves(saves, tabId);
}
export function write<T>(action: () => Promise<T>): Promise<T> {
    if (recoveryState.recoveryState.current) return Promise.reject(new LabloomError({ kind: "workspace-saving-stopped" }));
    // Take both barriers before registering this operation, so it cannot wait for itself.
    const ready = Promise.all([flushPages(), ...pendingWrites()]);
    return trackWrite(ready.then(action));
}
async function waitForSaves(saves: Promise<unknown>[], tabId?: string): Promise<void> {
    if (tabId === undefined) {
        await Promise.all(saves);
        return;
    }
    // Finish all in-flight saves before a scoped discard can release their sessions.
    const rejected = (await Promise.allSettled(saves)).find(result => result.status === "rejected");
    if (rejected) throw rejected.reason;
}
async function flushUntilSaved(tabId?: string): Promise<void> {
    do {
        await waitForSaves([flushPages(tabId), ...pendingWrites()], tabId);
    } while (pendingWrites().length || sessionsFor(tabId).some(value => value.state.dirty || value.input.isWaiting()));
}
export async function saveAll(): Promise<boolean> {
    try {
        await flushUntilSaved();
        return true;
    }
    catch (error) {
        feedback.knowledgeState.error = i18n.failure(error);
        return false;
    }
}
export function unsavedPages(tabId?: string): UnsavedPage[] {
    return sessionsFor(tabId).flatMap(value => value.unsaved() ?? []);
}
export function reschedulePages(): void {
    for (const value of sessions.values()) value.reschedule();
    if (!recoveryState.recoveryState.current) for (const value of sessions.values()) {
        if (value.input.isWaiting()) void activity.settleTab(value.tabId);
    }
}
export async function closeSession(tabId: string, stay: (reason: FailureInfo) => Promise<boolean>): Promise<boolean> {
    const active = document.activeElement;
    const group = state.tabState.groups.find(group => group.id === state.tabState.focusedGroupId);
    if (group?.activeTabId === tabId && active instanceof HTMLInputElement && active.closest(".formula-input")) active.blur();
    try {
        if (recoveryState.recoveryState.current && unsavedPages(tabId).length) {
            throw new LabloomError({ kind: "workspace-saving-stopped" });
        }
        await flushUntilSaved(tabId);
    }
    catch (error) {
        if (await stay(i18n.failure(error))) return false;
    }
    for (const value of sessionsFor(tabId)) value.release();
    return true;
}