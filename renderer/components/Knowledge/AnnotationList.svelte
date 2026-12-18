<div
    class="annotation-list"
    role="listbox"
    tabindex={rows.length ? 0 : -1}
    aria-label={t("reader.annotations")}
    aria-activedescendant={selectedIndex >= start && selectedIndex < end ? uid + selectedId : undefined}
    bind:this={list}
    bind:clientHeight={height}
    onscroll={event => {
        if (visible) scroll = event.currentTarget.scrollTop;
    }}
    onkeydown={keys}
>
    {#if rows.length}
        <div aria-hidden="true" style:height={windowTop + "px"}></div>
        {#each rows.slice(start, end) as item, index (item.id)}
            {#if start + index === groupStart}
                <div class="annotation-group-heading" style:height={headingHeight + "px"}>
                    {t("reader.removedAnnotations", { count: removedItems.length })}
                </div>
            {/if}
            <div
                role="option"
                tabindex="-1"
                id={uid + item.id}
                data-annotation-id={item.id}
                data-page-number={item.pageNumber}
                aria-posinset={start + index + 1}
                aria-setsize={rows.length}
                aria-selected={item.id === selectedId}
                class="annotation-row"
                class:selected={item.id === selectedId}
                class:removed-annotation={start + index >= groupStart}
                style:height={rowHeight + "px"}
                onclick={() => {
                    list.focus({ preventScroll: true });
                    onselect(item);
                }}
                ondblclick={() => edit(item)}
                oncontextmenu={event => {
                    event.preventDefault();
                    context(item, event.clientX, event.clientY);
                }}
            >
                <span class="annotation-page"><span
                    class="swatch"
                    style:background={annotationColors[item.color].value}
                    aria-label={t(`color.${item.color}`)}
                    role="img"
                ></span>
                    {t("reader.annotationPage", { page: item.pageNumber })}</span>
                <span class="annotation-quote">{item.quote || t("reader.areaHighlight")}</span>
                {#if item.hasText}<span class="annotation-excerpt">{item.excerpt}</span>{/if}
            </div>
        {/each}
        <div aria-hidden="true" style:height={windowBottom + "px"}></div>
    {:else}
        <div data-paragraph>{t("reader.noAnnotations")}</div>
    {/if}
</div>
{#if visible}
    <Menu
        bind:open={menu}
        items={menuItems}
        anchor={menuAnchor}
        first
        onrestore={() => list?.focus({ preventScroll: true })}
    />
{/if}


<style>
    .annotation-list {
        flex: 1;
        min-height: 0;
        min-width: 0;
        overflow: auto;
        overflow-anchor: none;
        isolation: isolate;
        background: var(--ui-surface-window);
        outline-offset: calc(-1 * var(--ui-focus-width));
        font-size: var(--ui-font-small);
        color: var(--ui-text-secondary);
    }
    .annotation-list :where([data-paragraph]) {
        margin: var(--ui-space-3);
    }
    .annotation-list:focus-visible {
        outline: var(--ui-focus-width) solid var(--ui-focus);
    }
    .annotation-group-heading {
        display: flex;
        align-items: center;
        padding-inline: var(--ui-space-4);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
        font-weight: 600;
        user-select: none;
    }
    .annotation-row {
        padding: var(--ui-space-3) var(--ui-space-4);
        cursor: default;
        overflow: hidden;
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
    }
    .annotation-row:hover {
        background: var(--ui-hover);
    }
    .annotation-row.selected {
        background: var(--ui-active-surface);
        color: var(--ui-active-text);
    }
    .annotation-list:focus-within .annotation-row.selected {
        background: var(--ui-active-surface);
    }
    .annotation-page {
        display: flex;
        align-items: center;
        gap: var(--ui-space-3);
        line-height: 16px;
        margin-bottom: var(--ui-space-2);
    }
    .swatch {
        width: var(--ui-icon-small);
        height: var(--ui-icon-small);
        border-radius: 50%;
        border: var(--ui-stroke) solid var(--ui-border);
    }
    .annotation-quote {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        line-clamp: 2;
        overflow: hidden;
        overflow-wrap: anywhere;
        line-height: 16px;
        color: var(--ui-text);
    }
    .annotation-excerpt {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        line-height: 16px;
    }
</style>


<script lang="ts">
    import { actionIcons } from "../utils/commandIcons";
    import { primaryModifier, otherModifier, pressedStep, shortcutText } from "../../keys";
    import { tick, untrack } from "svelte";
    import { annotationColors } from "../../../shared/content/annotations";
    import { annotationShortcuts, isComposingKey } from "../../../shared/content/commands";
    import { type PaperAnnotation, type RemovedPaperAnnotation } from "../../../shared/types/papers";
    import { t } from "../../i18n.svelte";
    import Menu, { type MenuItem } from "../base/Menu.svelte";

    type AnnotationRow = PaperAnnotation | RemovedPaperAnnotation;

    type Props = {
        items: PaperAnnotation[];
        removedItems: RemovedPaperAnnotation[];
        selectedId: string | null;
        readOnly: boolean;
        visible: boolean;
        onselect: (item: AnnotationRow, at?: { x: number; y: number }) => void;
        oncolor: (id: string, color: string) => void;
        onremove: (id: string) => void;
        onopen: (id: string) => void;
    };

    let {
        items,
        removedItems,
        selectedId,
        readOnly,
        visible,
        onselect,
        oncolor,
        onremove,
        onopen
    }: Props = $props();

    const uid = $props.id();
    const rowHeight = 88;
    const headingHeight = 32;
    let list: HTMLDivElement;
    let scroll = $state(0);
    let height = $state(0);
    let menu = $state(false);
    let menuId = $state<string | null>(null);
    let menuAt = $state({ x: 0, y: 0 });

    const sorted = <Item extends AnnotationRow>(items: Item[]): Item[] => items.map(item => ({
        item,
        top: item.rectangles.reduce((top, rect) => Math.max(top, rect.y + rect.height), -Infinity)
    }))
        .sort((a, b) => a.item.pageNumber - b.item.pageNumber || b.top - a.top || a.item.id.localeCompare(b.item.id))
        .map(row => row.item);
    const rows = $derived([...sorted(items), ...sorted(removedItems)]);
    const groupStart = $derived(removedItems.length ? items.length : Infinity);
    const indices = $derived(new Map(rows.map((item, index) => [item.id, index])));
    const selectedIndex = $derived(selectedId ? indices.get(selectedId) ?? -1 : -1);
    const start = $derived(Math.max(0, Math.min(rows.length - 1, indexAt(scroll, groupStart) - 3)));
    const end = $derived(Math.min(rows.length, Math.max(start + 1, indexAt(scroll + height, groupStart) + 4)));
    const windowTop = $derived(start * rowHeight + (start > groupStart ? headingHeight : 0));
    const windowBottom = $derived((rows.length - end) * rowHeight + (end <= groupStart && removedItems.length ? headingHeight : 0));
    const menuAnchor = $derived.by(() => {
        const { x, y } = menuAt;
        return { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) };
    });
    const menuItems = $derived.by((): MenuItem[] => {
        const id = menuId, item = id ? rows[indices.get(id) ?? -1] : undefined;
        if (!item) return [];
        return [
            { label: t("reader.changeColor"), icon: actionIcons.color, disabled: readOnly, items:
                (Object.keys(annotationColors) as (keyof typeof annotationColors)[]).map(color => ({
                    label: t(`color.${color}`), checked: item.color === color, onselect: () => oncolor(item.id, color)
                })) },
            { label: t("reader.openAnnotation"), icon: actionIcons.open, shortcut: shortcutText("fileId" in item ? annotationShortcuts.openTab : annotationShortcuts.edit), onselect: () => onopen(item.id) },
            { label: t("reader.deleteAnnotation"), icon: actionIcons.remove, shortcut: shortcutText(annotationShortcuts.remove), disabled: readOnly, onselect: () => onremove(item.id) }
        ];
    });

    function indexAt(at: number, boundary: number): number {
        return at < boundary * rowHeight ? Math.floor(at / rowHeight) : Math.max(boundary, Math.floor((at - headingHeight) / rowHeight));
    }
    function rowTop(index: number, boundary: number): number {
        return index * rowHeight + (index >= boundary ? headingHeight : 0);
    }
    function reveal(index: number, at: number): number {
        if (index < 0 || !list.clientHeight) return at;
        const top = rowTop(index, groupStart), bottom = top + rowHeight;
        return Math.min(top, Math.max(at, bottom - list.clientHeight));
    }

    let previousRows: AnnotationRow[] = [], previousGroupStart = Infinity, visibleSelection: string | null = null;
    $effect(() => {
        const next = rows, boundary = groupStart, selected = selectedId, shown = visible;
        untrack(() => {
            if (!shown) menu = false;
            if (list) {
                let nextScroll = scroll;
                if (previousRows !== next && previousRows.length) {
                    const first = indexAt(scroll, previousGroupStart);
                    const anchor = previousRows.slice(first).find(row => indices.has(row.id));
                    if (anchor) nextScroll = rowTop(indices.get(anchor.id)!, boundary) + scroll - rowTop(first, previousGroupStart);
                    nextScroll = Math.max(0, Math.min(nextScroll, rowTop(next.length, boundary) - list.clientHeight));
                }
                if (shown && visibleSelection !== selected) {
                    nextScroll = reveal(selectedIndex, nextScroll);
                    visibleSelection = selected;
                }
                scroll = nextScroll;
                if (shown && list.scrollTop !== nextScroll) void tick().then(() => {
                    if (list && visible && rows === next && scroll === nextScroll) list.scrollTop = nextScroll;
                });
            }
            previousRows = next;
            previousGroupStart = boundary;
        });
    });

    function move(index: number): void {
        const row = rows[Math.max(0, Math.min(rows.length - 1, index))];
        if (row) onselect(row);
    }
    function bounds(id: string): DOMRect {
        return document.getElementById(uid + id)?.getBoundingClientRect() ?? list.getBoundingClientRect();
    }
    function edit(item: AnnotationRow): void {
        if (!("fileId" in item)) {
            onopen(item.id);
            return;
        }
        const box = bounds(item.id);
        onselect(item, { x: box.left, y: box.bottom });
    }
    function context(item: AnnotationRow, x: number, y: number): void {
        list.focus({ preventScroll: true });
        if (selectedId !== item.id) onselect(item);
        menuId = item.id;
        menuAt = { x, y };
        menu = true;
    }
    function keys(event: KeyboardEvent): void {
        if (event.defaultPrevented || isComposingKey(event) || otherModifier(event) || event.altKey) return;
        const selected = rows[selectedIndex];
        if (event.key === annotationShortcuts.next && !primaryModifier(event) && !event.shiftKey) move(selectedIndex + 1);
        else if (event.key === annotationShortcuts.previous && !primaryModifier(event) && !event.shiftKey) move(selectedIndex < 0 ? rows.length - 1 : selectedIndex - 1);
        else if (selected) {
            const shortcut = pressedStep(event);
            if (shortcut === annotationShortcuts.edit) edit(selected);
            else if (shortcut === annotationShortcuts.openTab) onopen(selected.id);
            else if (shortcut === annotationShortcuts.remove) {
                if (!readOnly) onremove(selected.id);
            }
            else if (shortcut === annotationShortcuts.menu || shortcut === annotationShortcuts.context) {
                const box = bounds(selected.id);
                context(selected, box.left, box.bottom);
            }
            else return;
        }
        else return;
        event.preventDefault();
        event.stopPropagation();
    }
</script>