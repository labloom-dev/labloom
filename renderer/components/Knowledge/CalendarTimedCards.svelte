<div class="timed-cards" bind:this={root} onchange={check}></div>


<style>
    .timed-cards {
        display: contents;
    }
</style>


<script module lang="ts">
    import { type CalendarPage } from "../../../shared/workspace/calendar";

    export type TimedCardOptions = {
        id: (id: string, day: number) => string;
        complete: ReadonlySet<string>;
        drag: boolean;
        resize: boolean;
        check: boolean;
        reopen: boolean;
        finish: boolean;
        reopenLabel: string;
        finishLabel: string;
        untitled: string;
        toggle: (page: CalendarPage) => void;
    };
</script>


<script lang="ts">
    import { untrack } from "svelte";
    import { calendarClock } from "../../../shared/workspace/calendarTime";
    import { nativeCheckbox } from "../base/Checkbox.svelte";
    import { type WeekEntry } from "./calendarWeek";

    type Props = {
        entries: WeekEntry[];
        first: number;
        last: number;
        options: TimedCardOptions;
        selected: ReadonlySet<string>;
        dragged?: string;
        editing?: string;
    };

    let { entries, first, last, options, selected, dragged, editing }: Props = $props();
    let root: HTMLDivElement;
    type Card = {
        box: HTMLDivElement;
        element: HTMLDivElement;
        clock: HTMLSpanElement;
        title: HTMLSpanElement;
        check?: HTMLInputElement;
        resize?: HTMLSpanElement;
        entry?: WeekEntry;
        options?: TimedCardOptions;
    };
    // Mount nearby cards and retain them for the rest of the week.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- Node ownership is managed inside the effects.
    const cards = new Map<string, Card>();

    function create(document: Document, entry: WeekEntry, settings: TimedCardOptions): Card {
        const box = document.createElement("div"), element = document.createElement("div");
        const clock = document.createElement("span"), title = document.createElement("span");
        box.className = "card-position";
        element.className = "calendar-entry timeline";
        element.id = settings.id(entry.page.id, entry.day);
        element.dataset.calendarPage = entry.page.id;
        element.setAttribute("role", "option");
        clock.className = "page-time";
        title.className = "page-title";
        element.append(clock, title);
        box.append(element);
        return { box, element, clock, title };
    }
    function update(card: Card, entry: WeekEntry, settings: TimedCardOptions): void {
        const previous = card.entry, { page } = entry;
        if (previous === entry && card.options === settings) return;
        if (!previous || previous.from !== entry.from || previous.to !== entry.to || previous.lane !== entry.lane || previous.lanes !== entry.lanes) {
            card.box.style.cssText = `top:calc(${entry.from / 60} * var(--ui-calendar-hour-height));` +
                `height:max(var(--ui-row-height),calc(${(entry.to - entry.from) / 60} * var(--ui-calendar-hour-height)));` +
                `inset-inline-start:${100 * entry.lane / entry.lanes}%;width:${100 / entry.lanes}%`;
        }
        const timeChanged = previous?.time !== entry.time;
        if (timeChanged) card.clock.textContent = entry.time === null ? "" : calendarClock(entry.time);
        if (timeChanged || previous?.page.title !== page.title || card.options?.untitled !== settings.untitled) {
            card.title.textContent = page.title || settings.untitled;
            card.element.title = card.clock.textContent + " " + card.title.textContent;
        }
        const done = page.status !== null && settings.complete.has(page.status);
        card.element.classList.toggle("completed", done);
        card.element.toggleAttribute("data-draggable", settings.drag);
        if (page.hasStatus) {
            if (!card.check) {
                card.check = nativeCheckbox(card.element.ownerDocument);
                card.element.prepend(card.check);
            }
            card.check.checked = done;
            card.check.disabled = !settings.check || !(done ? settings.reopen : settings.finish);
            card.check.setAttribute("aria-label", done ? settings.reopenLabel : settings.finishLabel);
        }
        else if (card.check) {
            card.check.remove();
            card.check = undefined;
        }
        if (settings.resize && entry.last) {
            if (!card.resize) {
                const handle = card.element.ownerDocument.createElement("span");
                handle.setAttribute("data-calendar-resize", "");
                handle.setAttribute("aria-hidden", "true");
                card.element.append(handle);
                card.resize = handle;
            }
        }
        else if (card.resize) {
            card.resize.remove();
            card.resize = undefined;
        }
        card.entry = entry;
        card.options = settings;
    }
    function state(card: Card, id: string, selection: ReadonlySet<string>, drag?: string, edit?: string): void {
        const chosen = selection.has(id);
        card.element.setAttribute("aria-selected", String(chosen));
        card.element.classList.toggle("chosen", chosen);
        card.element.classList.toggle("drag-source", id === drag);
        card.box.hidden = id === edit;
    }

    $effect(() => {
        const available = new Set(entries.map(entry => entry.page.id)), settings = options;
        const fragment = root.ownerDocument.createDocumentFragment();
        for (const entry of entries) {
            const id = entry.page.id;
            let card = cards.get(id);
            if (!card) {
                if (id !== editing && (entry.from > last || Math.max(entry.to, entry.from + 30) < first)) continue;
                card = create(root.ownerDocument, entry, settings);
                cards.set(id, card);
                const added = card;
                untrack(() => state(added, id, selected, dragged, editing));
                fragment.append(card.box);
            }
            update(card, entry, settings);
        }
        for (const [id, card] of cards) if (!available.has(id)) {
            card.box.remove();
            cards.delete(id);
        }
        // eslint-disable-next-line svelte/no-dom-manipulating -- This container has no Svelte-managed children.
        root.append(fragment);
    });
    let changed: string[] = [];
    $effect(() => {
        const affected = [...selected, ...(dragged ? [dragged] : []), ...(editing ? [editing] : [])];
        for (const id of new Set([...changed, ...affected])) {
            const card = cards.get(id);
            if (card) state(card, id, selected, dragged, editing);
        }
        changed = affected;
    });

    function check(event: Event): void {
        const input = event.target;
        if (!(input instanceof HTMLInputElement)) return;
        const id = input.parentElement?.dataset.calendarPage, page = id && cards.get(id)?.entry?.page;
        if (!page) return;
        input.checked = page.status !== null && options.complete.has(page.status);
        options.toggle(page);
    }
</script>