import { mount, unmount } from "svelte";
import { type NodeViewRenderer } from "@tiptap/core";
import { type CodeLanguage } from "../../../shared/content/codeLanguages";
import { syntax, tokenizer, type HighlightResult } from "./codeHighlight";
import { selectionIn } from "./transactions";
import { formulaRenderTask } from "./formulaRender";
import * as feedback from "../Knowledge/feedback.svelte";
import CodeTools from "./CodeTools.svelte";
import SourcePreview, { type PreviewContent } from "./SourcePreview.svelte";

export const render: NodeViewRenderer = ({ node: initial, view, getPos, editor, decorations }) => {
    let node = initial;
    const formula = node.type.name === "formulaBlock";
    let language = $state<CodeLanguage | null>(node.attrs.language);
    const dom = document.createElement("div"), contentDOM = document.createElement("div"), controls = document.createElement("div");
    dom.spellcheck = false;
    dom.dataset.kind = formula ? "formula" : "code";
    dom.dataset.blockId = node.attrs.blockId;
    contentDOM.className = "code-content";
    controls.contentEditable = "false";
    controls.dataset.editorUi = "";
    controls.className = "code-controls";
    dom.append(controls, contentDOM);
    const text = (atoms: boolean): string => node.content.content.map(line => line.textBetween(0, line.content.size, "", leaf =>
        atoms ? "\ufffc" : leaf.attrs.label ?? "")).join("\n");
    let output = $state.raw<PreviewContent>({});
    let previous: Pick<PreviewContent, "html"> = {};
    let active = $state(decorations.some(decoration => decoration.spec.sourceActive));
    const component = !formula && mount(CodeTools, { target: controls, props: {
        getLanguage: () => language,
        writable: () => view.editable,
        restore: () => {
            if (!editor.isDestroyed) view.focus();
        },
        copy: () => {
            void feedback.perform(() => navigator.clipboard.writeText(text(false)));
        },
        choose: value => {
            const pos = getPos();
            if (pos !== undefined && view.editable && !view.composing) view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, language: value }));
        }
    } });
    const preview = document.createElement("div");
    const formulaTask = formula ? formulaRenderTask(dom) : undefined;
    preview.className = "source-preview-shell";
    preview.dataset.editorUi = "";
    preview.contentEditable = "false";
    let invalid: ReturnType<typeof setTimeout> | undefined;
    let mounted: ReturnType<typeof SourcePreview> | undefined;
    function present(result: PreviewContent): void {
        if (result.html) previous = { html: result.html };
        else if (!result.error) previous = {};
        output = result;
        dom.classList.toggle("source-error", result.error !== undefined);
        if (formula) showPreview(true);
    }
    function refreshFormula(ms = 0): void {
        if (!formulaTask) return;
        clearTimeout(invalid);
        const source = text(false);
        formulaTask.cancel();
        if (!source) {
            present({ empty: true });
            return;
        }
        const submit = (): void => formulaTask.submit({ source, display: true, accept: present });
        if (ms) invalid = setTimeout(submit, ms);
        else submit();
    }
    function showPreview(show: boolean): void {
        if (show) {
            if (mounted) return;
            dom.append(preview);
            dom.classList.add("source-block");
            mounted = mount(SourcePreview, { target: preview, props: {
                getContent: () => active && view.editable && output.error !== undefined ? { ...output, ...previous } : output
            } });
        }
        else if (mounted) {
            void unmount(mounted);
            mounted = undefined;
            preview.remove();
            dom.classList.remove("source-block", "source-error");
        }
    }
    preview.addEventListener("click", event => {
        if (!view.editable || (event.target as Element).closest(".preview-error")) return;
        const pos = getPos();
        if (pos === undefined) return;
        view.dispatch(selectionIn(view.state.tr, pos + 2));
        view.focus();
    });
    const pane = view.dom.closest<HTMLElement>("[data-tabs-content]") ?? window;
    let worker: ReturnType<typeof tokenizer> | undefined;
    let visible = false, queued = false, alive = true, version = 0, first = -1, last = -1, source = node;
    function receive(result: HighlightResult): void {
        const pos = getPos();
        if (!alive || result.version !== version || pos === undefined || view.state.doc.nodeAt(pos) !== node) return;
        view.dispatch(view.state.tr.setMeta(syntax, { start: pos + 2, end: pos + node.nodeSize - 2, tokens: result.tokens }));
    }
    function update(): void {
        queued = false;
        if (!alive || editor.isDestroyed || !visible) return;
        const line = contentDOM.firstElementChild;
        if (!line || !language) return;
        const rect = contentDOM.getBoundingClientRect(), viewport = pane instanceof HTMLElement ? pane.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
        const height = parseFloat(getComputedStyle(line).lineHeight);
        const a = Math.max(0, Math.floor((viewport.top - rect.top) / height) - 4), b = Math.max(a + 1, Math.ceil((viewport.bottom - rect.top) / height) + 4);
        if (source === node && a === first && b === last) return;
        source = node;
        first = a;
        last = b;
        worker ??= tokenizer(receive);
        worker.send({ version: ++version, language: node.attrs.language, text: text(true), first, last });
    }
    function schedule(): void {
        if (!queued) {
            queued = true;
            queueMicrotask(update);
        }
    }
    const observer = formula ? undefined : new IntersectionObserver(entries => {
        visible = entries[0].isIntersecting;
        if (visible) {
            pane.addEventListener("scroll", schedule, { passive: true });
            schedule();
        }
        else pane.removeEventListener("scroll", schedule);
    });
    observer?.observe(dom);
    const size = formula ? undefined : new ResizeObserver(schedule);
    size?.observe(contentDOM);
    if (formula) {
        dom.append(preview);
        dom.classList.add("source-block");
        refreshFormula();
    }
    return { dom, contentDOM, ignoreMutation: mutation => mutation.type !== "selection" && (mutation.target === dom || controls.contains(mutation.target) || preview.contains(mutation.target)),
        stopEvent: event => event.target instanceof globalThis.Node && (controls.contains(event.target) || preview.contains(event.target) && event.type === "click"),
        update(next, decorations) {
            if (next.type !== node.type || next.attrs.blockId !== node.attrs.blockId) return false;
            active = decorations.some(decoration => decoration.spec.sourceActive);
            if (next !== node) {
                version++;
                node = next;
                language = next.attrs.language;
                if (formula) refreshFormula(300);
                if (!formula && !language) {
                    worker?.close();
                    worker = undefined;
                    first = -1;
                    const current = version;
                    queueMicrotask(() => {
                        if (alive) receive({ id: 0, version: current, tokens: [] });
                    });
                }
                else if (!formula) schedule();
            }
            return true;
        },
        destroy() {
            alive = false;
            observer?.disconnect();
            size?.disconnect();
            pane.removeEventListener("scroll", schedule);
            worker?.close();
            clearTimeout(invalid);
            formulaTask?.cancel();
            if (component) void unmount(component);
            if (mounted) void unmount(mounted);
        }
    };
};