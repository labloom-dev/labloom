import * as i18n from "../../i18n.svelte";
import { tick } from "svelte";
import * as activity from "../Tab/activity.svelte";
import { type Destination } from "./destinations";
import { type GroupID, type Tab } from "../Tab/defs";
import { activateTab, addTab, getTabID, setViewParams, splitGroup } from "../Tab/api";
import * as state from "../Tab/state.svelte";
import { type View } from "../../../shared/workspace/View";
import { requestSearchHit, type SearchHit } from "../globalSearch/location";
import { requestAnchor, requestHighlight } from "../Tab/anchors";
import { workspaceHistory } from "../../../shared/history/ipc";
import { type AttributeValue } from "../../../shared/types/attributes";
import { copyData } from "../copyData";
import * as feedback from "../Knowledge/feedback.svelte";
import { mountedSession, write } from "../Knowledge/pageSessions";
import * as annotationSlot from "../Knowledge/annotationSlot.svelte";

import { defaultTable, defaultTrash } from "../../../shared/workspace/table";
import { defaultOverviewDate, defaultOverviewStatus as status } from "../../../shared/workspace/overview";
import { defaultCalendar } from "../../../shared/workspace/calendar";

export type { Destination } from "./destinations";

export const destinationViews: Record<Destination, View> = {
    overview: { type: "overview", params: { status, date: defaultOverviewDate } },
    library: { type: "library", params: defaultTable() },
    papers: { type: "papers", params: defaultTable("papers") },
    trash: { type: "trash", params: defaultTrash() },
    calendar: { type: "calendar", params: defaultCalendar },
    feed: { type: "feed", params: {} },
    settings: { type: "settings", params: {} },
    keybindings: { type: "keybindings", params: {} },
    attributes: { type: "attributes", params: {} },
    about: { type: "about", params: {} },
    help: { type: "help", params: {} },
    licenses: { type: "licenses", params: {} }
};

function canonical(_key: string, value: unknown): unknown {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    }
    return value;
}
export function sameView(left: View | undefined, right: View): boolean {
    return left?.type === right.type && JSON.stringify(left.params, canonical) === JSON.stringify(right.params, canonical);
}
function openView(view: View): Tab {
    const existing = state.tabState.groups.flatMap(group => group.tabs).find(tab => sameView(tab.view, view));
    if (existing) {
        activateTab(existing.id);
        return existing;
    }
    const tab = { id: getTabID(), view: copyData(view) };
    addTab(state.tabState.focusedGroupId, tab);
    return tab;
}
export function openDestination(type: Destination): Tab {
    if (type === "feed" || type === "overview" || type === "calendar" || type === "trash") {
        const focused = state.tabState.groups.find(group => group.id === state.tabState.focusedGroupId);
        const existing = focused?.tabs.find(tab => tab.view.type === type)
            ?? state.tabState.groups.flatMap(group => group.tabs).find(tab => tab.view.type === type);
        if (existing) {
            activateTab(existing.id);
            return existing;
        }
    }
    return openView(destinationViews[type]);
}

export function openViewBlock(pageId: string, blockId: string): void {
    addTab(state.tabState.focusedGroupId, { id: getTabID(), view: { type: "view-block", params: { pageId, blockId } } });
}

export function splitCurrent(groupId: GroupID, direction: "horizontal" | "vertical"): GroupID | null {
    const group = state.tabState.groups.find(item => item.id === groupId);
    const tab = group?.tabs.find(item => item.id === group.activeTabId);
    const id = splitGroup(groupId, direction);
    if (id && tab) addTab(id, { id: getTabID(), view: copyData(tab.view) });
    return id;
}
async function focusOpenedPage(tabId: string): Promise<void> {
    await tick();
    const find = (): HTMLElement | null => document.querySelector(`[data-tabs-content][data-value="${CSS.escape(tabId)}"] .tiptap`);
    if (!find() && !await activity.settleTab(tabId)) return;
    if (state.tabState.groups.find(group => group.id === state.tabState.focusedGroupId)?.activeTabId === tabId) find()?.focus({ preventScroll: true });
}
export function locateAnnotation(paperId: string, fileId: string, id: string, returnTabId?: string): void {
    const local = state.tabState.groups.find(group => group.id === state.tabState.focusedGroupId);
    const currentGroup = local?.tabs.some(tab => tab.view.type === "page" && tab.view.params.page.id === paperId);
    openPage(paperId, { fileId, currentGroup, highlight: { id, returnTabId } });
}
export function openPage(id: string, options: { highlight?: { id: string; returnTabId?: string }; duplicate?: boolean; fileId?: string; anchorId?: string; currentGroup?: boolean; otherGroup?: boolean; searchHit?: SearchHit } = {}): void {
    let groupId = state.tabState.focusedGroupId;
    if (options.otherGroup) groupId = state.tabState.groups.find(group => group.id !== groupId)?.id ?? splitCurrent(groupId, "horizontal") ?? groupId;
    const groups = options.currentGroup || options.otherGroup ? state.tabState.groups.filter(group => group.id === groupId) : state.tabState.groups;
    const existing = options.duplicate ? undefined : groups.flatMap(group => group.tabs).find(tab => tab.view.type === "page" && tab.view.params.page.id === id);
    const tabId = existing ? existing.id : getTabID();
    if (existing && options.highlight?.returnTabId) {
        const session = mountedSession(tabId, id);
        const slot = session && annotationSlot.slotFor(session);
        if (slot?.adjustment || slot?.startingAdjustment) {
            activateTab(tabId);
            return;
        }
    }
    if (options.anchorId) requestAnchor(tabId, options.anchorId);
    if (options.highlight && options.fileId) requestHighlight(tabId, options.fileId, options.highlight.id, options.highlight.returnTabId);
    const hit = options.searchHit;
    if (hit) requestSearchHit(tabId, hit);
    const openPanel = hit && (hit.match.field === "attribute" || hit.kind === "paper");
    const panel = openPanel ? { showProperties: true, paperSidebar: "info" as const } : {};
    const file = options.fileId ? { fileId: options.fileId } : {};
    if (existing?.view.type === "page") {
        if (openPanel || options.fileId) setViewParams(tabId, { ...existing.view.params, ...panel, ...file });
        activateTab(tabId);
    }
    else addTab(groupId, { id: tabId, view: { type: "page", params: { page: { kind: "page", id }, ...panel, ...file } } });
    void focusOpenedPage(tabId);
}
export async function openTarget(target: { kind: "page" | "block"; id: string }, otherGroup = false): Promise<void> {
    const resolved = await window.api.pages.resolve(target);
    if (!resolved || resolved.status === "deleted") {
        const { notify } = await import("../Knowledge/feedback.svelte");
        notify(i18n.t("shell.targetDeleted"));
        return;
    }
    if (target.kind === "page") openPage(target.id, { otherGroup });
    else if (resolved.ownerId) openPage(resolved.ownerId, { otherGroup, anchorId: target.id });
}

export function createPage(initial: Record<string, AttributeValue> = {}, kind: "editable" | "paper" = "editable"): void {
    void feedback.perform(async () => {
        const page = await write(() => window.api.pages.create(workspaceHistory, "", initial, undefined, kind));
        openPage(page.id);
    });
}