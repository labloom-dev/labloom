import { mount, unmount } from "svelte";
import { type NodeViewRenderer } from "@tiptap/core";
import { NodeSelection, Plugin, PluginKey, TextSelection, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { validFormulaSource } from "../../../shared/content/blocks";
import { isComposingKey } from "../../../shared/content/commands";
import { formulaField } from "./formulaEdit";
import { formulaRenderTask, renderFormula, type FormulaResult } from "./formulaRender";
import FormulaInput from "./FormulaInput.svelte";
import FormulaError from "./FormulaError.svelte";

function paint(element: HTMLElement, source: string, result = source ? renderFormula(source, false) : null): string | undefined {
    element.classList.remove("formula-pending");
    element.classList.toggle("formula-invalid", !!result && "error" in result);
    if (result && "html" in result) element.innerHTML = result.html;
    else element.textContent = source || "\u200b";
    return result && "error" in result ? result.error : undefined;
}

type FormulaEditor = { from: number; to: number; existing: boolean; initial: string; draft?: HTMLElement };
const inputKey = new PluginKey<FormulaEditor | null>("inlineFormulaInput");
const previews = new WeakMap<HTMLElement, (source?: string) => void>();

export function openFormula(view: EditorView, from = view.state.selection.from, to = view.state.selection.to, initial = "", existing = false): boolean {
    if (!view.editable || view.composing || !formulaField(view.state, from, to)) return false;
    const draft = existing ? undefined : shell();
    if (draft) paint(draft, initial);
    view.dispatch(view.state.tr.setMeta(inputKey, { from, to, existing, initial, draft } satisfies FormulaEditor));
    return true;
}

function shell(): HTMLSpanElement {
    const dom = document.createElement("span");
    dom.className = "inline-formula";
    dom.dataset.editorUi = "";
    dom.contentEditable = "false";
    return dom;
}

export const inlineFormulaView: NodeViewRenderer = ({ node: initial, view }) => {
    const dom = shell();
    const render = formulaRenderTask(dom);
    let node = initial;
    let error: string | undefined;
    let tooltip: ReturnType<typeof FormulaError> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function closeTooltip(): void {
        clearTimeout(timer);
        if (tooltip) void unmount(tooltip);
        tooltip = undefined;
    }
    function leaveTooltip(): void {
        clearTimeout(timer);
        timer = setTimeout(closeTooltip, 200);
    }
    function preview(source = node.attrs.source as string): void {
        render.cancel();
        closeTooltip();
        error = paint(dom, source);
    }
    function schedule(): void {
        closeTooltip();
        const source = node.attrs.source as string;
        render.submit({ source, display: false, accept(result: FormulaResult) {
            error = paint(dom, source, result);
        } });
    }
    dom.addEventListener("pointerenter", () => {
        if (!error || inputKey.getState(view.state)) return;
        timer = setTimeout(() => {
            if (error) tooltip = mount(FormulaError, { target: view.dom.parentElement!, props: {
                anchor: dom, error, keep: () => clearTimeout(timer), leave: leaveTooltip, close: closeTooltip
            } });
        }, 300);
    });
    dom.addEventListener("pointerleave", leaveTooltip);
    previews.set(dom, preview);
    dom.classList.add("formula-pending");
    schedule();
    return { dom, ignoreMutation: mutation => mutation.type !== "selection", update(next) {
        if (next.type !== node.type) return false;
        if (next.attrs.source !== node.attrs.source) {
            node = next;
            schedule();
        }
        return true;
    }, destroy() {
        closeTooltip();
        render.cancel();
        previews.delete(dom);
    } };
};

function mapped(tr: Transaction, value: FormulaEditor | null): FormulaEditor | null {
    const meta = tr.getMeta(inputKey) as FormulaEditor | null | undefined;
    if (meta !== undefined) return meta;
    if (!value || !tr.docChanged) return value;
    const from = tr.mapping.mapResult(value.from, 1), to = tr.mapping.map(value.to, -1);
    if (value.existing && (from.deleted || tr.doc.nodeAt(from.pos)?.attrs.source !== value.initial)) return null;
    return { ...value, from: from.pos, to: Math.max(from.pos, to) };
}

export function formulaInput(checkpoint: () => void, composition: (active: boolean) => void): Plugin<FormulaEditor | null> {
    return new Plugin({ key: inputKey, state: { init: () => null, apply: mapped }, appendTransaction(_all, previous, next) {
        const start = previous.doc.content.findDiffStart(next.doc.content);
        if (start === null) return null;
        const end = previous.doc.content.findDiffEnd(next.doc.content)?.b ?? next.doc.content.size;
        const tr = next.tr;
        next.doc.nodesBetween(Math.min(start, end), Math.max(start, end), (node, pos) => {
            if (node.type.name === "formula" && node.marks.length) tr.setNodeMarkup(pos, undefined, node.attrs, []);
        });
        return tr.docChanged ? tr : null;
    }, props: {
        decorations(state) {
            const draft = inputKey.getState(state);
            return draft?.draft ? DecorationSet.create(state.doc, [Decoration.widget(draft.from, draft.draft, { side: -1 })]) : null;
        },
        handleKeyDown(view, event) {
            const { selection } = view.state;
            return event.key === "Enter" && !isComposingKey(event) && selection instanceof NodeSelection && selection.node.type.name === "formula" &&
                openFormula(view, selection.from, selection.to, selection.node.attrs.source, true);
        },
        handleClickOn(view, _pos, node, nodePos, _event, direct) {
            return direct && node.type.name === "formula" && openFormula(view, nodePos, nodePos + 1, node.attrs.source, true);
        }
    }, view(view) {
        let current: FormulaEditor | null = null;
        let component: ReturnType<typeof FormulaInput> | undefined;
        let element: HTMLElement | undefined;
        let composing = false;
        function composingInput(active: boolean): void {
            if (composing === active) return;
            composing = active;
            composition(active);
        }
        function close(): void {
            composingInput(false);
            if (element) previews.get(element)?.();
            element = undefined;
            if (component) void unmount(component);
            component = undefined;
        }
        function finish(save: boolean, focus: boolean, source: string): void {
            const edit = current;
            if (!edit) return;
            const { from, to, initial, existing } = edit;
            const valid = validFormulaSource(source);
            const changed = valid ? !existing || source !== initial : existing;
            const tr = view.state.tr.setMeta(inputKey, null);
            if (save && view.editable && changed && formulaField(view.state, from, to)) {
                checkpoint();
                if (valid) tr.replaceWith(from, to, view.state.schema.nodes.formula.create({ source }));
                else tr.delete(from, to);
                if (focus) tr.setSelection(TextSelection.create(tr.doc, from + Number(valid)));
                view.dispatch(tr);
                checkpoint();
            }
            else view.dispatch(tr);
            if (focus) view.focus();
        }
        return { update(view) {
            const edit = inputKey.getState(view.state) ?? null;
            if (!view.editable && edit) {
                close();
                current = null;
                queueMicrotask(() => {
                    if (!view.isDestroyed && inputKey.getState(view.state)) view.dispatch(view.state.tr.setMeta(inputKey, null));
                });
                return;
            }
            if (edit === current) return;
            if (edit && current && edit.initial === current.initial && edit.existing === current.existing && edit.draft === current.draft) {
                current = edit;
                return;
            }
            close();
            current = edit;
            if (!edit) return;
            element = edit.draft ?? view.nodeDOM(edit.from) as HTMLElement | undefined;
            const anchor = { getBoundingClientRect: () => element?.getBoundingClientRect() ?? new DOMRect() };
            component = mount(FormulaInput, { target: view.dom.parentElement!, props: { anchor, initial: edit.initial,
                change(source) {
                    if (!current || !element) return;
                    if (current.draft) paint(element, source);
                    else previews.get(element)?.(source);
                }, finish, composition: composingInput } });
        }, destroy: close };
    } });
}