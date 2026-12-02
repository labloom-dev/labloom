import { type Node as DocNode } from "@tiptap/pm/model";
import { type EditorView } from "@tiptap/pm/view";
import { blockPosition, rowAtHeight } from "./pagePointer";

export type Match = { from: number; to: number };

export function findInDocument(doc: DocNode, query: string): Match[] {
    if (!query) return [];
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
    const found: Match[] = [];
    doc.descendants((node, pos) => {
        if (node.type.name === "mediaBlock" || node.type.name === "view" || node.type.name === "blocked_reference") return false;
        if (!node.isTextblock) return;
        const text = node.childCount === 1 && node.firstChild?.isText
            ? node.firstChild.text!
            : node.textBetween(0, node.content.size, "\n", "\n");
        for (let hit = pattern.exec(text); hit; hit = pattern.exec(text)) {
            const from = pos + 1 + hit.index;
            found.push({ from, to: from + hit[0].length });
        }
        return false;
    });
    return found;
}

export function matchIndex(matches: readonly Match[], pos: number): number {
    let first = 0, last = matches.length;
    while (first < last) {
        const middle = (first + last) >>> 1;
        if (matches[middle].to <= pos) first = middle + 1;
        else last = middle;
    }
    return first;
}

export function matchRange(view: EditorView, match: Match): Range {
    const start = view.domAtPos(match.from, 1), end = view.domAtPos(match.to, -1);
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return range;
}

const matchName = "labloom-page-match", activeName = "labloom-current-match";

export function pageHighlights(): { show: (view: EditorView, area: DOMRect, matches: readonly Match[], current: number) => void; clear: () => void } {
    const registry = CSS.highlights;
    const ordinary = registry.get(matchName) ?? new Highlight();
    const active = registry.get(activeName) ?? new Highlight();
    registry.set(matchName, ordinary);
    registry.set(activeName, active);
    active.priority = 1;
    let ranges: Range[] = [], selected: Range | undefined;

    function clear(): void {
        for (const range of ranges) ordinary.delete(range);
        if (selected) active.delete(selected);
        ranges = [];
        selected = undefined;
    }

    function show(view: EditorView, area: DOMRect, matches: readonly Match[], current: number): void {
        clear();
        if (!matches.length || !area.height || !view.dom.isConnected || view.dom.closest("[data-tabs-content][hidden]")) return;
        const doc = view.state.doc, box = view.dom.getBoundingClientRect();
        const top = Math.max(box.top, area.top - 32), bottom = Math.min(box.bottom, area.bottom + 32);
        if (bottom <= top) return;
        const from = blockPosition(view, rowAtHeight(view, top)), end = blockPosition(view, rowAtHeight(view, bottom - 1));
        const node = doc.nodeAt(end);
        const limit = end + (node?.type.name === "pageBlock" ? node.firstChild!.nodeSize + 1 : node?.nodeSize ?? 1);
        for (let index = matchIndex(matches, from); index < matches.length && matches[index].from < limit; index++) {
            const match = matches[index], resolved = doc.resolve(match.from);
            let hiddenEnd: number | undefined;
            for (let depth = 1; depth < resolved.depth; depth++) {
                if (resolved.node(depth).attrs.collapsed && resolved.index(depth) > 0) {
                    hiddenEnd = resolved.after(depth);
                    break;
                }
            }
            if (hiddenEnd !== undefined) {
                index = matchIndex(matches, hiddenEnd) - 1;
                continue;
            }
            const range = matchRange(view, match), bounds = range.getBoundingClientRect();
            if (!bounds.height || bounds.bottom < top || bounds.top > bottom) continue;
            if (current === index) {
                selected = range;
                active.add(range);
            }
            else {
                ranges.push(range);
                ordinary.add(range);
            }
        }
    }
    return { show, clear };
}