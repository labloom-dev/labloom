import { anchors, highlightRequests } from "./anchors";
import { getGroupID, getTabID } from "./ids";
import { copyData } from "../copyData";
import { type TabClose } from "../../../shared/content/commands";
import { type GroupID, type LayoutNode, type Tab, type TabGroup, type TabID } from "./defs";
import { type XYDirection } from "../XYDirection";
import * as state from "./state.svelte";
import { tabLifecycle } from "./lifecycle";

export { getTabID } from "./ids";

function findGroup(id: GroupID): TabGroup | undefined {
    return state.tabState.groups.find(group => group.id === id);
}

function findTabGroup(id: TabID): TabGroup | undefined {
    return state.tabState.groups.find(group => group.tabs.some(tab => tab.id === id));
}

function detachTab(group: TabGroup, index: number): Tab {
    const [tab] = group.tabs.splice(index, 1);
    if (group.activeTabId === tab.id) {
        group.activeTabId = group.tabs[index]?.id ?? group.tabs[index - 1]?.id ?? null;
    }
    return tab;
}

export function addTab(groupId: GroupID, tab: Tab, activate = true, index?: number): boolean {
    const group = findGroup(groupId);
    if (!group || findTabGroup(tab.id)) return false;
    group.tabs.splice(index ?? group.tabs.length, 0, tab);
    if (activate || group.activeTabId === null) group.activeTabId = tab.id;
    if (activate) state.tabState.focusedGroupId = groupId;
    recordFocusedTab();
    return true;
}

export function setViewParams(tabId: TabID, params: Tab["view"]["params"]): void {
    const tab = findTabGroup(tabId)?.tabs.find(tab => tab.id === tabId);
    if (tab) tab.view.params = params;
}

export function setTabView(tabId: string, view: Tab["view"]): void {
    const tab = state.tabState.groups.flatMap(group => group.tabs).find(tab => tab.id === tabId);
    if (tab) tab.view = view;
}

const closingTabs = new Map<TabID, Promise<boolean>>();
export function removeTab(id: TabID): boolean {
    if (!findTabGroup(id)) return false;
    void closeOne(id);
    return true;
}

function closeOne(id: TabID): Promise<boolean> {
    const existing = closingTabs.get(id);
    if (existing) return existing;
    function remove(): void {
        const group = findTabGroup(id);
        if (!group) return;
        const index = group.tabs.findIndex(tab => tab.id === id);
        const tab = detachTab(group, index);
        state.closedTabs.push({ view: copyData(tab.view), groupId: group.id, index });
        anchors.delete(id);
        highlightRequests.delete(id);
        state.visitedTabs.delete(id);
        recordFocusedTab();
    }
    if (!tabLifecycle.close) {
        remove();
        return Promise.resolve(true);
    }
    const operation = tabLifecycle.close(id).then(saved => {
        if (saved) remove();
        return saved;
    }).finally(() => closingTabs.delete(id));
    closingTabs.set(id, operation);
    return operation;
}

export function tabsToClose(group: TabGroup, id: TabID | null, scope: TabClose): TabID[] {
    if (scope === "all") return group.tabs.map(tab => tab.id);
    const index = group.tabs.findIndex(tab => tab.id === id);
    if (index === -1) return [];
    if (scope === "single") return [group.tabs[index].id];
    const tabs = scope === "others" ? group.tabs.filter(tab => tab.id !== id) : group.tabs.slice(index + 1);
    return tabs.map(tab => tab.id);
}

export async function closeTabs(ids: TabID[]): Promise<void> {
    for (const id of ids) if (findTabGroup(id) && !await closeOne(id)) return;
}

export function reopenTab(targetGroup: GroupID): TabID | undefined {
    const entry = state.closedTabs.pop();
    if (!entry) return;
    const view = entry.view;
    if (view.type === "page") {
        const existing = state.tabState.groups.flatMap(group => group.tabs).find(tab => tab.view.type === "page" && tab.view.params.page.id === view.params.page.id);
        if (existing) {
            activateTab(existing.id);
            return existing.id;
        }
    }
    const id = getTabID();
    const original = findGroup(entry.groupId);
    addTab(original?.id ?? targetGroup, { id, view }, true, original ? entry.index : undefined);
    return id;
}

export function recordFocusedTab(): void {
    const tab = findGroup(state.tabState.focusedGroupId)?.activeTabId;
    const log = state.tabNavigation;
    if (!tab || log.entries[log.cursor] === tab) return;
    log.entries.splice(log.cursor + 1, log.entries.length, tab);
    log.cursor = log.entries.length - 1;
}

function navigationIndex(direction: -1 | 1): number {
    const { entries, cursor } = state.tabNavigation;
    const current = findGroup(state.tabState.focusedGroupId)?.activeTabId;
    for (let index = cursor + direction; index >= 0 && index < entries.length; index += direction) {
        if (entries[index] !== current && findTabGroup(entries[index])) return index;
    }
    return -1;
}

export const canNavigateTabs = (direction: -1 | 1): boolean => navigationIndex(direction) !== -1;

export function navigateTabs(direction: -1 | 1): TabID | undefined {
    const index = navigationIndex(direction);
    if (index === -1) return;
    state.tabNavigation.cursor = index;
    const id = state.tabNavigation.entries[index];
    activateTab(id);
    return id;
}

export function moveTab(id: TabID, targetGroupId: GroupID, toIndex: number): boolean {
    const source = findTabGroup(id);
    const target = findGroup(targetGroupId);
    if (!source || !target || !Number.isInteger(toIndex)) return false;
    const maxIndex = target.tabs.length - (source === target ? 1 : 0);
    if (toIndex < 0 || toIndex > maxIndex) return false;
    const index = source.tabs.findIndex(tab => tab.id === id);
    if (source === target) {
        if (index !== toIndex) {
            const [tab] = source.tabs.splice(index, 1);
            source.tabs.splice(toIndex, 0, tab);
        }
    }
    else {
        target.tabs.splice(toIndex, 0, detachTab(source, index));
        target.activeTabId = id;
        state.tabState.focusedGroupId = targetGroupId;
        recordFocusedTab();
    }
    return true;
}

export function focusGroup(id: GroupID): boolean {
    if (!findGroup(id)) return false;
    state.tabState.focusedGroupId = id;
    recordFocusedTab();
    return true;
}

export function activateTab(id: TabID): boolean {
    const group = findTabGroup(id);
    if (!group) return false;
    group.activeTabId = id;
    state.tabState.focusedGroupId = group.id;
    recordFocusedTab();
    return true;
}

function splitLeaf(node: LayoutNode, groupId: GroupID, newId: GroupID, direction: XYDirection): LayoutNode {
    if (node.type === "group") return node.groupId === groupId
        ? { type: "split", direction, ratio: 0.5, children: [node, { type: "group", groupId: newId }] }
        : node;
    node.children = node.children.map(child => splitLeaf(child, groupId, newId, direction)) as [LayoutNode, LayoutNode];
    return node;
}

export function splitGroup(groupId: GroupID, direction: XYDirection): GroupID | null {
    if (!findGroup(groupId) || (direction !== "horizontal" && direction !== "vertical")) return null;
    const id = getGroupID();
    state.tabState.groups.push({ id, tabs: [], activeTabId: null });
    state.tabState.layout = splitLeaf(state.tabState.layout, groupId, id, direction);
    state.tabState.focusedGroupId = id;
    return id;
}

function collectGroups(node: LayoutNode): GroupID[] {
    return node.type === "group" ? [node.groupId] : node.children.flatMap(collectGroups);
}

function removeLeaf(node: LayoutNode, id: GroupID): LayoutNode | null {
    if (node.type === "group") return node.groupId === id ? null : node;
    const left = removeLeaf(node.children[0], id);
    const right = removeLeaf(node.children[1], id);
    if (!left) return right;
    if (!right) return left;
    node.children = [left, right];
    return node;
}

export async function closeGroup(id: GroupID): Promise<boolean> {
    const source = findGroup(id);
    if (!source || state.tabState.groups.length === 1) return false;
    for (const tabId of tabsToClose(source, null, "all")) {
        if (findTabGroup(tabId)?.id === id && !await closeOne(tabId)) return false;
    }
    if (!findGroup(id) || source.tabs.length || state.tabState.groups.length === 1) return false;
    const order = collectGroups(state.tabState.layout);
    const index = order.indexOf(id);
    if (state.tabState.focusedGroupId === id) state.tabState.focusedGroupId = order[index + 1] ?? order[index - 1];
    state.tabState.layout = removeLeaf(state.tabState.layout, id)!;
    state.tabState.groups.splice(state.tabState.groups.findIndex(group => group.id === id), 1);
    recordFocusedTab();
    return true;
}

export function resizeSplit(path: readonly number[], ratio: number): boolean {
    if (!Number.isFinite(ratio) || ratio < 0.1 || ratio > 0.9) return false;
    let node = state.tabState.layout;
    for (const index of path) {
        if (node.type !== "split" || (index !== 0 && index !== 1)) return false;
        node = node.children[index];
    }
    if (node.type !== "split") return false;
    node.ratio = ratio;
    return true;
}

/** Collapse one side of a split, merging its tabs into the adjoining surviving group. */
export function closeSplitSide(path: readonly number[], side: 0 | 1): boolean {
    let node = state.tabState.layout;
    let parent: Extract<LayoutNode, { type: "split" }> | null = null;
    let childIndex = 0;
    for (const index of path) {
        if (node.type !== "split" || (index !== 0 && index !== 1)) return false;
        parent = node;
        childIndex = index;
        node = node.children[index];
    }
    if (node.type !== "split" || (side !== 0 && side !== 1)) return false;
    const removedIds = collectGroups(node.children[side]);
    const survivingNode = node.children[side === 0 ? 1 : 0];
    const survivingIds = collectGroups(survivingNode);
    const target = findGroup(side === 0 ? survivingIds[0] : survivingIds[survivingIds.length - 1])!;
    const removedGroups = removedIds.map(id => findGroup(id)!);
    const focused = removedGroups.find(group => group.id === state.tabState.focusedGroupId);
    target.tabs.push(...removedGroups.flatMap(group => group.tabs));
    if (target.activeTabId === null) target.activeTabId = target.tabs[0]?.id ?? null;
    if (focused) {
        state.tabState.focusedGroupId = target.id;
        if (focused.activeTabId !== null) target.activeTabId = focused.activeTabId;
    }
    if (parent) parent.children[childIndex] = survivingNode;
    else state.tabState.layout = survivingNode;
    state.tabState.groups = state.tabState.groups.filter(group => !removedIds.includes(group.id));
    recordFocusedTab();
    return true;
}