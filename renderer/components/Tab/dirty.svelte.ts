import { SvelteMap } from "svelte/reactivity";
export const dirtyPages = new SvelteMap<string, { tabId: string; show: boolean }>();
export const tabDirty = (tabId: string): boolean => [...dirtyPages.values()].some(page => page.tabId === tabId);
export const tabShowsUnsaved = (tabId: string): boolean => [...dirtyPages.values()].some(page => page.tabId === tabId && page.show);