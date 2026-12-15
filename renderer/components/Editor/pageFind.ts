import { type Node as DocNode } from "@tiptap/pm/model";
import { type EditorView } from "@tiptap/pm/view";
import { blockPosition, rowAtHeight } from "./pagePointer";

export type Match = { from: number; to: number; formula?: boolean };

export function findInDocument(doc: DocNode, query: string): Match[] {
    if (!query) return [];
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
    const found: Match[] = [];
    doc.descendants((node, pos, parent) => {
        if (node.type.name === "view" || node.type.name === "blocked_reference") return false;
        if (node.type.name === "mediaBlock" && !node.firstChild?.content.content.some(child => child.type.name === "formula")) return false;
        if (!node.isTextblock) return;
        const atoms: { start: number; end: number; offset: number }[] = [];
        let text = "";
        node.forEach((child, offset) => {
            if (child.type.name === "formula") {
                const source = child.attrs.source as string;
                atoms.push({ start: text.length, end: text.length + source.length, offset });
                text += source;
            }
            else text += child.isText ? child.text : "\n";
        });
        function position(index: number, end: boolean): number {
            let shift = 0;
            for (const atom of atoms) {
                if (index < atom.start || end && index === atom.start) break;
                if (index < atom.end || end && index === atom.end) return pos + 1 + atom.offset + Number(end);
                shift += atom.end - atom.start - 1;
            }
            return pos + 1 + index - shift;
        }
        for (let hit = pattern.exec(text); hit; hit = pattern.exec(text)) {
            const from = position(hit.index, false), to = position(hit.index + hit[0].length, true);
            const last = found.at(-1);
            if (last?.from === from && last.to === to) continue;
            const formula = to === from + 1 && node.nodeAt(from - pos - 1)?.type.name === "formula";
            if (parent?.type.name === "mediaBlock" && !formula) continue;
            found.push(formula ? { from, to, formula } : { from, to });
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

export function sourceAtMatch(view: EditorView, match: Match): HTMLElement | null {
    const at = view.state.doc.resolve(match.from);
    for (let depth = at.depth; depth > 0; depth--) {
        const node = at.node(depth);
        if (node.type.name === "formulaBlock" || node.type.name === "codeBlock" && node.attrs.language === "mermaid")
            return view.nodeDOM(at.before(depth)) as HTMLElement | null;
    }
    return null;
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
    let formulas: HTMLElement[] = [];

    function clear(): void {
        for (const range of ranges) ordinary.delete(range);
        if (selected) active.delete(selected);
        ranges = [];
        selected = undefined;
        for (const formula of formulas) formula.classList.remove("formula-found", "formula-found-current");
        formulas = [];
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
            if (match.formula) {
                const formula = view.nodeDOM(match.from);
                if (formula instanceof HTMLElement) {
                    formula.classList.add(current === index ? "formula-found-current" : "formula-found");
                    formulas.push(formula);
                }
            }
            else if (current === index) {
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