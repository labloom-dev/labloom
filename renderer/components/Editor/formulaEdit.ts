import { TextSelection, type EditorState } from "@tiptap/pm/state";
import { allowsInlineFormula, validFormulaSource } from "../../../shared/content/blocks";
import { kindOf } from "./document";
import { located } from "./transactions";

export function formulaField(state: EditorState, from: number, to: number): boolean {
    const start = state.doc.resolve(from), end = state.doc.resolve(to);
    if (!start.sameParent(end) || !start.parent.type.contentMatch.matchType(state.schema.nodes.formula)) return false;
    const loc = located(state, from);
    return !!loc && (kindOf(loc.node) === "table" || allowsInlineFormula(kindOf(loc.node)));
}

export function formulaSelection(state: EditorState): string | undefined {
    const { selection, doc } = state;
    if (!(selection instanceof TextSelection) || selection.empty || !formulaField(state, selection.from, selection.to)) return;
    let simple = true;
    doc.nodesBetween(selection.from, selection.to, node => {
        if (node.isInline && !node.isText) simple = false;
    });
    const source = simple && doc.textBetween(selection.from, selection.to);
    return validFormulaSource(source) ? source : undefined;
}