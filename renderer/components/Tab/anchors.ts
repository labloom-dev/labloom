import { SvelteMap } from "svelte/reactivity";

// A new request can target the same block twice.
export const anchors = new SvelteMap<string, { blockId: string }>();
export function requestAnchor(tabId: string, blockId: string): void {
    anchors.set(tabId, { blockId });
}

type HighlightRequest = { id: string; fileId: string };
export const highlightRequests = new SvelteMap<string, HighlightRequest>();

// An older tab may still be loading a PDF, or waiting for its password.
export function requestHighlight(tabId: string, fileId: string, id: string): void {
    highlightRequests.clear();
    highlightRequests.set(tabId, { fileId, id });
}
export function consumeHighlight(tabId: string, request: HighlightRequest): boolean {
    return highlightRequests.get(tabId) === request && highlightRequests.delete(tabId);
}