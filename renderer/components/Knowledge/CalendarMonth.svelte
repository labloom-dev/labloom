<div class="calendar-layout" bind:clientWidth={width} style:--agenda-width={aside + "px"}>
    <div
        class="month-grid"
        role="grid"
        tabindex="0"
        aria-labelledby={labelId}
        data-month={heading}
        bind:this={grid}
        aria-activedescendant={uid + "-" + selected}
        {onkeydown}
        onclick={click}
        oncontextmenu={context}
    >
        <div class="week weekday-row" role="row">
            {#each weekdays as weekday (weekday)}
                <div role="columnheader">{t(`datePicker.weekdays.${weekday}`)}</div>
            {/each}
        </div>
        {#each rows as week, i (i)}
            <div class="week" role="row" data-week={i} {@attach measureWeek}>
                {#each week as date, column (column)}
                    {#if date === null}
                        <div class="day" role="gridcell" aria-disabled="true"></div>
                    {:else}
                        {@const text = secondsToDay(date)}
                        {@const entries = pages.get(date) ?? empty}
                        {@const fits = capacity[i]}
                        {@const visible = entries.length > fits ? Math.max(0, fits - 1) : fits}
                        <div
                            id={uid + "-" + date}
                            class="day"
                            class:outside={!text.startsWith(heading)}
                            class:drop-target={date === dropDay}
                            data-day={date}
                            role="gridcell"
                            aria-label={text}
                            aria-selected={date === selected}
                        >
                            <div class="date-number"><time datetime={text} aria-current={date === today ? "date" : undefined}>{Number(text.slice(-2))}</time></div>
                            <div class="entries">
                                {#each entries.slice(0, visible) as page (page.id)}{@render row(page, "month", date)}{/each}
                                {#if entries.length > visible && fits > 0}
                                    <Button variant="text" class="calendar-more" onclick={() => choose(date)}>{t("calendar.remaining", { count: entries.length - visible })}</Button>
                                {/if}
                            </div>
                        </div>
                    {/if}
                {/each}
            </div>
        {/each}
    </div>
    {#if !readonly}
        <Resizer
            direction="vertical"
            label={t("calendar.agendaWidth")}
            origin={width - aside}
            min={width * .35}
            max={width * .8}
            changeCB={size => asidePreview = width - size}
            oncancel={() => asidePreview = undefined}
            oncommit={size => onwidth(Math.max(1, Math.round(width - size)))}
        />
    {/if}
    <section class="agenda" aria-label={secondsToDay(selected)}>
        <header class="agenda-header"><h2>{secondsToDay(selected)}</h2><span>{ids.length}</span></header>
        <VirtualList
            bind:this={list}
            {ids}
            label={secondsToDay(selected)}
            empty=""
            lines={1}
            {pending}
            selected={ids.findLast(id => selectedPages.has(id))}
            selectedItems={selectedPages}
            onrange={() => {}}
            {onopen}
            {onmove}
            oncontext={(id, x, y) => oncontext(id, x, y, true)}
        >
            {#snippet row(id)}
                {@const page = pageIndex.get(id)}
                {#if page}{@render agendaRow(page)}{/if}
            {/snippet}
        </VirtualList>
    </section>
</div>

{#snippet agendaRow(page: CalendarPage)}{@render row(page, "agenda", selected)}{/snippet}


<style>
    .calendar-layout {
        display: flex;
        flex: 1;
        min-height: 0;
    }
    .month-grid {
        display: grid;
        flex: 1;
        min-width: 0;
        grid-template-rows: var(--ui-row-height) repeat(6, minmax(calc(2 * var(--ui-row-height) + var(--ui-stroke)), 1fr));
        overflow: auto;
    }
    .month-grid:focus {
        outline: none;
    }
    .month-grid:focus-visible {
        outline: var(--ui-focus-width) solid var(--ui-focus);
        outline-offset: calc(-1 * var(--ui-focus-width));
    }
    .week {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
        min-height: 0;
    }
    .weekday-row {
        align-items: center;
        text-align: center;
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
        background: var(--ui-surface-window);
    }
    .day {
        display: flex;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
        border-block-end: var(--ui-stroke) solid var(--ui-divider);
        border-inline-end: var(--ui-stroke) solid var(--ui-divider);
        overflow: hidden;
    }
    .day[aria-selected="true"] {
        background: var(--ui-active-surface);
        color: var(--ui-active-text);
    }
    .month-grid .day.drop-target {
        box-shadow: inset 0 0 0 var(--ui-focus-width) var(--ui-focus);
    }
    .date-number {
        display: flex;
        flex: none;
        align-items: center;
        height: var(--ui-row-height);
        padding-inline: var(--ui-space-2);
        font-size: var(--ui-font-small);
    }
    .outside .date-number {
        color: var(--ui-text-disabled);
    }
    time[aria-current="date"] {
        color: var(--ui-active-text);
        font-weight: 700;
    }
    .entries {
        flex: 1;
        min-height: 0;
    }
    .entries :global(.calendar-more) {
        height: var(--ui-row-height);
        max-width: 100%;
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
        padding-inline: var(--ui-space-1);
    }
    .agenda {
        display: flex;
        flex-direction: column;
        flex: 0 0 var(--agenda-width);
        min-width: 0;
        min-height: 0;
        background: var(--ui-surface-window);
    }
    .month-grid + .agenda {
        border-inline-start: var(--ui-stroke) solid var(--ui-divider);
    }
    .agenda-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--ui-space-3);
        flex: none;
        color: var(--ui-text-secondary);
        padding: var(--ui-space-2) var(--ui-space-4);
        min-height: var(--ui-toolbar-height);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
    }
    .agenda-header h2 {
        margin: 0;
        font-size: var(--ui-font-body);
        font-weight: 600;
        color: var(--ui-text);
        font-variant-numeric: tabular-nums;
    }
    @container (max-width: 740px) {
        .calendar-layout {
            flex-direction: column;
            overflow: auto;
        }
        .month-grid {
            flex: 1 0 calc(13 * var(--ui-row-height) + 6 * var(--ui-stroke));
        }
        .calendar-layout > :global(.sash) {
            display: none;
        }
        .agenda {
            flex: 1 0 calc(8 * var(--ui-row-height));
            border-block-start: var(--ui-stroke) solid var(--ui-divider);
        }
        .month-grid + .agenda {
            border-inline-start: 0;
        }
    }
</style>


<script lang="ts">
    import { type Snippet } from "svelte";
    import { secondsToDay, secondsToMonth } from "../../../shared/content/time";
    import { type CalendarPage } from "../../../shared/workspace/calendar";
    import { t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import { pickerRows, weekLabels } from "../base/datePicker";
    import { currentWeekStart } from "../layout/preferences.svelte";
    import VirtualList from "../base/VirtualList.svelte";
    import Resizer from "../utils/Resizer.svelte";

    const weekdays = $derived(weekLabels(currentWeekStart()));
    type Props = {
        month: number;
        selected: number;
        today: number;
        pages: ReadonlyMap<number, CalendarPage[]>;
        dropDay?: number;
        agendaWidth?: number;
        readonly: boolean;
        pending: boolean;
        selectedPages: ReadonlySet<string>;
        labelId: string;
        row: Snippet<[CalendarPage, "month" | "agenda", number]>;
        onday: (day: number) => void;
        onkeydown: (event: KeyboardEvent) => void;
        onopen: (id: string) => void;
        onmove: (id: string) => void;
        oncontext: (id: string, x: number, y: number, agenda: boolean) => void;
        onwidth: (width: number) => void;
    };

    let {
        month,
        selected,
        today,
        pages,
        dropDay,
        agendaWidth,
        readonly,
        pending,
        selectedPages,
        labelId,
        row,
        onday,
        onkeydown,
        onopen,
        onmove,
        oncontext,
        onwidth
    }: Props = $props();
    const uid = $props.id();
    const empty: CalendarPage[] = [];
    let width = $state(0);
    let grid: HTMLElement;
    let list: VirtualList;
    const dayList = $derived(pages.get(selected) ?? empty);
    const ids = $derived(dayList.map(page => page.id));
    const pageIndex = $derived(new Map(dayList.map(page => [page.id, page])));
    const heading = $derived(secondsToMonth(month));
    const rows = $derived(pickerRows("day", month, currentWeekStart()));
    let asidePreview = $state<number>();
    const aside = $derived(Math.min(width * .65, Math.max(width * .2, asidePreview ?? agendaWidth ?? width / 3)));
    const capacity = $state([1, 1, 1, 1, 1, 1]);

    function measureWeek(week: Element): () => void {
        const index = Number(week.getAttribute("data-week"));
        const measure = (): void => {
            const header = week.querySelector(".date-number")?.getBoundingClientRect().height ?? 0;
            const available = week.querySelector(".entries")?.getBoundingClientRect().height ?? 0;
            if (header) capacity[index] = Math.floor(available / header);
        };
        const observer = new ResizeObserver(measure);
        observer.observe(week);
        return () => observer.disconnect();
    }

    export function focus(agenda = false): void {
        if (agenda) list?.focus();
        else grid?.focus({ preventScroll: true });
    }
    function choose(day: number): void {
        onday(day);
        focus();
    }
    function click(event: MouseEvent): void {
        const target = event.target as Element;
        const page = target.closest<HTMLElement>("[data-calendar-page]")?.dataset.calendarPage;
        if (page) {
            if (!target.closest(".ui-check")) onopen(page);
            return;
        }
        if (target.closest("button")) return;
        const day = target.closest<HTMLElement>("[data-day]")?.dataset.day;
        if (day !== undefined) choose(Number(day));
    }
    function context(event: MouseEvent): void {
        const id = (event.target as Element).closest<HTMLElement>("[data-calendar-page]")?.dataset.calendarPage;
        if (!id) return;
        event.preventDefault();
        oncontext(id, event.clientX, event.clientY, false);
    }
</script>