import { tick } from "svelte";
import { type GroupID, type TabID } from "./defs";
import { activateTab, moveTab } from "./api";
import * as state from "./state.svelte";

export const tabDragType = "application/x-labloom-tab";

export function tabBoundary(header: HTMLElement, x: number): number {
    const tabs = [...header.querySelectorAll(".tab-list > .tab")];
    const index = tabs.findIndex(tab => {
        const bounds = tab.getBoundingClientRect();
        return x < bounds.left + bounds.width / 2;
    });
    return index < 0 ? tabs.length : index;
}

export function acceptTabDrop(event: DragEvent): boolean {
    if (!event.dataTransfer?.types.includes(tabDragType)) return false;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    return true;
}

export function focusTabGroup(groupId: GroupID): void {
    const group = document.querySelector<HTMLElement>(`[data-group-id="${CSS.escape(groupId)}"]`);
    const target = group?.querySelector<HTMLElement>("[data-tabs-trigger][data-state='active']") ?? group;
    target?.focus();
}

/** The insertion boundary is measured before removing the dragged tab. */
export async function dropTab(event: DragEvent, groupId: GroupID, boundary?: number): Promise<void> {
    if (!acceptTabDrop(event)) return;
    event.stopPropagation();
    const id = event.dataTransfer!.getData(tabDragType) as TabID;
    const group = state.tabState.groups.find(group => group.id === groupId);
    if (!group) return;
    const previousIndex = group.tabs.findIndex(tab => tab.id === id);
    if (boundary === undefined && previousIndex >= 0) return;
    let index = boundary ?? group.tabs.length;
    if (previousIndex >= 0 && previousIndex < index) index--;
    if (!moveTab(id, groupId, index)) return;
    activateTab(id);
    await tick();
    focusTabGroup(groupId);
}