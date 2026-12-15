import { mount, unmount } from "svelte";
import { type NodeViewRenderer } from "@tiptap/core";
import { readBlockView, viewBlockHeight, type BlockView } from "../../../shared/workspace/viewBlock";
import * as pageSession from "../Knowledge/pageSession.svelte";
import * as feedback from "../Knowledge/feedback.svelte";
import { syncViewOwners } from "../Knowledge/pageSessions";
import { pendingViewSettings, stageViewSettings } from "../Knowledge/viewBlockState";
import { BlockSelection } from "./blockSelection";
import InlineView from "./InlineView.svelte";

export function viewNodes(options: {
    session: pageSession.PageSession; pageId: string; readonly: () => boolean;
    inserted: (id: string) => boolean; expand: (id: string) => void; scroller: HTMLElement | null;
}): NodeViewRenderer {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- The viewport observers own this queue.
    const waiting = new Map<Element, () => void>();
    let observer: IntersectionObserver | undefined;
    let resize: ResizeObserver | undefined, margin = 0;
    function updateViewport(): void {
        const height = options.scroller?.clientHeight || window.innerHeight;
        if (height === margin && observer) return;
        margin = height;
        observer?.disconnect();
        observer = new IntersectionObserver(entries => {
            for (const entry of entries) if (entry.isIntersecting) waiting.get(entry.target)?.();
        }, { root: options.scroller, rootMargin: `${margin}px 0px` });
        for (const element of waiting.keys()) observer.observe(element);
    }
    function forget(element: Element): void {
        if (!waiting.delete(element)) return;
        observer?.unobserve(element);
        if (waiting.size) return;
        observer?.disconnect();
        resize?.disconnect();
        observer = resize = undefined;
    }
    return ({ node: initial, view, getPos }) => {
        const dom = document.createElement("div"), id = initial.attrs.blockId as string;
        const source = { kind: "page", id: options.pageId } as const;
        let node = initial;
        let block = $state.raw(readBlockView(initial.attrs.view));
        let component: ReturnType<typeof InlineView> | undefined;
        let first = options.inserted(id), disposed = false;
        dom.className = "view-block";
        dom.dataset.editorUi = "";
        dom.dataset.kind = "view";
        dom.dataset.blockId = id;
        dom.contentEditable = "false";
        function height(preview?: number): void {
            dom.style.height = (preview ?? block.height ?? viewBlockHeight) + "px";
        }
        height();
        function select(): void {
            const pos = getPos();
            if (pos === undefined) return;
            view.dispatch(view.state.tr.setSelection(new BlockSelection(view.state.doc, pos, pos)));
            view.focus();
        }
        function change(next: BlockView): void {
            const pos = getPos();
            if (pos === undefined || options.readonly() || view.composing) return;
            if (options.session.source.kind !== "page" || options.session.source.id !== options.pageId) {
                const previous = options.session.state.page?.blocks[id];
                if (previous) void feedback.perform(async () => {
                    const saving = options.session.action((token, writeId) => window.api.pages.commitEdit({
                        pageId: options.pageId, batch: 0, blocks: [{ ...previous, payload: { ...previous.payload, view: next } }]
                    }, source, token, writeId));
                    const finish = stageViewSettings(id, next);
                    try {
                        await saving;
                        await syncViewOwners(id, options.session.tabId);
                    }
                    finally {
                        await finish();
                    }
                });
                return;
            }
            options.session.checkpoint();
            view.dispatch(view.state.tr.setNodeAttribute(pos, "view", next));
            options.session.checkpoint();
            const saving = options.session.flush(), finish = stageViewSettings(id, next);
            void saving.then(async saved => {
                if (saved) await syncViewOwners(id, options.session.tabId);
            }).finally(finish);
        }
        function reveal(): void {
            if (disposed || component) return;
            forget(dom);
            component = mount(InlineView, { target: dom, props: {
                tabId: options.session.tabId, pageId: options.pageId, blockId: id, source,
                getBlock: () => pendingViewSettings(id) ?? block,
                isReadOnly: () => options.readonly(),
                initialFilter: first, initialDefinitions: options.session.state.definitions,
                onsettings: change, onexpand: () => options.expand(id), onexit: select,
                onundo: direction => void options.session.undo(direction, source), onpreview: height,
                onremove: () => {
                    if (!options.readonly()) void feedback.perform(() => options.session.action((token, writeId) =>
                        window.api.pages.deleteBlock({ pageId: options.pageId, blockId: id }, source, token, writeId)));
                }
            } });
            first = false;
        }
        function focus(): void {
            reveal();
            component?.focusView();
        }
        dom.addEventListener("labloom-focus-view", focus);
        const frame = requestAnimationFrame(() => {
            if (disposed || component) return;
            if (first) {
                reveal();
                return;
            }
            waiting.set(dom, reveal);
            updateViewport();
            observer!.observe(dom);
            if (!resize) {
                resize = new ResizeObserver(updateViewport);
                resize.observe(options.scroller ?? document.documentElement);
            }
        });
        return {
            dom,
            stopEvent: () => true,
            ignoreMutation: () => true,
            update(next) {
                if (next.type !== node.type || next.attrs.blockId !== id) return false;
                const changed = next.attrs.view !== node.attrs.view;
                node = next;
                if (changed) {
                    block = readBlockView(next.attrs.view);
                    height();
                }
                return true;
            },
            destroy() {
                disposed = true;
                cancelAnimationFrame(frame);
                forget(dom);
                if (component) void unmount(component);
            }
        };
    };
}