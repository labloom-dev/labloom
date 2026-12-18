<div
    class="calendar-week"
    class:timed
    data-calendar-week={days[0]}
    bind:this={viewport}
    bind:clientHeight={height}
    role="grid"
    tabindex="0"
    aria-labelledby={labelId}
    aria-activedescendant={active}
    {onkeydown}
    {onclick}
    {oncontextmenu}
    onscroll={scrolled}
>
    <div class="week-head" role="row" bind:this={head} bind:offsetHeight={headerHeight}>
        {#if timed}<div class="ruler-head" role="presentation"></div>{/if}
        {#each days as day, i (day)}
            {@const date = secondsToDay(day)}
            <div class="week-heading" role="columnheader" class:today={day === today}>
                <span>{t(`datePicker.weekdays.${weekdays[i]}`)}</span><time datetime={date} aria-current={day === today ? "date" : undefined}>{date}</time>
            </div>
        {/each}
    </div>
    <div
        class="week-body"
        role="row"
        bind:this={body}
        style:height={timed ? inlineMinute(1440) : `calc(${rows} * var(--ui-row-height))`}
    >
        {#if timed}
            <div class="ruler" role="presentation" aria-hidden="true">
                {#each hours as hour (hour)}
                    <time style:top={inlineMinute(hour * 60)}>{calendarClock(hour * 60)}</time>
                {/each}
            </div>
        {/if}
        {#each days as day, i (day)}
            <div
                class="week-column"
                role="gridcell"
                data-day={day}
                aria-label={secondsToDay(day)}
                aria-selected={day === selectedDay}
                class:drop-day={!timed && drop?.day === day}
            >
                {#if timed && day === selectedDay && selectedMinute !== undefined}
                    <div class="slot" style:top={inlineMinute(selectedMinute)} style:height={inlineMinute(step)} aria-hidden="true"></div>
                {/if}
                {#if timed && drop?.day === day}
                    <div class="slot drop" style:top={inlineMinute(drop.minute)} style:height={inlineMinute(step)} aria-hidden="true"></div>
                {/if}
                {#if timed}
                    {@const editId = editing?.day === day ? editing.id : undefined}
                    {@const entry = editId ? columns[i].find(item => item.page.id === editId) : undefined}
                    <CalendarTimedCards
                        entries={columns[i]}
                        first={firstMinute}
                        last={lastMinute}
                        options={timedOptions}
                        {selected}
                        {dragged}
                        editing={editId}
                    />
                    {#if entry}
                        <div
                            class="card-position editing"
                            style:top={inlineMinute(entry.from)}
                            style:inset-inline-start={`min(${100 * entry.lane / entry.lanes}%, max(0px, 100% - var(--edit-width)))`}
                        >
                            {@render card(entry)}
                        </div>
                    {/if}
                {:else}
                    {#each visible(columns[i], day) as { entry, index } (entry.page.id)}
                        <div class="card-position" style:top={`calc(${index} * var(--ui-row-height))`}>
                            {@render card(entry)}
                        </div>
                    {/each}
                {/if}
                {#if timed && day === today}
                    <div class="now-line" style:top={inlineMinute(nowMinute)} aria-hidden="true"></div>
                {/if}
            </div>
        {/each}
    </div>
    <div aria-hidden="true" class="measure row-height" bind:offsetHeight={rowHeight}></div>
    {#if timed}
        <div aria-hidden="true" class="measure hour-height" bind:offsetHeight={hourHeight}></div>
    {/if}
</div>


<style>
    .calendar-week {
        --ruler-width: calc(2.5 * var(--ui-row-height));
        --day-width: calc(4 * var(--ui-row-height));
        --columns: repeat(7, minmax(0, 1fr));
        position: relative;
        flex: 1;
        min-height: 0;
        overflow: auto;
        isolation: isolate;
        overflow-anchor: none;
        overscroll-behavior: contain;
    }
    .calendar-week:focus {
        outline: none;
    }
    .calendar-week:focus-visible {
        outline: var(--ui-focus-width) solid var(--ui-focus);
        outline-offset: calc(-1 * var(--ui-focus-width));
    }
    .calendar-week.timed {
        --columns: var(--ruler-width) repeat(7, minmax(0, 1fr));
        padding-block-end: var(--ui-row-height);
        will-change: scroll-position;
    }
    .week-head, .week-body {
        display: grid;
        grid-template-columns: var(--columns);
        min-width: calc(7 * var(--day-width));
    }
    .timed .week-head, .timed .week-body {
        min-width: calc(var(--ruler-width) + 7 * var(--day-width));
    }
    .week-head {
        position: sticky;
        top: 0;
        z-index: 4;
        background: var(--ui-surface-window);
        color: var(--ui-text-secondary);
        border-block-end: var(--ui-stroke) solid var(--ui-divider);
    }
    .week-heading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding-block: var(--ui-space-2);
        min-height: calc(2 * var(--ui-row-height));
        border-inline-end: var(--ui-stroke) solid var(--ui-divider);
        font-size: var(--ui-font-small);
    }
    .week-heading time, .ruler {
        font-variant-numeric: tabular-nums;
    }
    .week-heading.today {
        color: var(--ui-accent);
        font-weight: 700;
    }
    .week-body {
        height: max-content;
        min-block-size: calc(100% - 2 * var(--ui-row-height) - var(--ui-stroke));
    }
    .timed .week-body {
        will-change: transform;
    }
    .week-column {
        position: relative;
        min-width: 0;
        border-inline-end: var(--ui-stroke) solid var(--ui-divider);
    }
    .calendar-week:not(.timed) .week-column[aria-selected="true"] {
        background: var(--ui-selected-inactive);
    }
    .week-column.drop-day {
        box-shadow: inset 0 0 0 var(--ui-focus-width) var(--ui-focus);
    }
    .timed .week-column {
        contain: layout style;
        background: repeating-linear-gradient(to bottom, var(--ui-divider) 0 var(--ui-stroke), transparent var(--ui-stroke) var(--ui-calendar-hour-height));
    }
    .ruler, .ruler-head {
        position: sticky;
        inset-inline-start: 0;
        z-index: 3;
        background: var(--ui-surface-window);
    }
    .ruler {
        font-size: var(--ui-font-small);
        color: var(--ui-text-secondary);
    }
    .ruler time {
        position: absolute;
        inset-inline-end: var(--ui-space-3);
        pointer-events: none;
    }
    .calendar-week :global(.card-position) {
        position: absolute;
        inset-inline-start: 0;
        width: 100%;
        height: var(--ui-row-height);
        overflow: hidden;
    }
    .calendar-week :global(.card-position:focus-within) {
        z-index: 2;
    }
    .timed .card-position.editing {
        --edit-width: calc(6 * var(--ui-row-height));
        width: min(100%, var(--edit-width));
        z-index: 2;
    }
    :global(:is(.calendar-week.timed, .editor-drag-ghost) .calendar-entry.timeline) {
        position: relative;
        display: flex;
        align-items: flex-start;
        height: 100%;
        min-width: 0;
        cursor: default;
        overflow: hidden;
        gap: var(--ui-space-1);
        padding-inline: var(--ui-space-1);
        border-radius: var(--ui-radius-small);
        background: var(--ui-selected-inactive);
        box-shadow: inset 0 0 0 var(--ui-stroke) var(--ui-surface-window);
    }
    .timed :global(.calendar-entry.timeline[data-draggable]) {
        touch-action: none;
    }
    .timed :global(.calendar-entry.timeline.chosen) {
        background: var(--ui-active-surface);
        color: var(--ui-active-text);
    }
    .timed :global(.calendar-entry.timeline.completed) {
        opacity: .65;
    }
    .timed :global(.calendar-entry.timeline.drag-source) {
        opacity: .4;
    }
    .timed :global(.calendar-entry.timeline .native-check) {
        flex: none;
        margin-block-start: var(--ui-space-2);
    }
    :global(:is(.calendar-week.timed, .editor-drag-ghost) .calendar-entry.timeline .page-title) {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        line-height: var(--ui-row-height);
    }
    :global(:is(.calendar-week.timed, .editor-drag-ghost) .calendar-entry.timeline .page-time) {
        color: var(--ui-text-secondary);
        font-variant-numeric: tabular-nums;
        font-size: var(--ui-font-small);
        line-height: var(--ui-row-height);
    }
    .timed :global(.calendar-entry.timeline.completed .page-title) {
        color: var(--ui-text-secondary);
        text-decoration: line-through;
    }
    .timed :global([data-calendar-resize]) {
        position: absolute;
        inset-inline: 0;
        inset-block-end: 0;
        height: var(--ui-sash-size);
        cursor: ns-resize;
    }
    .slot, .now-line {
        position: absolute;
        inset-inline: 0;
        pointer-events: none;
    }
    .slot {
        background: var(--ui-selected-inactive);
    }
    .slot.drop {
        z-index: 2;
        box-shadow: inset 0 0 0 var(--ui-focus-width) var(--ui-focus);
    }
    .now-line {
        z-index: 3;
        height: var(--ui-active-border);
        background: var(--ui-accent);
    }
    .now-line::before {
        content: "";
        position: absolute;
        inset-inline-start: 0;
        width: var(--ui-space-3);
        height: var(--ui-space-3);
        transform: translateY(-38%);
        border-radius: 50%;
        background: var(--ui-accent);
    }
    .measure {
        position: absolute;
        top: 0;
        width: 0;
        visibility: hidden;
        pointer-events: none;
    }
    .row-height {
        height: var(--ui-row-height);
    }
    .hour-height {
        height: var(--ui-calendar-hour-height);
    }
</style>


<script lang="ts">
    import { onDestroy, untrack, type Snippet } from "svelte";
    import { secondsToDay } from "../../../shared/content/time";
    import { calendarClock, type CalendarPoint } from "../../../shared/workspace/calendarTime";
    import { t } from "../../i18n.svelte";
    import { weekLabels } from "../base/datePicker";
    import { currentWeekStart } from "../layout/preferences.svelte";
    import CalendarTimedCards, { type TimedCardOptions } from "./CalendarTimedCards.svelte";
    import { type WeekEntry } from "./calendarWeek";

    const weekdays = $derived(weekLabels(currentWeekStart()));
    type Props = {
        days: number[];
        columns: WeekEntry[][];
        today: number;
        nowMinute: number;
        timed: boolean;
        step: number;
        timedOptions: TimedCardOptions;
        selected: ReadonlySet<string>;
        dragged?: string;
        selectedDay?: number;
        selectedMinute?: number;
        drop?: CalendarPoint;
        active?: string;
        editing?: { id: string; day: number };
        labelId: string;
        scrollPosition?: number;
        scrollRevision: number;
        card: Snippet<[WeekEntry]>;
        onkeydown: (event: KeyboardEvent) => void;
        onclick: (event: MouseEvent) => void;
        oncontextmenu: (event: MouseEvent) => void;
        onposition: (scroll: number) => void;
    };

    let {
        days,
        columns,
        today,
        nowMinute,
        timed,
        timedOptions,
        selected,
        dragged,
        step,
        selectedDay,
        selectedMinute,
        drop,
        active,
        editing,
        labelId,
        scrollPosition,
        scrollRevision,
        card,
        onkeydown,
        onclick,
        oncontextmenu,
        onposition
    }: Props = $props();

    let viewport: HTMLElement, head: HTMLElement, body: HTMLElement;
    let height = $state(0);
    let headerHeight = $state(0);
    let rowHeight = $state(0);
    let hourHeight = $state(0);
    let scroll = $state(0);
    const hours = Array.from({ length: 25 }, (_, i) => i);
    const inlineMinute = (value: number): string => `calc(${value / 60} * var(--ui-calendar-hour-height))`;
    const rows = $derived(Math.max(0, ...columns.map(column => column.length)));
    const clipHeight = $derived(Math.max(0, height - headerHeight));
    const rowFirst = $derived(Math.max(0, Math.floor((scroll / (rowHeight || 1) - 6) / 6) * 6));
    const rowLast = $derived(rowFirst + Math.ceil(clipHeight / (rowHeight || 24) / 6) * 6 + 24);
    const scrollKey = $derived(`${days[0]}:${timed}:${scrollRevision}`);
    let restored = $state("");
    const defaultScroll = $derived((days.includes(today) ? Math.max(0, Math.floor(nowMinute / 60) - 1) : 8) * hourHeight);
    const shownScroll = $derived(restored === scrollKey ? scroll : !restored ? scrollPosition ?? defaultScroll : defaultScroll);
    const firstMinute = $derived(hourHeight ? Math.max(0, Math.floor(shownScroll / hourHeight - .5) * 60) : 0);
    const lastMinute = $derived(hourHeight ? Math.min(1440, Math.ceil((shownScroll + clipHeight) / hourHeight + .5) * 60) : 0);

    $effect(() => {
        const key = scrollKey;
        if (!height || timed && !hourHeight || key === restored) return;
        untrack(() => {
            viewport.scrollTop = timed ? shownScroll : 0;
            restored = key;
            scroll = viewport.scrollTop;
        });
    });

    function visible(column: WeekEntry[], day: number): { entry: WeekEntry; index: number }[] {
        const pinned = editing?.day === day ? column.findIndex(entry => entry.page.id === editing?.id) : -1;
        const slice = column.slice(rowFirst, rowLast).map((entry, i) => ({ entry, index: rowFirst + i }));
        if (pinned >= 0 && (pinned < rowFirst || pinned >= rowLast)) slice.push({ entry: column[pinned], index: pinned });
        return slice;
    }

    let scrollTimer: ReturnType<typeof setTimeout> | undefined;
    function scrolled(): void {
        if (!height) return;
        scroll = viewport.scrollTop;
        if (timed) {
            clearTimeout(scrollTimer);
            scrollTimer = setTimeout(() => onposition(viewport.scrollTop), 100);
        }
    }
    onDestroy(() => clearTimeout(scrollTimer));

    export function focus(): void {
        viewport?.focus({ preventScroll: true });
    }
    export function reveal(day: number, id?: string): void {
        if (!viewport?.clientHeight) return;
        const index = days.indexOf(day);
        if (index < 0) return;
        const column = body.children[index + Number(timed)] as HTMLElement | undefined;
        if (!column) return;
        const x = viewport.getBoundingClientRect(), box = column.getBoundingClientRect();
        const ruler = timed ? (body.firstElementChild as HTMLElement).offsetWidth : 0;
        if (box.left < x.left + ruler) viewport.scrollLeft += box.left - x.left - ruler;
        else if (box.right > x.left + viewport.clientWidth) viewport.scrollLeft += box.right - x.left - viewport.clientWidth;
        const i = id ? columns[index].findIndex(row => row.page.id === id) : -1;
        if (i < 0) return;
        const top = timed ? columns[index][i].from * hourHeight / 60 : i * rowHeight;
        if (top < viewport.scrollTop) viewport.scrollTop = top;
        else if (top + rowHeight > viewport.scrollTop + clipHeight) viewport.scrollTop = top + rowHeight - clipHeight;
        scrolled();
    }

    export function pointAt(x: number, y: number): CalendarPoint | undefined {
        const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-day]");
        if (cell?.dataset.day === undefined || !body?.contains(cell)) return;
        const minute = timed && hourHeight ? Math.max(0, Math.min(1440, (y - cell.getBoundingClientRect().top) * 60 / hourHeight)) : 0;
        return { day: Number(cell.dataset.day), minute };
    }
    export function scrollEdge(x: number, y: number): boolean {
        if (!timed || !viewport) return false;
        const box = viewport.getBoundingClientRect(), top = head.getBoundingClientRect().bottom, edge = rowHeight || 24;
        if (x < box.left || x > box.right || y < top - edge || y > box.bottom + edge) return false;
        const delta = y < top + edge ? -Math.min(edge, (top + edge - y) / 2) : y > box.bottom - edge ? Math.min(edge, (y - box.bottom + edge) / 2) : 0;
        if (!delta) return false;
        const before = viewport.scrollTop;
        viewport.scrollTop += delta;
        return before !== viewport.scrollTop;
    }
</script>