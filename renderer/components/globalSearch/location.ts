import { SvelteMap } from "svelte/reactivity";
import { matchRanges } from "../../../shared/content/matches";
import { type PageKind, type PageMatch } from "../../../shared/types/content";

export type SearchHit = { kind: PageKind; keyword: string; match: PageMatch };
export const searchHits = new SvelteMap<string, SearchHit>();
export function requestSearchHit(tabId: string, hit: SearchHit): void {
    searchHits.set(tabId, hit);
    setTimeout(() => {
        if (searchHits.get(tabId) === hit) searchHits.delete(tabId);
    }, 10000);
}

function textRange(element: HTMLElement, keyword: string): Range | undefined {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, node => {
        const owner = node.parentElement?.closest("[data-block-id]");
        return owner && owner !== element ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    });
    const nodes: { node: Node; from: number; to: number }[] = [];
    let text = "";
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const from = text.length;
        text += node.textContent;
        if (text.length > from) nodes.push({ node, from, to: text.length });
    }
    const match = matchRanges(text, keyword).next().value;
    if (!match) return;
    const [from, to] = match;
    const start = nodes.find(item => item.to > from), end = nodes.find(item => item.to >= to);
    if (!start || !end) return;
    const range = new Range();
    range.setStart(start.node, from - start.from);
    range.setEnd(end.node, to - end.from);
    return range;
}

export function locateHit(root: HTMLElement, tabId: string, titleId: string, hit: SearchHit): () => void {
    const { match, keyword } = hit;
    const selector = match.field === "attribute" ? `[data-search-property="${CSS.escape(match.id)}"]`
        : match.field === "title" ? `[data-search-title], [data-block-id="${CSS.escape(titleId)}"]`
            : match.blockId ? `[data-block-id="${CSS.escape(match.blockId)}"]` : "";
    let timer: ReturnType<typeof setTimeout>;
    let highlighted: HTMLElement | undefined;
    let highlight: Highlight | undefined;
    const folded: Element[] = [];

    function cleanup(): void {
        observer.disconnect();
        clearTimeout(timer);
        highlighted?.classList.remove("search-highlight");
        if (highlight && CSS.highlights.get("page-search-hit") === highlight) CSS.highlights.delete("page-search-hit");
        for (const ancestor of folded) ancestor.classList.remove("search-reveal");
    }

    function show(): void {
        if (!selector || root.closest("[data-tabs-content][hidden]")) return;
        const inEditor = match.field !== "attribute" && (hit.kind === "editable" || hit.kind === "annotation");
        const editor = inEditor ? root.querySelector("[data-page-editor]") : null;
        const target = Array.from(root.querySelectorAll<HTMLElement>(selector))
            .find(candidate => !inEditor || !!editor && candidate.closest(".editor-document") === editor);
        if (!target) return;
        observer.disconnect();
        for (let ancestor = target.parentElement; ancestor && ancestor !== root; ancestor = ancestor.parentElement) {
            if (ancestor.hasAttribute("data-folded")) {
                ancestor.classList.add("search-reveal");
                folded.push(ancestor);
            }
        }
        const range = textRange(target, keyword);
        if (range) {
            highlight = new Highlight(range);
            CSS.highlights.set("page-search-hit", highlight);
        }
        else {
            target.classList.add("search-highlight");
            highlighted = target;
        }
        target.scrollIntoView({ block: "center", inline: "nearest" });
        if (range) for (let container = target.parentElement; container; container = container.parentElement) {
            if (container.scrollHeight <= container.clientHeight || !/^(auto|scroll)$/.test(getComputedStyle(container).overflowY)) continue;
            const view = container.getBoundingClientRect(), bounds = range.getBoundingClientRect();
            if (bounds.top < view.top || bounds.bottom > view.bottom)
                container.scrollTop += (bounds.top + bounds.bottom - view.top - view.bottom) / 2;
        }
        clearTimeout(timer);
        timer = setTimeout(finish, 2000);
    }

    function finish(): void {
        cleanup();
        if (searchHits.get(tabId) === hit) searchHits.delete(tabId);
    }

    const observer = new MutationObserver(show);
    observer.observe(root.closest("[data-tabs-content]") ?? root, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    queueMicrotask(() => {
        if (searchHits.get(tabId) === hit) show();
    });
    return cleanup;
}