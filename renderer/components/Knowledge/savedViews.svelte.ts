import { defaultTable, type SavedView, type TableParams, type TableViewType } from "../../../shared/workspace/table";
import { activateTab, addTab, getTabID, setViewParams } from "../Tab/api";
import * as state from "../Tab/state.svelte";
import { copyData } from "../copyData";

import { patchSavedView, viewParameters, type SavedViewConfig, type SavedViewPatch } from "./savedViewConfig";

export const savedViews = $state<{ items: SavedView[]; ready: boolean }>({ items: [], ready: false });
let revision = 0;
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- Serializes IPC writes without driving rendering.
const writes = new Map<string, Promise<unknown>>();

export function savedView(id?: SavedView["id"]): SavedView | undefined {
    return savedViews.items.find(item => item.id === id);
}

function publish(items: SavedView[]): void {
    revision++;
    savedViews.items = items;
    savedViews.ready = true;
    for (const tab of state.tabState.groups.flatMap(group => group.tabs)) {
        const { view } = tab;
        if (view.type !== "library" && view.type !== "papers" || !view.params.viewId) continue;
        const current = items.find(item => item.id === view.params.viewId);
        if (!current || current.source !== view.type) {
            const next = { ...view.params };
            delete next.viewId;
            setViewParams(tab.id, next);
        }
        else {
            const next = viewParameters(current, view.params);
            if (JSON.stringify(next) !== JSON.stringify(view.params)) setViewParams(tab.id, next);
        }
    }
}

export function listenSavedViews(): () => void {
    return window.api.workspace.onSavedViewsChanged(publish);
}

export function resetSavedViews(): void {
    revision++;
    savedViews.items = [];
    savedViews.ready = false;
}

export async function readSavedViews(): Promise<void> {
    const request = revision, items = await window.api.workspace.listSavedViews();
    if (request === revision) publish(items);
}

export function createSavedView(source: TableViewType, name: string, config: SavedViewConfig): Promise<SavedView> {
    return window.api.workspace.createSavedView(copyData({ source, name, ...config }));
}

export function renameSavedView(id: SavedView["id"], name: string): Promise<SavedView> {
    return window.api.workspace.renameSavedView(id, name);
}

export function copySavedView(id: SavedView["id"], name: string): Promise<SavedView> {
    return window.api.workspace.copySavedView(id, name);
}

export function pinSavedView(id: SavedView["id"], pinned: boolean): Promise<SavedView> {
    return window.api.workspace.pinSavedView(id, pinned);
}

export function removeSavedView(id: SavedView["id"]): Promise<void> {
    return window.api.workspace.deleteSavedView(id);
}

export function updateSavedView(view: SavedView, patch: SavedViewPatch): Promise<SavedView> {
    const { id } = view;
    const next = (writes.get(id) ?? Promise.resolve()).catch(() => {}).then(async () => {
        const current = savedView(id) ?? view, request = revision;
        const config = patchSavedView(current, patch);
        const updated = await window.api.workspace.updateSavedView(id, copyData({
            ...(patch.query && Object.keys(patch.query).length ? { query: config.query } : {}),
            ...(patch.columns ? { columns: config.columns } : {})
        }));
        if (request === revision && savedView(id)) publish(savedViews.items.map(item => item.id === id ? updated : item));
        return updated;
    });
    writes.set(id, next);
    void next.finally(() => {
        if (writes.get(id) === next) writes.delete(id);
    }).catch(() => {});
    return next;
}

export function openSavedView(source: TableViewType, id?: SavedView["id"], newTab = false, params?: TableParams): void {
    const saved = savedView(id);
    if (id && saved?.source !== source) return;
    const existing = !newTab && state.tabState.groups.flatMap(group => group.tabs).find(tab =>
        tab.view.type === source && tab.view.params.viewId === id);
    if (existing) {
        activateTab(existing.id);
        return;
    }
    const config = saved ? viewParameters(saved) : params ?? defaultTable(source);
    addTab(state.tabState.focusedGroupId, { id: getTabID(), view: { type: source, params: config } });
}