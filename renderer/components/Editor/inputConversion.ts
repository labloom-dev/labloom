import { Fragment } from "@tiptap/pm/model";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { type ContentBlockKind, type InlineNode } from "../../../shared/types/content";
import { blankBlock, canNest, codeLines, isSourceLine } from "./document";
import { formulaField } from "./formulaEdit";
import { located, selectionIn } from "./transactions";

const prefixes: Record<string, ContentBlockKind> = { "# ": "heading_1", "## ": "heading_2", "### ": "heading_3",
    "- ": "unordered_list", "* ": "unordered_list", "+ ": "unordered_list", "> ": "blockquote", "```": "code", "$$": "formula", "---": "hr" };

export type InputAction = ContentBlockKind | "inline" | { from: number; source: string };

function typedFormula(state: EditorState, from: number, text: string): InputAction | undefined {
    if (text && !text.endsWith("$") || !formulaField(state, from, from)) return;
    const at = state.doc.resolve(from);
    const prefix = at.parent.textBetween(0, at.parentOffset, "\n", "\n") + text;
    const close = prefix.length - 1;
    if (prefix[close] !== "$" || prefix[close - 1] === "\\" || /\s/u.test(prefix[close - 1] ?? "")) return;
    let open = prefix.lastIndexOf("$", close - 1);
    while (open > 0 && prefix[open - 1] === "\\") open = prefix.lastIndexOf("$", open - 1);
    if (open < 0 || close - open < 2 || /\s/u.test(prefix[open + 1])) return;
    const source = prefix.slice(open + 1, close);
    if (/[\r\n\u2028\u2029]/u.test(source)) return;
    const start = at.start() + open;
    const mark = state.schema.marks.code;
    if (mark.isInSet(state.storedMarks ?? at.marks()) || state.doc.rangeHasMark(Math.min(start, from), from, mark)) return;
    return { from: start, source };
}

export function inputAction(state: EditorState, from: number, to: number, text: string): InputAction | undefined {
    const at = state.doc.resolve(from), loc = located(state, from);
    if (!loc || from !== to || !at.parent.inlineContent || isSourceLine(at.parent)) return;
    if (at.parent.type.contentMatch.matchType(state.schema.nodes.inlineReference) &&
        (at.parent.textBetween(Math.max(0, at.parentOffset - 2), at.parentOffset, "", "\n") + text).endsWith("[[")) return "inline";
    if (loc.node.attrs.kind !== "paragraph" || ![" ", "-", "`", "$", ""].includes(text.slice(-1))) return typedFormula(state, from, text);
    const prefix = at.parent.textBetween(0, at.parentOffset, "", "\n") + text;
    const kind = /^\d+\. $/u.test(prefix) ? "ordered_list" : prefixes[prefix];
    if (kind && (loc.node.childCount === 1 || canNest(kind)) && (kind !== "formula" || at.parentOffset === at.parent.content.size &&
        !state.schema.marks.code.isInSet(state.storedMarks ?? at.marks()))) return kind;
    return typedFormula(state, from, text);
}

export function convertPrefix(state: EditorState, kind: ContentBlockKind): Transaction {
    const { pos, node } = located(state)!, field = node.firstChild!;
    const rest = field.copy(field.content.cut(state.selection.$head.parentOffset));
    const tr = state.tr;
    if (kind === "hr") {
        const rule = state.schema.nodes.hr.create({ blockId: node.attrs.blockId });
        const next = blankBlock(state.schema).copy(Fragment.from(rest));
        tr.replaceWith(pos, pos + node.nodeSize, [rule, next]);
        return selectionIn(tr, pos + rule.nodeSize + 2);
    }
    const converted = kind === "code" || kind === "formula" ? state.schema.nodeFromJSON({ type: kind === "code" ? "codeBlock" : "formulaBlock", attrs: { blockId: node.attrs.blockId },
        content: codeLines((rest.content.toJSON() ?? []) as InlineNode[], kind === "formula" ? "formulaLine" : "codeLine") }) :
        node.type.create({ ...node.attrs, kind }, node.content.replaceChild(0, rest));
    return selectionIn(tr.replaceWith(pos, pos + node.nodeSize, converted), pos + 2);
}

export function restoreLiteral(state: EditorState, before: EditorState): Transaction {
    const { doc } = state, from = doc.content.findDiffStart(before.doc.content)!;
    const end = doc.content.findDiffEnd(before.doc.content)!;
    const overlap = Math.max(0, from - Math.min(end.a, end.b));
    const tr = state.tr.replace(from, end.a + overlap, before.doc.slice(from, end.b + overlap));
    return tr.setSelection(TextSelection.create(tr.doc, before.selection.head));
}