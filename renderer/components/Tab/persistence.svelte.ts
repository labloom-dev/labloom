import { copyData } from "../copyData";
import * as i18n from "../../i18n.svelte";
import * as confirmation from "../Knowledge/confirmation.svelte";
import { destinationViews } from "../layout/navigation";
import { recordFocusedTab } from "./api";
import { getTabID, getGroupID } from "./ids";
import * as state from "./state.svelte";
import { restoreTabState } from "./restore";

import { defaultExpandedGroups, recentPageLimit, type WorkspaceNavigation } from "../../../shared/settings/workspace";
import { type UnsavedContent } from "../../../shared/workspace/unsaved";

export const navigationState = $state<WorkspaceNavigation>({ expandedGroups: [...defaultExpandedGroups], recentPages: [] });
type Layout = NonNullable<UnsavedContent["layout"]>;
let savedLayout = "";

function captureLayout(): Layout {
    return { tabs: copyData(state.tabState), navigation: copyData(navigationState) };
}
export function pendingLayout(): Layout | undefined {
    const layout = captureLayout();
    return JSON.stringify(layout) === savedLayout ? undefined : layout;
}

export function recordOpen(id: string): void {
    navigationState.recentPages = [{ id, openedAt: Date.now() }, ...navigationState.recentPages.filter(entry => entry.id !== id)].slice(0, recentPageLimit);
}
export function toggleGroup(key: string): void {
    const groups = navigationState.expandedGroups;
    navigationState.expandedGroups = groups.includes(key) ? groups.filter(item => item !== key) : [...groups, key];
}

export async function restoreTabs(): Promise<void> {
    const [tabs, navigation] = await Promise.all([window.api.workspace.loadTabs(), window.api.workspace.loadNavigation()]);
    Object.assign(navigationState, navigation);
    const restored = restoreTabState(tabs);
    if (restored) Object.assign(state.tabState, restored);
    else {
        const id = getGroupID(), tab = { id: getTabID(), view: copyData(destinationViews.overview) };
        Object.assign(state.tabState, { groups: [{ id, tabs: [tab], activeTabId: tab.id }], focusedGroupId: id, layout: { type: "group", groupId: id } });
    }
    recordFocusedTab();
    savedLayout = JSON.stringify(captureLayout());
}
export async function persistTabs(layout = captureLayout()): Promise<void> {
    await window.api.workspace.saveTabs(layout.tabs, layout.navigation);
    savedLayout = JSON.stringify(layout);
}

export function canClearHistory(): boolean {
    return navigationState.recentPages.length > 0 || state.tabNavigation.entries.length > 1;
}
export async function clearHistory(): Promise<void> {
    if (!await confirmation.ask(() => i18n.t("shell.clearHistory"), () => i18n.t("shell.clearHistoryImpact"), [], true)) return;
    const layout = captureLayout();
    layout.navigation.recentPages = [];
    await persistTabs(layout);
    navigationState.recentPages = [];
    Object.assign(state.tabNavigation, { entries: [], cursor: -1 });
    recordFocusedTab();
}