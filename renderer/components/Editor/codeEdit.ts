import { blockShortcuts } from "../../../shared/content/commands";
import { primaryModifier, otherModifier, localShortcut } from "../../keys";
import { Fragment, Slice } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { type EditorView } from "@tiptap/pm/view";
import { blankBlock, isSourceLine, kindOf } from "./document";
import { located, selectionIn } from "./transactions";

export function pasteCode(view: EditorView, text: string): void {
    const { schema, tr, selection } = view.state;
    const type = selection.$head.parent.type;
    const lines = text.split(/\r\n?|\n/u).map(line => type.create(null, line ? schema.text(line) : undefined));
    view.dispatch(tr.replaceSelection(new Slice(Fragment.fromArray(lines), 1, 1)).setStoredMarks([]).scrollIntoView());
}
export function codeKeys(view: EditorView, event: KeyboardEvent, indent: number): boolean {
    const { state } = view, loc = located(state);
    if (!loc) return false;
    const { $from, $to } = state.selection, depth = $from.depth - 1;
    if (!isSourceLine($from.parent) || $from.parent.type !== $to.parent.type || $to.node(depth) !== loc.node) return false;
    if (kindOf(loc.node) === "code" && localShortcut(event, blockShortcuts.language)) {
        (view.nodeDOM(loc.pos) as HTMLElement)?.querySelector<HTMLButtonElement>(".code-language")?.click();
        return true;
    }
    if (!view.editable) return false;
    if (primaryModifier(event) || otherModifier(event) || event.altKey) return false;
    const tr = state.tr;
    if (event.key === "Enter") {
        tr.deleteSelection();
        tr.split(tr.selection.from);
    }
    else if (event.key === "Tab") {
        const spaces = " ".repeat(indent);
        if (!event.shiftKey && state.selection.empty) tr.replaceSelectionWith(state.schema.text(spaces), false);
        else {
            const first = $from.index(depth), last = $to.index(depth) - ($from.index(depth) !== $to.index(depth) && $to.parentOffset === 0 ? 1 : 0);
            let start = $from.start();
            for (let i = first; i <= last; i++) {
                const line = loc.node.child(i), pos = tr.mapping.map(start);
                if (event.shiftKey) {
                    const length = /^(?:\t| +)/u.exec(line.textContent.slice(0, indent))?.[0].length ?? 0;
                    if (length) tr.delete(pos, pos + length);
                }
                else tr.insertText(spaces, pos);
                start += line.nodeSize;
            }
            tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(state.selection.anchor), tr.mapping.map(state.selection.head)));
        }
    }
    else if (event.key === "ArrowDown" && !event.shiftKey && state.selection.empty && $from.index(depth) === loc.node.childCount - 1) {
        const end = loc.pos + loc.node.nodeSize;
        if (!TextSelection.findFrom(state.doc.resolve(end), 1)) tr.insert(end, blankBlock(state.schema));
        selectionIn(tr, end + 1);
    }
    else return false;
    view.dispatch(tr.scrollIntoView());
    return true;
}