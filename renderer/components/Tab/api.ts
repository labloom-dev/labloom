import { anchors } from "./anchors";
import { getGroupID } from "./ids";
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

export function addTab(groupId: GroupID, tab: Tab, activate = true): boolean {
    const group = findGroup(groupId);
    if (!group || findTabGroup(tab.id)) return false;
    group.tabs.push(tab);
    if (activate || group.activeTabId === null) group.activeTabId = tab.id;
    if (activate) state.tabState.focusedGroupId = groupId;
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

export function removeTab(id: TabID): boolean {
    const group = findTabGroup(id);
    if (!group) return false;
    if (tabLifecycle.close) {
        void tabLifecycle.close(id).then(saved => {
            const current = findTabGroup(id);
            if (saved && current) {
                anchors.delete(id);
                state.visitedTabs.delete(id);
                detachTab(current, current.tabs.findIndex(tab => tab.id === id));
            }
        });
        return true;
    }
    anchors.delete(id);
    state.visitedTabs.delete(id);
    detachTab(group, group.tabs.findIndex(tab => tab.id === id));
    return true;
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
    }
    return true;
}

export function focusGroup(id: GroupID): boolean {
    if (!findGroup(id)) return false;
    state.tabState.focusedGroupId = id;
    return true;
}

export function activateTab(id: TabID): boolean {
    const group = findTabGroup(id);
    if (!group) return false;
    group.activeTabId = id;
    state.tabState.focusedGroupId = group.id;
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

export function closeGroup(id: GroupID): boolean {
    const source = findGroup(id);
    if (!source || state.tabState.groups.length === 1) return false;
    const order = collectGroups(state.tabState.layout);
    const index = order.indexOf(id);
    const target = findGroup(order[index + 1] ?? order[index - 1])!;
    target.tabs.push(...source.tabs);
    if (target.activeTabId === null) target.activeTabId = source.activeTabId;
    if (state.tabState.focusedGroupId === id) {
        state.tabState.focusedGroupId = target.id;
        if (source.activeTabId !== null) target.activeTabId = source.activeTabId;
    }
    state.tabState.layout = removeLeaf(state.tabState.layout, id)!;
    state.tabState.groups.splice(state.tabState.groups.findIndex(group => group.id === id), 1);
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
    return true;
}