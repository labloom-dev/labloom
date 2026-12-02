import { getGroupID } from "./ids";
import { type GroupID, type TabID, type TabState } from "./defs";
import { SvelteSet } from "svelte/reactivity";

const initialGroupId = getGroupID();
export const tabNavigation = $state({ entries: [] as TabID[], cursor: -1 });
export const closedTabs = $state<{ view: import("../../../shared/workspace/View").View; groupId: GroupID; index: number }[]>([]);
export const visitedTabs = new SvelteSet<string>();

export const tabState = $state<TabState>({
    groups: [{ id: initialGroupId, tabs: [], activeTabId: null }],
    focusedGroupId: initialGroupId,
    layout: { type: "group", groupId: initialGroupId }
});