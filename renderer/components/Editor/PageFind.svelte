<div class="find-dock">
    <div class="ui-popup page-find" bind:this={bar} role="search" aria-label={t("pageFind.query")}>
        <Input
            search
            label={t("pageFind.query")}
            placeholder={t("pageFind.query")}
            clearLabel={t("keybindings.clear")}
            bind:input
            value={query}
            oninput={updateQuery}
            inputProps={{ onkeydown: keys, "data-page-find": true }}
        />
        <span class="find-count" role="status">{t("pageFind.count", { current: index + 1, total: matches.length })}</span>
        <IconButton icon="arrow-up" label={t("pageFind.previous")} disabled={!matches.length} onclick={() => move(-1)} />
        <IconButton icon="arrow-down" label={t("pageFind.next")} disabled={!matches.length} onclick={() => move(1)} />
        <IconButton icon="close" label={t("pageFind.close")} onclick={close} />
    </div>
</div>


<style>
    .find-dock {
        position: sticky;
        inset-block-start: 0;
        z-index: 4;
        block-size: 0;
        display: flex;
        flex: none;
        justify-content: flex-end;
        pointer-events: none;
    }
    .page-find {
        align-self: flex-start;
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto auto auto auto;
        align-items: center;
        gap: var(--ui-space-1);
        inline-size: min(100%, var(--ui-editor-find-width));
        margin-block-start: var(--ui-space-1);
        margin-inline-end: var(--ui-space-3);
        padding: var(--ui-space-1);
        pointer-events: auto;
        user-select: none;
    }
    .find-count {
        min-inline-size: max-content;
        font-size: var(--ui-font-small);
        color: var(--ui-text-secondary);
        padding-inline: var(--ui-space-1);
    }
</style>


<script lang="ts">
    import { onMount, untrack } from "svelte";
    import { type Editor } from "@tiptap/core";
    import { type Node as DocNode } from "@tiptap/pm/model";
    import { type Transaction } from "@tiptap/pm/state";
    import { isComposingKey } from "../../../shared/content/commands";
    import { pressedStep } from "../../keys";
    import { t } from "../../i18n.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Input from "../base/Input.svelte";
    import { findInDocument, matchIndex, matchRange, pageHighlights, sourceAtMatch, type Match } from "./pageFind";

    type Props = {
        editor: Editor;
        initialQuery: string;
        onquery: (value: string) => void;
        onmatch: (match: Match, select: boolean) => void;
        onclose: () => void;
    };

    let { editor, initialQuery, onquery, onmatch, onclose }: Props = $props();
    let input = $state<HTMLInputElement>();
    let bar: HTMLElement;
    let query = $state(untrack(() => initialQuery));
    let matches = $state.raw<Match[]>([]);
    let index = $state(-1);
    let scanned: DocNode | undefined;
    let anchor: number | undefined;
    let viewport: HTMLElement | null = null;
    let frame = 0;
    let source: HTMLElement | null = null;
    const highlights = pageHighlights();

    export function focusInput(): void {
        input?.focus({ preventScroll: true });
        input?.select();
    }
    function viewArea(): DOMRect {
        return viewport?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
    }
    function paint(): void {
        if (editor.isDestroyed) return;
        highlights.show(editor.view, viewArea(), matches, index);
    }
    function revealSource(match?: Match): void {
        const next = match ? sourceAtMatch(editor.view, match) : null;
        if (source === next) return;
        source?.classList.remove("source-found");
        next?.classList.add("source-found");
        source = next;
    }
    function selectMatch(): void {
        const match = matches[index];
        if (!match) {
            revealSource();
            paint();
            return;
        }
        anchor = match.from;
        onmatch(match, false);
        revealSource(match);
        const area = viewArea(), rect = matchRange(editor.view, match).getBoundingClientRect();
        const top = Math.max(area.top, bar.getBoundingClientRect().bottom);
        if (rect.top < top || rect.bottom > area.bottom) {
            viewport?.scrollBy({ top: rect.top - top - (area.bottom - top - rect.height) / 2, behavior: "instant" });
        }
        paint();
    }
    function scan(jump = false): void {
        if (editor.isDestroyed) return;
        scanned = editor.state.doc;
        matches = findInDocument(scanned, query);
        const near = matchIndex(matches, anchor ?? editor.state.selection.from);
        index = matches.length ? near % matches.length : -1;
        if (jump) selectMatch();
        else {
            revealSource(matches[index]);
            paint();
        }
    }
    function updateQuery(value: string): void {
        query = value;
        onquery(value);
        scan(true);
    }
    function move(delta: -1 | 1): void {
        if (scanned !== editor.state.doc) scan();
        if (!matches.length) return;
        index = (index + delta + matches.length) % matches.length;
        selectMatch();
    }
    function close(): void {
        if (scanned !== editor.state.doc) scan();
        const match = matches[index];
        if (match && !sourceAtMatch(editor.view, match)) onmatch(match, true);
        revealSource();
        onclose();
    }
    function keys(event: KeyboardEvent): void {
        if (isComposingKey(event)) return;
        const key = pressedStep(event);
        if (key === "Escape") close();
        else if (key === "Enter" || key === "Shift+Enter") move(key === "Enter" ? 1 : -1);
        else return;
        event.preventDefault();
        event.stopPropagation();
    }
    function schedule(): void {
        if (frame) return;
        frame = requestAnimationFrame(() => {
            frame = 0;
            if (editor.isDestroyed) return;
            if (scanned !== editor.state.doc) scan();
            else paint();
        });
    }
    function onTransaction({ transaction }: { transaction: Transaction }): void {
        if (scanned !== editor.state.doc) {
            if (anchor !== undefined && transaction.docChanged) anchor = transaction.mapping.map(anchor);
            schedule();
        }
    }
    onMount(() => {
        viewport = editor.view.dom.closest<HTMLElement>("[data-tabs-content]");
        viewport?.addEventListener("scroll", schedule, { capture: true, passive: true });
        const resize = new ResizeObserver(schedule);
        if (viewport) resize.observe(viewport);
        else window.addEventListener("resize", schedule);
        editor.on("transaction", onTransaction);
        scan(!!query);
        focusInput();
        return () => {
            cancelAnimationFrame(frame);
            resize.disconnect();
            window.removeEventListener("resize", schedule);
            viewport?.removeEventListener("scroll", schedule, true);
            editor.off("transaction", onTransaction);
            highlights.clear();
            revealSource();
        };
    });
</script>