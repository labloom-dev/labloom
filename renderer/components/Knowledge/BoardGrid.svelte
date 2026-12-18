<div
    class="board library-grid"
    role="grid"
    tabindex="0"
    aria-label={title}
    aria-colcount={groups.length}
    aria-multiselectable="true"
    aria-busy={pending}
    bind:this={root}
    {@attach horizontalWheel}
    onclick={click}
    ondblclick={openCard}
    oncontextmenu={menuAtPointer}
    onkeydown={keys}
    onfocus={event => {
        if (event.target === root) focusGrid();
    }}
    onpointerdown={beginDrag}
    onscroll={onposition}
    onlostpointercapture={cancelDrag}
>
    <input
        class="ime"
        data-library-keyboard
        bind:this={ime}
        tabindex="-1"
        aria-label={title}
        autocomplete="off"
        oncompositionend={event => {
            jump(event.data);
            event.currentTarget.value = "";
        }}
        oninput={event => {
            if (!(event instanceof InputEvent && event.isComposing)) event.currentTarget.value = "";
        }}
    />
    {#each groups as group, i (group.key)}
        {@const label = groupLabel(group.value)}
        <div
            class="board-column"
            class:folded={group.collapsed}
            class:drop={drop === group.key}
            data-board-group={group.key}
            {@attach element => {
 targets.set(group.key, element);
 return () => targets.delete(group.key);
}}
        >
            <Button
                variant="text"
                class="board-heading"
                aria-expanded={!group.collapsed}
                disabled={!collapsible}
                onclick={() => ongroup(group.value, !group.collapsed)}
                onkeydown={event => {
                    if (isComposingKey(event) && (event.key === "Enter" || event.key === " ")) event.preventDefault();
                }}
            >
                <span class="board-group-name">{label}</span><span class="count">{group.count}</span>
            </Button>
            {#if !group.collapsed}
                <VirtualList
                    bind:this={() => lists.get(group.key), list => {
                        if (list) lists.set(group.key, list);
                        else lists.delete(group.key);
                    }}
                    ids={entries[i]}
                    variable
                    selectedItems={selected}
                    {label}
                    empty=""
                    {pending}
                    {onposition}
                    onrange={(start, end) => onrange(group.at + 1 + start, group.at + 1 + end)}
                >
                    {#snippet row(id)}
                        {@const entry = layout.items[layout.positions.get("p:" + JSON.stringify(group.value) + ":" + id)!] as TablePage}
                        {@const page = rows.get(id)}
                        <div
                            class="board-card"
                            class:chosen={selected.has(id)}
                            class:dragged={dragged.has(id)}
                            data-board-entry={entry.key}
                            data-page-id={id}
                            data-draggable={canDrag(page) || undefined}
                        >
                            {#snippet contents()}
                                <div class="card-title">
                                    {#if page}<Icon name={pageIcon(page.kind, !!page.attributes.repeat_rule)} size="var(--ui-icon-normal)" />{/if}
                                    <span>{(page?.title ?? entry.title) || t("shell.untitled")}</span>
                                </div>
                            {/snippet}
                            {@render editor(entry, "title", contents)}
                            {#if page}
                                {#each columns as column (column.id)}
                                    {@const value = cell(page, column.id)}
                                    {#if value}<div class="card-value">{value}</div>{/if}
                                {/each}
                            {/if}
                        </div>
                    {/snippet}
                </VirtualList>
            {/if}
        </div>
    {/each}
    {#if !pending && !layout.ids.size}<div class="empty">{t("calendar.noPages")}</div>{/if}
</div>
<Menu items={menuItems} bind:open={menu} anchor={anchorRect} onrestore={focusGrid} first />


<style>
    .board {
        position: relative;
        flex: 1;
        min-width: 0;
        min-height: 0;
        display: flex;
        gap: var(--ui-space-3);
        padding: var(--ui-space-4);
        overflow-x: auto;
        overflow-y: hidden;
        outline: none;
        overscroll-behavior: contain;
    }
    .board:focus-within {
        box-shadow: inset 0 0 0 var(--ui-stroke) var(--ui-divider);
    }
    .board-column {
        display: flex;
        flex-direction: column;
        flex: 0 0 var(--ui-board-column-width);
        min-height: 0;
        background: var(--ui-surface-content);
        border-radius: var(--ui-radius-control);
    }
    .board-column.folded {
        flex-basis: var(--ui-toolbar-height);
    }
    .board-column.drop {
        background: var(--ui-active-surface);
        color: var(--ui-active-text);
    }
    .board-column :global(.board-heading) {
        flex: none;
        padding-inline: var(--ui-space-4);
        justify-content: space-between;
    }
    .board-group-name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .board-column.folded :global(.board-heading) {
        writing-mode: vertical-rl;
        height: auto;
        padding: var(--ui-space-4);
    }
    .count, .card-value, .empty {
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
    }
    .board-column :global(.virtual-list) {
        overscroll-behavior-y: contain;
    }
    .board-card {
        padding: var(--ui-space-2);
        margin: var(--ui-space-2) var(--ui-space-4);
        border: var(--ui-stroke) solid var(--ui-divider);
        border-radius: var(--ui-radius-control);
        background: var(--ui-surface-window);
        font-size: var(--ui-font-small);
        overflow-wrap: anywhere;
        white-space: normal;
    }
    .board-card:hover {
        border-color: var(--ui-text-secondary);
    }
    .board-card[data-draggable] {
        touch-action: none;
        cursor: grab;
    }
    .board-card.chosen {
        background: var(--ui-active-surface);
        color: var(--ui-active-text);
    }
    .board-card.dragged {
        opacity: .4;
    }
    .card-title {
        display: flex;
        align-items: start;
        gap: var(--ui-space-2);
        font-weight: 600;
    }
    .card-value {
        padding-top: var(--ui-space-1);
    }
    .empty {
        position: absolute;
        inset-block-start: var(--ui-toolbar-height);
        padding: var(--ui-space-3);
        pointer-events: none;
    }
    .ime {
        position: absolute;
        inset-block-start: 0;
        inset-inline-start: 0;
        width: 1px;
        height: 1px;
        opacity: 0;
        pointer-events: none;
    }
</style>


<script lang="ts">
    import { type PageMenuAction } from "./pageMenu";
    import { actionIcons } from "../utils/commandIcons";
    import { primaryModifier, otherModifier, shortcutText } from "../../keys";
    import { onDestroy, type Snippet } from "svelte";
    import { SvelteMap, SvelteSet } from "svelte/reactivity";
    import { isComposingKey, tableShortcuts } from "../../../shared/content/commands";
    import { type PageSummary } from "../../../shared/types/content";
    import { type GroupValue } from "../../../shared/workspace/query";
    import { type TableColumn } from "../../../shared/workspace/table";
    import { type BoardPosition } from "../../../shared/workspace/View";
    import { type BoardMove } from "../../../shared/workspace/viewBlock";
    import { t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import Menu, { type MenuItem } from "../base/Menu.svelte";
    import VirtualList from "../base/VirtualList.svelte";
    import Icon from "../utils/Icon.svelte";
    import { dragPreview } from "../Editor/dragPreview";
    import { pageIcon } from "./labels";
    import { type TableGroup, type TablePage, type TableRows } from "./tableRows";

    type Props = {
        layout: TableRows;
        rows: ReadonlyMap<string, PageSummary>;
        columns: TableColumn[];
        selected: ReadonlySet<string>;
        pending: boolean;
        title: string;
        groupLabel: (value: GroupValue) => string;
        cell: (row: PageSummary, id: string) => string;
        onrange: (first: number, last: number) => void;
        ongroup: (value: GroupValue, collapsed: boolean) => void;
        actions: (row: PageSummary) => PageMenuAction[];
        onopen: (ids: string[], side: boolean) => void;
        ondelete: () => void;
        onedit?: (row: TablePage, column: string) => void;
        editor: Snippet<[row: TablePage, column: string, contents: Snippet]>;
        canDrag: (page?: PageSummary) => boolean;
        onmove: (cards: BoardMove["cards"], to: GroupValue) => void;
        onposition?: () => void;
        collapsible: boolean;
    };

    let {
        layout,
        rows,
        columns,
        selected = $bindable(),
        pending,
        title,
        groupLabel,
        cell,
        onrange,
        ongroup,
        actions,
        onopen,
        ondelete,
        onedit,
        editor,
        canDrag,
        onmove,
        onposition,
        collapsible
    }: Props = $props();
    let root: HTMLElement, ime: HTMLInputElement;
    const lists = new SvelteMap<string, VirtualList>(), targets = new SvelteMap<string, HTMLElement>();
    const groups = $derived([...layout.groups.values()]);
    const origins = new SvelteMap<string, GroupValue>();
    let cursor = $state("");
    let anchor = "";
    let prefix = "";
    let typedAt = 0;
    const focused = (): number => layout.positions.get(cursor) ?? layout.firstOccurrences.get(selected.values().next().value ?? "") ?? -1;
    const groupOf = (entry: TablePage): TableGroup | undefined => layout.groups.get(entry.group ?? null);
    const entries = $derived(groups.map(group => layout.items.slice(group.at + 1, group.end).map(row => (row as TablePage).id)));

    export function focusGrid(): void {
        ime?.focus({ preventScroll: true });
    }
    export function selectedGroup(): GroupValue | undefined {
        const entry = layout.items[focused()];
        return selected.size && entry?.kind === "page" && selected.has(entry.id) ? entry.group ?? null : undefined;
    }
    export function selectAll(): void {
        origins.clear();
        selected = new SvelteSet(layout.ids);
        anchor = cursor;
    }
    function select(i: number, range = false, toggle = false, reveal = false): void {
        const entry = layout.items[i];
        if (entry?.kind !== "page") return;
        const from = layout.positions.get(anchor), fromRow = from === undefined ? undefined : layout.items[from];
        if (range && from !== undefined && fromRow?.kind === "page" && fromRow.group === entry.group) {
            origins.clear();
            const ids = layout.items.slice(Math.min(from, i), Math.max(from, i) + 1).map(item => (item as TablePage).id);
            for (const id of ids) origins.set(id, entry.group ?? null);
            selected = new SvelteSet(ids);
        }
        else {
            const next = new SvelteSet(toggle ? selected : []);
            if (!toggle) origins.clear();
            if (toggle && next.has(entry.id)) {
                next.delete(entry.id);
                origins.delete(entry.id);
            }
            else {
                next.add(entry.id);
                origins.set(entry.id, entry.group ?? null);
            }
            selected = next;
            anchor = entry.key;
        }
        cursor = entry.key;
        if (reveal) {
            const group = groupOf(entry);
            if (group) {
                const element = targets.get(group.key);
                if (element) {
                    const left = element.offsetLeft, right = left + element.offsetWidth;
                    if (left < root.scrollLeft) root.scrollLeft = left;
                    if (right > root.scrollLeft + root.clientWidth) root.scrollLeft = Math.max(left, right - root.clientWidth);
                }
                lists.get(group.key)?.reveal(entry.id);
            }
        }
    }
    export function focusPage(id: string): TablePage | undefined {
        const i = layout.firstOccurrences.get(id);
        if (i === undefined) return;
        select(i, false, false, true);
        focusGrid();
        return layout.items[i] as TablePage;
    }
    export function position(): BoardPosition {
        return { left: root?.scrollLeft ?? 0, groups: groups.flatMap(group => {
            const top = lists.get(group.key)?.position();
            return top && (top.index || top.offset) ? [{ group: group.value, top }] : [];
        }) };
    }
    export function restorePosition(position?: BoardPosition): void {
        if (!root) return;
        root.scrollLeft = position?.left ?? 0;
        const byGroup = new Map(position?.groups.map(row => [row.group, row.top]));
        for (const group of groups) {
            const top = byGroup.get(group.value);
            const list = lists.get(group.key);
            if (top) list?.restorePosition(top);
            else if (!position) list?.scrollToRow(0);
        }
    }
    export function visibleColumns(): number {
        const width = parseFloat(getComputedStyle(root).getPropertyValue("--ui-board-column-width")) || 248;
        return Math.max(1, Math.ceil(root.clientWidth / width));
    }
    function horizontalWheel(element: HTMLElement): () => void {
        function scroll(event: WheelEvent): void {
            const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
            if (!delta || !event.shiftKey && Math.abs(event.deltaY) > Math.abs(delta) || element.scrollWidth <= element.clientWidth) return;
            event.preventDefault();
            const unit = event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? element.clientWidth : event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 24 : 1;
            element.scrollLeft += delta * unit;
        }
        element.addEventListener("wheel", scroll, { passive: false });
        return () => element.removeEventListener("wheel", scroll);
    }
    function entryAt(event: MouseEvent): number | undefined {
        const element = (event.target as Element).closest<HTMLElement>("[data-board-entry]");
        return element && root.contains(element) ? layout.positions.get(element.dataset.boardEntry!) : undefined;
    }
    function click(event: MouseEvent): void {
        if (suppressClick) {
            suppressClick = false;
            return;
        }
        if ((event.target as Element).closest("[data-cell-editor]")) return;
        const i = entryAt(event);
        if (i === undefined) return;
        select(i, event.shiftKey, primaryModifier(event));
        focusGrid();
    }
    function openCard(event: MouseEvent): void {
        if ((event.target as Element).closest("[data-cell-editor]")) return;
        const i = entryAt(event), entry = i === undefined ? undefined : layout.items[i];
        if (entry?.kind === "page") onopen([entry.id], primaryModifier(event));
    }
    function moveFocus(i: number, key: string, shift: boolean): void {
        const entry = layout.items[i], group = entry?.kind === "page" ? groupOf(entry) : undefined;
        if (!group || group.collapsed) {
            const first = groups.find(item => !item.collapsed && item.count);
            if (first) select(first.at + 1, false, false, true);
            return;
        }
        if (key === tableShortcuts.previous || key === tableShortcuts.next) {
            const next = i + (key === tableShortcuts.previous ? -1 : 1);
            if (next > group.at && next < group.end) select(next, shift, false, true);
            return;
        }
        const step = key === tableShortcuts.collapse ? -1 : 1;
        for (let index = groups.indexOf(group) + step; index >= 0 && index < groups.length; index += step) {
            const neighbor = groups[index];
            if (neighbor.collapsed || !neighbor.count) continue;
            const center = lists.get(group.key)?.rowCenter((entry as TablePage).id);
            const at = center === undefined ? undefined : lists.get(neighbor.key)?.nearestRow(center);
            const columnIndex = at ? entries[index].indexOf(at) : -1;
            select(columnIndex >= 0 ? neighbor.at + 1 + columnIndex : Math.min(neighbor.end - 1, neighbor.at + i - group.at), false, false, true);
            break;
        }
    }
    function jump(text: string): void {
        if (!text) return;
        const now = performance.now(), continuing = now - typedAt < 1000 && !!prefix;
        prefix = (continuing ? prefix : "") + text.toLocaleLowerCase();
        typedAt = now;
        const start = Math.max(0, focused() + (continuing ? 0 : 1));
        for (let i = 0; i < layout.items.length; i++) {
            const at = (start + i) % layout.items.length, entry = layout.items[at];
            if (entry.kind === "page" && !groupOf(entry)?.collapsed &&
                ((rows.get(entry.id)?.title ?? entry.title) || t("shell.untitled")).toLocaleLowerCase().startsWith(prefix)) {
                select(at, false, false, true);
                return;
            }
        }
    }
    let menu = $state(false);
    let contextEntry = $state.raw<TablePage>();
    let point = $state({ x: 0, y: 0 });
    const anchorRect = { getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0) };
    const menuItems = $derived.by((): MenuItem[] => {
        const entry = contextEntry, page = entry && rows.get(entry.id);
        if (!menu || !entry || !page) return [];
        return [...actions(page).map(action => ({ label: action.label, icon: action.icon, disabled: action.disabled, shortcut: shortcutText(tableShortcuts[action.id as keyof typeof tableShortcuts]), onselect: action.run })),
            ...(onedit && selected.size === 1 ? [{ label: t("table.editTitle"), icon: actionIcons.rename, shortcut: shortcutText(tableShortcuts.editTitle), onselect: () => onedit?.(entry, "title") }] : [])];
    });
    function context(i: number, x: number, y: number): void {
        const entry = layout.items[i];
        if (entry?.kind !== "page" || !rows.has(entry.id)) return;
        if (!selected.has(entry.id)) select(i);
        cursor = entry.key;
        contextEntry = entry;
        point = { x, y };
        menu = true;
    }
    function menuAtPointer(event: MouseEvent): void {
        if ((event.target as Element).closest("[data-cell-editor]")) return;
        const i = entryAt(event);
        if (i === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        focusGrid();
        context(i, event.clientX, event.clientY);
    }
    function keys(event: KeyboardEvent): void {
        if (event.defaultPrevented || isComposingKey(event) || event.altKey || otherModifier(event) || event.target !== ime && event.target !== root) return;
        const { key, ctrlKey, shiftKey } = event, i = focused(), entry = layout.items[i];
        if (ctrlKey && !shiftKey && key.toLowerCase() === "a") selectAll();
        else if (key === tableShortcuts.open && !shiftKey && selected.size) onopen([...selected], ctrlKey);
        else if (key === tableShortcuts.trash && selected.size) ondelete();
        else if (key === tableShortcuts.editTitle && !ctrlKey && !shiftKey && entry?.kind === "page" && selected.size === 1) onedit?.(entry, "title");
        else if (ctrlKey && shiftKey && key.toLowerCase() === "k" && entry?.kind === "page") {
            const page = rows.get(entry.id);
            if (page) actions(page).find(item => item.id === "pin")?.run();
        }
        else if (key === "ContextMenu" || shiftKey && key === "F10") {
            const el = root.querySelector(`[data-board-entry="${CSS.escape(entry?.key ?? "")}"]`);
            const bounds = (el ?? root).getBoundingClientRect();
            context(i, bounds.left, bounds.bottom);
        }
        else if (ctrlKey) return;
        else if (key.startsWith("Arrow")) moveFocus(i, key, shiftKey);
        else if (Array.from(key).length === 1) jump(key);
        else return;
        event.preventDefault();
        event.stopPropagation();
    }

    type Drag = {
        entry: TablePage;
        card: HTMLElement;
        id: number;
        x: number;
        y: number;
        point: { x: number; y: number };
        events: AbortController;
        preview?: ReturnType<typeof dragPreview>;
        cards?: BoardMove["cards"];
        frame?: number;
    };
    let drag: Drag | undefined, suppressClick = false;
    let drop = $state<string>();
    let dragged = $state.raw<ReadonlySet<string>>(new Set());
    function beginDrag(event: PointerEvent): void {
        suppressClick = false;
        if (event.button !== 0 || !event.isPrimary || drag || (event.target as Element).closest("[data-cell-editor]")) return;
        const i = entryAt(event), entry = i === undefined ? undefined : layout.items[i];
        if (entry?.kind !== "page" || !canDrag(rows.get(entry.id))) return;
        const card = (event.target as Element).closest<HTMLElement>("[data-board-entry]")!, events = new AbortController();
        drag = { entry, card, id: event.pointerId, x: event.clientX, y: event.clientY, point: { x: event.clientX, y: event.clientY }, events };
        const options = { signal: events.signal };
        window.addEventListener("pointermove", moveDrag, options);
        window.addEventListener("pointerup", endDrag, options);
        window.addEventListener("pointercancel", cancelDrag, options);
        window.addEventListener("blur", cancelDrag, options);
        window.addEventListener("keydown", event => {
            if (event.key !== tableShortcuts.cancel || isComposingKey(event) || !drag?.preview) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            cancelDrag();
        }, { ...options, capture: true });
    }
    function moveDrag(event: PointerEvent): void {
        const state = drag;
        if (!state || state.id !== event.pointerId) return;
        state.point = { x: event.clientX, y: event.clientY };
        if (!state.preview) {
            if (Math.hypot(state.point.x - state.x, state.point.y - state.y) < 5) return;
            if (!state.card.isConnected) {
                cancelDrag();
                return;
            }
            const source = groupOf(state.entry), sourceValue = state.entry.group ?? null;
            const ids = selected.has(state.entry.id) && !primaryModifier(event) && !event.shiftKey ? selected : new Set([state.entry.id]);
            state.cards = [...ids].flatMap(id => {
                const sameColumn = layout.positions.has("p:" + JSON.stringify(sourceValue) + ":" + id);
                const index = layout.firstOccurrences.get(id), entry = index === undefined ? undefined : layout.items[index];
                const chosen = origins.get(id);
                const from = id === state.entry.id ? sourceValue : chosen !== undefined && layout.positions.has("p:" + JSON.stringify(chosen) + ":" + id)
                    ? chosen : sameColumn ? sourceValue : entry?.kind === "page" ? entry.group ?? null : null;
                return entry?.kind === "page" ? [{ id, from }] : [];
            });
            const visual = new Set(state.cards.map(card => card.id));
            const siblings = Array.from(targets.get(source?.key ?? "")?.querySelectorAll<HTMLElement>("[data-board-entry]") ?? [])
                .filter(card => visual.has(card.dataset.pageId!));
            const box = state.card.getBoundingClientRect();
            state.preview = dragPreview(siblings.length ? siblings : [state.card], state.card, { x: state.x - box.left, y: state.y - box.top });
            dragged = visual;
            suppressClick = true;
            root.setPointerCapture(state.id);
        }
        if (state.frame === undefined) state.frame = requestAnimationFrame(() => dragFrame(state));
    }
    function under(x: number, y: number): HTMLElement | undefined {
        const target = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-board-group]");
        return target && root.contains(target) ? target : undefined;
    }
    function travel(point: number, start: number, end: number): number {
        const zone = 38;
        return point < start + zone ? -Math.min(20, (start + zone - point) / 2) : point > end - zone ? Math.min(20, (point - end + zone) / 2) : 0;
    }
    function dragFrame(state: Drag): void {
        if (drag !== state) return;
        state.frame = undefined;
        const { x, y } = state.point;
        const bounds = root.getBoundingClientRect(), column = under(x, y);
        const h = y >= bounds.top && y <= bounds.bottom && x >= bounds.left - 20 && x <= bounds.right + 20 ? travel(x, bounds.left, bounds.right) : 0;
        const list = column?.querySelector<HTMLElement>(".virtual-list"), box = list?.getBoundingClientRect();
        const v = box && y >= box.top ? travel(y, box.top, box.bottom) : 0;
        state.preview?.move(state.point);
        drop = column?.dataset.boardGroup;
        if (h) root.scrollLeft += h;
        if (v && list) list.scrollTop += v;
        if (h || v) state.frame = requestAnimationFrame(() => dragFrame(state));
    }
    function endDrag(event: PointerEvent): void {
        const state = drag;
        if (!state || state.id !== event.pointerId) return;
        const key = state.preview ? under(event.clientX, event.clientY)?.dataset.boardGroup : undefined;
        const target = key && groups.find(group => group.key === key);
        cancelDrag();
        if (target && target.value !== (state.entry.group ?? null) && state.cards?.some(card => card.from !== target.value))
            onmove(state.cards, target.value);
    }
    function cancelDrag(): void {
        const state = drag;
        if (!state) return;
        drag = undefined;
        state.events.abort();
        if (state.frame !== undefined) cancelAnimationFrame(state.frame);
        if (root.hasPointerCapture(state.id)) root.releasePointerCapture(state.id);
        state.preview?.close();
        dragged = new Set();
        drop = undefined;
    }
    onDestroy(cancelDrag);
</script>