import { SvelteMap } from "svelte/reactivity";

// A new request can target the same block twice.
export const anchors = new SvelteMap<string, { blockId: string }>();
export function requestAnchor(tabId: string, blockId: string): void {
    anchors.set(tabId, { blockId });
}

export type HighlightRequest = { id: string; fileId: string; returnTabId?: string };
export const highlightRequests = new SvelteMap<string, HighlightRequest>();

// An older tab may still be loading a PDF, or waiting for its password.
export function requestHighlight(tabId: string, fileId: string, id: string, returnTabId?: string): void {
    highlightRequests.clear();
    highlightRequests.set(tabId, returnTabId ? { fileId, id, returnTabId } : { fileId, id });
}
export function consumeHighlight(tabId: string, request: HighlightRequest): boolean {
    return highlightRequests.get(tabId) === request && highlightRequests.delete(tabId);
}