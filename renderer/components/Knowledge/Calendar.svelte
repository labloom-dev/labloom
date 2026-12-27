<section
    class="calendar"
    bind:this={root}
    aria-label={commandLabel("calendar")}
    aria-busy={pending}
    data-calendar-layout={layout}
    data-history-page={user?.pageId}
    onpointerdown={beginDrag}
    onclickcapture={cancelClick}
    onkeydowncapture={guard}
    onkeydown={sectionKeys}
>
    <TableToolbar
        {query}
        bind:keyword
        {pending}
        {readonly}
        wrap
        bind:filterOpen={() => filterOpen, value => {
            filterOpen = value;
            if (!value) {
                filterFocus = undefined;
                addFocus = false;
            }
        }}
        addConditionFocus={addFocus ? filterId : undefined}
    >
        {#snippet head()}
            <div class="calendar-navigation">
                {#if user}
                    {#if naming}
                        <Input
                            label={t("viewBlock.name")}
                            placeholder={t("viewBlock.calendar")}
                            value={user.block.name ?? ""}
                            inputProps={{ "data-view-name": "", onblur: () => naming = false, onkeydown: event => {
                                if (isComposingKey(event)) return;
                                if (event.key === "Enter") event.currentTarget.blur();
                                if (event.key === keys.cancel) {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    naming = false;
                                    focusView();
                                }
                            } }}
                            onchange={name => updateSettings({}, { name: name.trim() || undefined })}
                        />
                    {:else}
                        <span class="calendar-name">{user.block.name || t("viewBlock.calendar")}</span>
                        <IconButton
                            icon="edit"
                            label={t("viewBlock.name")}
                            disabled={readonly}
                            onclick={() => {
                                naming = true;
                                void tick().then(() => root.querySelector<HTMLInputElement>("[data-view-name]")?.focus());
                            }}
                        />
                    {/if}
                {/if}
                <IconButton
                    icon="chevron-left"
                    label={t(layout === "month" ? "calendar.previousMonth" : "calendar.previousWeek")}
                    shortcut={shortcutText(keys.previousPage)}
                    onclick={() => shift(-1)}
                />
                <IconButton
                    icon="chevron-right"
                    label={t(layout === "month" ? "calendar.nextMonth" : "calendar.nextWeek")}
                    shortcut={shortcutText(keys.nextPage)}
                    onclick={() => shift(1)}
                />
                <IconButton
                    icon="calendar-today"
                    label={t(layout === "month" ? "calendar.today" : "datePicker.now")}
                    shortcut={shortcutText(keys.today)}
                    onclick={goToday}
                />
                <h2 id={uid + "-heading"}>{heading}</h2>
                {#if layout !== "timeline"}
                    <div class="calendar-layout">
                        <IconButton
                            icon="calendar-month"
                            label={t("calendar.month")}
                            pressed={layout === "month"}
                            disabled={readonly}
                            onclick={() => changeLayout("month")}
                        />
                        <IconButton
                            icon="calendar-week"
                            label={t("calendar.week")}
                            pressed={layout === "week"}
                            disabled={readonly}
                            onclick={() => changeLayout("week")}
                        />
                    </div>
                {/if}
            </div>
        {/snippet}
        {#snippet filters()}
            <TableFilters
                conditions={query.conditions}
                {choices}
                definitions={defs}
                {label}
                {names}
                {zone}
                focus={filterFocus}
                addConditionId={filterId}
                currentPage={!!user}
                onchange={changeConditions}
            />
        {/snippet}
        {#snippet actions()}
            <IconButton
                class="calendar-create"
                data-calendar-create
                icon={commandIcons.newPage}
                label={commandLabel("newPage")}
                shortcut={commandShortcut("newPage")}
                disabled={readonly || !fields.date || !!fields.date.readonly || pending || busy || !!draft}
                onclick={newPage}
            />
        {/snippet}
        {#snippet tail()}
            {#if user}
                {#if user.onexpand}
                    <IconButton icon="link-external" label={t("viewBlock.openTab")} onclick={user.onexpand} />
                {/if}
                <Menu
                    items={[
                        ...readonly ? [] : viewBlockTypeItems("calendar", type => {
                            if (user && !readonly) user.onsettings(switchBlockView({ ...user.block, query: { ...user.block.query, conditions: query.conditions } }, type, defs.values()));
                        }),
                        ...header(),
                        ...readonly ? [] : [{ label: t("editor.delete"), icon: actionIcons.remove, onselect: user.onremove }]
                    ]}
                >
                    {#snippet trigger({ props })}
                        <IconButton {...props} icon="ellipsis" data-view-options label={t("shell.more")} />
                    {/snippet}
                </Menu>
            {/if}
        {/snippet}
    </TableToolbar>
    <ViewConditions
        conditions={query.conditions}
        definitions={defs}
        {label}
        {zone}
        {names}
        {readonly}
        onchange={changeConditions}
        onfocus={index => {
            filterFocus = { index };
            filterOpen = true;
        }}
    />
    {#if error}
        <div class="calendar-error" role="alert">{message(error)} <Button onclick={() => refresh?.()}>{t("dialog.retry")}</Button></div>
    {/if}
    {#if layout === "month"}
        <CalendarMonth
            bind:this={month}
            month={displayed}
            selected={selectedDay ?? today}
            {today}
            pages={byDay}
            dropDay={drop?.day}
            agendaWidth={settings.agendaWidth}
            {readonly}
            {pending}
            selectedPages={selected}
            labelId={uid + "-heading"}
            row={monthRow}
            onday={selectDay}
            onkeydown={gridKeys}
            onopen={open}
            onmove={id => selected = new Set([id])}
            oncontext={context}
            onwidth={agendaWidth => updateSettings({ agendaWidth })}
        />
    {:else}
        <CalendarWeek
            bind:this={week}
            days={weekDays}
            {columns}
            {today}
            nowMinute={clock.minute}
            timed={layout === "timeline"}
            {timedOptions}
            {selected}
            dragged={draggedId}
            {step}
            {selectedDay}
            selectedMinute={minute}
            {drop}
            active={active || selected.size ? entryId(active ?? [...selected].at(-1)!, selectedDay) : undefined}
            editing={draft}
            labelId={uid + "-heading"}
            {scrollPosition}
            {scrollRevision}
            card={weekCard}
            onkeydown={gridKeys}
            onclick={clickWeek}
            oncontextmenu={contextWeek}
            onposition={value => scrollPosition = value}
        />
    {/if}
</section>

<Menu
    bind:open={menu}
    anchor={menuAnchor}
    items={menuItems}
    first
    onrestore={() => layout === "month" ? month?.focus(fromAgenda) : week?.focus()}
/>

{#snippet monthRow(page: CalendarPage, mode: "month" | "agenda", date: number)}
    {@render pageRow(page, mode, date, mode === "agenda" && page.start !== null ? calendarPoint(page.start, zone).minute : null)}
{/snippet}
{#snippet weekCard(entry: WeekEntry)}
    {@render pageRow(entry.page, layout === "timeline" ? "timeline" : "week", entry.day, entry.time)}
{/snippet}
{#snippet pageRow(page: CalendarPage, mode: "month" | "agenda" | "week" | "timeline", date: number, time: number | null)}
    <div
        class="calendar-entry {mode}"
        class:completed={done(page)}
        class:chosen={selected.has(page.id)}
        class:drag-source={page.id === draggedId}
        id={entryId(page.id, date) + (mode === "agenda" ? "-agenda" : "")}
        data-calendar-page={page.id}
        data-draggable={canDrag(page) || undefined}
        role={mode === "week" || mode === "timeline" ? "option" : undefined}
        aria-selected={mode === "week" || mode === "timeline" ? selected.has(page.id) : undefined}
    >
        {#if draft?.id === page.id && draft.day === date}
            <TableCellEditor
                label={t("quickOpen.title")}
                value={draft.value}
                onstage={() => false}
                onchange={value => {
                    if (draft) draft.value = String(value);
                }}
                onfinish={(save, focus) => void finishTitle(save, focus)}
            >
                {#snippet contents()}{/snippet}
            </TableCellEditor>
        {:else}
            {#if page.hasStatus}
                <Checkbox
                    label={toggleLabel(page)}
                    hideLabel
                    native={mode === "week"}
                    bind:checked={() => done(page), () => {}}
                    disabled={!canToggle(page)}
                    onclick={event => event.stopPropagation()}
                    onchange={() => toggle(page)}
                />
            {/if}
            {#if time !== null && mode !== "agenda"}<span class="page-time">{calendarClock(time)}</span>{/if}
            {#if mode === "month"}
                <Button variant="text" class="calendar-page"><span class="page-title">{page.title || t("shell.untitled")}</span></Button>
            {:else}
                <span class="page-title" data-list-label={mode === "agenda" || undefined} title={page.title}>{page.title || t("shell.untitled")}</span>
            {/if}
            {#if time !== null && mode === "agenda"}<span class="page-time">{calendarClock(time)}</span>{/if}
        {/if}
    </div>
{/snippet}


<style>
    .calendar-navigation, .calendar-layout {
        display: flex;
        align-items: center;
        gap: var(--ui-space-2);
        min-width: 0;
    }
    .calendar-layout {
        margin-inline-start: var(--ui-space-2);
    }
    .calendar {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-height: 0;
        container-type: inline-size;
        background: var(--ui-surface-window);
        color: var(--ui-text);
        user-select: none;
    }
    .calendar-name {
        max-width: var(--ui-tab-max-width);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .calendar :global(.calendar-create) {
        margin-inline-start: auto;
    }
    h2 {
        margin: 0;
        font-size: var(--ui-font-body);
        font-weight: 600;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
    }
    .calendar-error {
        padding: var(--ui-space-2) var(--ui-space-3);
        font-size: var(--ui-font-small);
        color: var(--ui-text-danger);
    }
    .calendar-entry {
        display: flex;
        align-items: center;
        gap: var(--ui-space-1);
        height: var(--ui-row-height);
        min-width: 0;
        padding-inline: var(--ui-space-1);
        overflow: hidden;
    }
    .calendar-entry[data-draggable] {
        touch-action: none;
    }
    .calendar-entry.week {
        cursor: default;
        border-radius: var(--ui-radius-small);
    }
    .calendar-entry.week:hover {
        background: var(--ui-hover);
    }
    .calendar-entry.chosen.week {
        background: var(--ui-active-surface);
        color: var(--ui-active-text);
    }
    .calendar-entry :global(.ui-check) {
        flex: none;
        height: var(--ui-row-height);
    }
    .calendar-entry :global(.native-check) {
        height: var(--ui-icon-normal);
    }
    .calendar-entry .page-title {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .calendar-entry .page-time {
        color: var(--ui-text-secondary);
        font-variant-numeric: tabular-nums;
        font-size: var(--ui-font-small);
    }
    .calendar-entry.completed .page-title {
        color: var(--ui-text-secondary);
        text-decoration: line-through;
    }
    .calendar-entry.drag-source {
        opacity: .4;
    }
    .calendar-entry :global(.calendar-page) {
        flex: 1;
        height: var(--ui-row-height);
        min-width: 0;
        justify-content: flex-start;
        padding-inline: var(--ui-space-1);
    }
</style>


<script module lang="ts">
    import { commandShortcut } from "../../keybindings.svelte";
    import { primaryModifier, otherModifier, localShortcut, shortcutText } from "../../keys";
    import { type HistorySource } from "../../../shared/history/ipc";
    import { type AttributeDefinition } from "../../../shared/types/attributes";
    import { type CalendarLocation } from "../../../shared/workspace/calendar";
    import { type BlockView } from "../../../shared/workspace/viewBlock";

    type BlockProps = {
        viewType: "user";
        tabId: string;
        pageId: string;
        block: BlockView;
        source: HistorySource;
        readonly?: boolean;
        onsettings: (view: BlockView) => void;
        onremove: () => void;
        onundo: (direction: "undo" | "redo") => void;
        onexit?: () => void;
        onexpand?: () => void;
        initialFilter?: boolean;
        initialDefinitions?: AttributeDefinition[];
        initialLocation?: CalendarLocation;
        onlocation?: (location: CalendarLocation) => void;
    };
</script>


<script lang="ts">
    import { actionIcons, commandIcons } from "../utils/commandIcons";
    import { onMount, tick, untrack } from "svelte";
    import { SvelteMap } from "svelte/reactivity";
    import { calendarShortcuts as keys, isComposingKey } from "../../../shared/content/commands";
    import { nowSeconds, secondsPerDay, secondsToDay, secondsToMonth, startOfWeek, validTimeSeconds } from "../../../shared/content/time";
    import { type AttributeValue, type AttributeType } from "../../../shared/types/attributes";
    import { calendarDateTypes, calendarDefinitions, calendarField, defaultCalendar, type CalendarSettings, type CalendarPage } from "../../../shared/workspace/calendar";
    import { calendarClock, calendarCreation, calendarCreationPoint, calendarDuration, calendarEdit, calendarPoint, calendarSnap, type CalendarPoint } from "../../../shared/workspace/calendarTime";
    import { repairFilterPages, repairViewQuery, type ViewCondition } from "../../../shared/workspace/query";
    import { switchBlockView } from "../../../shared/workspace/viewBlock";
    import { copyData } from "../copyData";
    import { commandLabel, currentLanguage, failure, message, t, type ErrorValue } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import Checkbox from "../base/Checkbox.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Input from "../base/Input.svelte";
    import Menu, { type MenuItem } from "../base/Menu.svelte";
    import { clampPickerDay, movePickerDay, pickerPageStart, pickerRows, shiftPickerPage } from "../base/datePicker";
    import { hasOpenLayer } from "../base/topLayer";
    import { dragPreview } from "../Editor/dragPreview";
    import { registerEditing } from "../layout/commands";
    import { openPage } from "../layout/navigation";
    import { currentTimeZone, currentWeekStart } from "../layout/preferences.svelte";
    import { registerViewMenu } from "../Tab/viewMenu";
    import { type ViewProps } from "../Tab/views";
    import { propertyName } from "./attributeLabels";
    import CalendarMonth from "./CalendarMonth.svelte";
    import { type TimedCardOptions } from "./CalendarTimedCards.svelte";
    import CalendarWeek from "./CalendarWeek.svelte";
    import { calendarWeek, type WeekEntry } from "./calendarWeek";
    import { confirmed } from "./confirmation.svelte";
    import { perform } from "./feedback.svelte";
    import { pageMenu } from "./pageMenu";
    import { write } from "./pageSessions";
    import TableCellEditor from "./TableCellEditor.svelte";
    import TableFilters from "./TableFilters.svelte";
    import TableToolbar from "./TableToolbar.svelte";
    import ViewConditions from "./ViewConditions.svelte";
    import { viewBlockTypeItems } from "./viewBlockState";

    type Props = ViewProps<"calendar"> | BlockProps;

    let props: Props = $props();
    const user = $derived(props.viewType === "user" ? props : undefined);
    const readonly = $derived(!!user?.readonly);
    const settings: CalendarSettings = $derived(props.viewType === "calendar" ? props.params :
        { ...(props.block.calendar ?? defaultCalendar), conditions: props.block.query.conditions });
    const uid = $props.id(), filterId = uid + "-filter";
    const session = crypto.randomUUID();
    const initial = untrack(() => props.viewType === "calendar" ? props.params : props.initialLocation);
    function savedDay(value?: number): number | undefined {
        return validTimeSeconds("day", value) ? clampPickerDay(value) : undefined;
    }
    let anchor = $state(savedDay(initial?.anchor));
    let day = $state(savedDay(initial?.day));
    let minute = $state(initial?.minute);
    let selected = $state.raw<ReadonlySet<string>>(new Set(initial?.selected));
    let active = $state<string>();
    let scrollPosition = $state(initial?.scroll);
    let scrollRevision = $state(0);
    let keyword = $state(initial?.keyword ?? "");
    let applied = $state(initial?.keyword ?? "");
    let filterOpen = $state(untrack(() => !!user?.initialFilter));
    let addFocus = $state(untrack(() => filterOpen));
    let filterFocus = $state<{ index: number }>();
    let naming = $state(false);
    let now = $state(nowSeconds());
    const weekStartsOn = $derived(currentWeekStart());
    const zone = $derived(currentTimeZone());
    const language = $derived(currentLanguage());
    const clock = $derived(calendarPoint(now, zone));
    const today = $derived(clock.day);
    const compare = $derived(new Intl.Collator(language === "zh-CN" ? "zh-CN-u-co-pinyin" : language, { numeric: true }).compare);
    let definitions = $state.raw<AttributeDefinition[]>(untrack(() => user?.initialDefinitions ?? []));
    const defs = $derived(new Map(definitions.map(definition => [definition.id, definition])));
    const fields = $derived(calendarDefinitions(settings, defs));
    const precision = $derived(definitions.length ? fields.date?.type ?? "day" : settings.date.type);
    const layout = $derived(precision === "day" ? settings.layout : "timeline");
    const period = $derived(layout === "month" ? pickerPageStart("day", anchor ?? today) : startOfWeek(day ?? anchor ?? today, weekStartsOn));
    const selectedDay = $derived(day ?? (layout === "month" ? (pickerPageStart("day", today) === period ? today : period) : undefined));
    const lookupQuery = $derived(repairViewQuery({ conditions: settings.conditions, sort: [] }, defs));
    let missing = $state.raw<ReadonlySet<string>>(new Set());
    let names = $state.raw<Record<string, string>>({});
    const query = $derived(repairFilterPages(lookupQuery, defs, missing));
    const lookupKey = $derived(JSON.stringify([period, layout, settings.date, settings.start, settings.end, settings.status,
        lookupQuery.conditions, applied, zone, weekStartsOn, language, lookupQuery.conditions.some(condition => condition.values.some(value =>
            value && typeof value === "object" && value.kind === "relative")) ? today : null]));
    const choices = $derived(["title", "kind", ...definitions.filter(def => !def.hidden).map(def => def.id)]);
    let response = $state.raw<{ key: string; period: number; layout: typeof layout; rows: CalendarPage[] }>();
    let loading = $state(true);
    let error = $state<ErrorValue>("");
    let busy = $state(false);
    const pending = $derived(loading || response?.key !== lookupKey || keyword.trim() !== applied.trim());
    const displayed = $derived(response?.layout === layout ? response.period : period);
    const weekDays = $derived(Array.from({ length: 7 }, (_, i) => displayed + i * secondsPerDay));
    const heading = $derived(layout === "month" ? secondsToMonth(displayed) : `${secondsToDay(displayed)}–${secondsToDay(weekDays[6])}`);
    const retained = new SvelteMap<string, { page: CalendarPage; saved: boolean }>();
    const noPages: CalendarPage[] = [];
    const pages = $derived.by(() => {
        const rows = response?.layout === layout ? response.rows : noPages;
        if (!retained.size) return rows;
        const waiting = [...retained.values()].map(item => item.page).filter(page => !rows.some(row => row.id === page.id));
        return [...rows, ...waiting];
    });
    const pageIndex = $derived(new Map(pages.map(page => [page.id, page])));
    const byDay = $derived.by(() => {
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- This map is rebuilt as a single snapshot.
        const result = new Map<number, CalendarPage[]>();
        if (layout !== "month") return result;
        for (const page of pages) {
            const bucket = result.get(page.date);
            if (bucket) bucket.push(page);
            else result.set(page.date, [page]);
        }
        return result;
    });
    const columns = $derived(layout === "month" ? [] : calendarWeek(pages, weekDays, precision, zone, compare));
    const statuses = $derived(fields.status?.metadata.options ?? []);
    const complete = $derived(new Set(statuses.filter(item => item.group === "complete").map(item => item.id)));
    const openOption = $derived(statuses.find(item => item.group === "incomplete")?.id);
    const doneOption = $derived(statuses.find(item => item.group === "complete")?.id);
    const writableDate = $derived(!!fields.date && !fields.date.readonly && !readonly);
    const writableEnd = $derived(!!fields.end && !fields.end.readonly && writableDate);
    const writableStatus = $derived(!!fields.status && !fields.status.readonly && !readonly);
    const timedOptions: TimedCardOptions = $derived({ id: entryId, complete, drag: writableDate, resize: writableEnd, check: writableStatus,
        reopen: !!openOption, finish: !!doneOption,
        reopenLabel: t("calendar.reopen"), finishLabel: t("calendar.complete"), untitled: t("shell.untitled"), toggle });
    let root: HTMLElement;
    let month = $state<CalendarMonth>();
    let week = $state<CalendarWeek>();
    const step = $derived(precision === "hour" ? 60 : 30);
    let refresh: (() => void) | undefined;

    function label(id: string): string {
        if (id === "title") return t("quickOpen.title");
        if (id === "kind") return t("library.type");
        const definition = defs.get(id);
        return definition ? propertyName(definition) : id;
    }
    function currentLocation(): CalendarLocation {
        return { anchor, day, minute, keyword, selected: [...selected], scroll: scrollPosition };
    }
    function saveLocation(location: CalendarLocation): void {
        if (props.viewType === "user") props.onlocation?.(location);
        else {
            const params = props.params;
            if (Object.entries(location).some(([key, value]) => JSON.stringify(value) !== JSON.stringify(params[key as keyof CalendarLocation])))
                props.onparams({ ...params, ...location });
        }
    }
    $effect(() => {
        const value = keyword;
        const timer = setTimeout(() => applied = value, 200);
        return () => clearTimeout(timer);
    });
    $effect(() => {
        const location = currentLocation();
        if (props.viewType === "user" && !props.onlocation) return;
        const timer = setTimeout(() => saveLocation(location), 100);
        return () => clearTimeout(timer);
    });
    $effect(() => {
        void lookupKey;
        untrack(() => refresh?.());
    });

    function storedFields(next: CalendarSettings): CalendarSettings {
        if (!definitions.length) return next;
        const { date, start, end, status } = calendarDefinitions(next, defs);
        return { ...next, date: date ? calendarField(date) : defaultCalendar.date, start: start && calendarField(start),
            end: date?.type !== "day" && end ? calendarField(end) : undefined,
            status: status && calendarField(status) };
    }
    function updateSettings(patch: Partial<CalendarSettings>, block?: Partial<BlockView>): void {
        if (readonly) return;
        const { conditions, date, start, end, status, layout: savedLayout, agendaWidth } = settings;
        const next = storedFields({ conditions: definitions.length ? query.conditions : conditions, date, start, end, status, layout: savedLayout, agendaWidth, ...patch });
        if (props.viewType === "calendar") props.onparams(copyData({ ...next, ...currentLocation() }));
        else {
            const { conditions, ...calendar } = next;
            const updated = { ...props.block, query: { ...props.block.query, conditions }, calendar, ...block };
            if (JSON.stringify(updated) !== JSON.stringify(props.block)) props.onsettings(copyData(updated));
        }
    }
    function changeConditions(conditions: ViewCondition[]): void {
        updateSettings({ conditions });
    }
    function changeLayout(next: "month" | "week"): void {
        if (next === layout || readonly) return;
        anchor = next === "week" ? selectedDay ?? period : clampPickerDay(period);
        if (next === "month" && day !== undefined && pickerPageStart("day", day) !== pickerPageStart("day", anchor)) day = undefined;
        updateSettings({ layout: next });
    }
    function header(): MenuItem[] {
        function options<T extends AttributeType>(type: T, id: string | undefined, select: (definition: AttributeDefinition & { type: T }) => void,
            exclude?: string): MenuItem[] {
            return definitions.filter(def => !def.hidden && def.type === type && def.id !== exclude).map(def => ({
                label: propertyName(def), checked: def.id === id, onselect: () => select(def as AttributeDefinition & { type: T })
            }));
        }
        function optional<T extends AttributeType>(type: T, id: string | undefined, select: (definition?: AttributeDefinition & { type: T }) => void): MenuItem[] {
            return [{ label: t("property.none"), checked: !id, onselect: () => select() }, ...options(type, id, select, fields.date?.id)];
        }
        const dates = calendarDateTypes.flatMap(type => {
            const items = options(type, fields.date?.id, def => {
                if (layout === "month" && def.type !== "day") anchor = selectedDay ?? period;
                if (fields.date?.id !== def.id) {
                    minute = undefined;
                    scrollPosition = undefined;
                    scrollRevision++;
                    updateSettings({ date: calendarField(def) });
                }
            });
            return items.length ? [{ label: t(`attributeType.${type}`), items }] : [];
        });
        return [
            { label: t("calendar.chooseDate"), disabled: !dates.length || readonly, items: dates },
            { label: t("calendar.chooseStart"), disabled: layout === "timeline" || readonly, items: optional("minute", fields.start?.id,
                def => updateSettings({ start: def && calendarField(def) })) },
            { label: t("calendar.chooseEnd"), disabled: precision === "day" || readonly, items: precision === "day" ? [] : optional(precision, fields.end?.id,
                def => updateSettings({ end: def && calendarField(def) })) },
            { label: t("calendar.chooseStatus"), disabled: readonly, items: optional("status", fields.status?.id,
                def => updateSettings({ status: def && calendarField(def) })) }
        ];
    }

    onMount(() => {
        let schemaDirty = !definitions.length, requested = false, running = false, alive = true;
        async function load(): Promise<void> {
            if (schemaDirty) {
                schemaDirty = false;
                try {
                    const next = await window.api.attributes.definitions();
                    if (!alive) return;
                    definitions = next;
                }
                catch (problem) {
                    schemaDirty = true;
                    throw problem;
                }
            }
            const key = lookupKey, at = period, mode = layout;
            const days = mode === "month" ? pickerRows("day", at, weekStartsOn).flat().filter(date => date !== null) : [at, at + 6 * secondsPerDay];
            const { date, start, end, status } = settings;
            // Only a read started after a creation was saved can settle its temporary card.
            const saved = [...retained.values()].filter(item => item.saved).map(item => item.page.id);
            const result = await window.api.pages.calendarIndex(copyData({ session, pageId: user?.pageId, language, keyword: applied,
                conditions: lookupQuery.conditions, date, start, end, status, from: days[0], to: days.at(-1)! + secondsPerDay }));
            if (!alive || key !== lookupKey) return;
            if (missing.size || result.missingPages?.length) missing = new Set(result.missingPages);
            names = result.names ?? {};
            response = { key, period: at, layout: mode, rows: result.rows };
            for (const id of saved) retained.delete(id);
            if (selected.size) {
                const visible = new Set(result.rows.map(item => item.id));
                const next = [...selected].filter(id => visible.has(id) || retained.has(id));
                if (next.length !== selected.size) selected = new Set(next);
            }
            error = "";
        }
        refresh = () => {
            requested = true;
            if (running) return;
            running = true;
            queueMicrotask(async () => {
                loading = response?.key !== lookupKey;
                try {
                    while (alive && requested) {
                        requested = false;
                        await load();
                    }
                }
                catch (problem) {
                    if (alive) error = failure(problem);
                }
                finally {
                    loading = running = false;
                    if (alive && requested) refresh?.();
                }
            });
        };
        const changed = window.api.pages.onChanged(change => {
            schemaDirty ||= !!change.definition;
            if (change.definition || (change.summaryPages ?? change.pages).length || change.purged?.length || change.recycledPages?.length) refresh?.();
        });
        const menu = props.viewType === "calendar" ? registerViewMenu(props.tabId, header) : undefined;
        const editing = user && registerEditing(root, command => {
            if (!readonly && (command === "undo" || command === "redo")) user?.onundo(command);
        }, { history: !!user });
        const flush = (): void => {
            if (draft) void finishTitle(true, false);
        };
        window.addEventListener("workspace-flush", flush);
        let timer: ReturnType<typeof setTimeout>;
        function updateClock(): void {
            now = nowSeconds();
            timer = setTimeout(updateClock, 60000 - Date.now() % 60000);
        }
        updateClock();
        refresh();
        return () => {
            alive = false;
            refresh = undefined;
            clearTimeout(timer);
            window.removeEventListener("workspace-flush", flush);
            changed();
            menu?.();
            editing?.();
            cancelDrag();
            void window.api.pages.releaseView(session).catch(() => {});
        };
    });

    export function focusView(): void {
        if (layout === "month") month?.focus();
        else week?.focus();
    }
    export function resizeView(height: number): void {
        updateSettings({}, { height });
    }
    function selectDay(date: number, follow = false): void {
        day = clampPickerDay(date);
        minute = undefined;
        active = undefined;
        selected = new Set();
        if (follow) anchor = day;
    }
    function shift(amount: number): void {
        if (layout === "month") {
            const base = selectedDay !== undefined && pickerPageStart("day", selectedDay) === period ? selectedDay : period;
            selectDay(shiftPickerPage("day", base, amount), true);
        }
        else {
            anchor = clampPickerDay(period + amount * 7 * secondsPerDay);
            day = minute = undefined;
            active = undefined;
            selected = new Set();
            scrollPosition = undefined;
        }
    }
    function goToday(): void {
        now = nowSeconds();
        selectDay(today, true);
        scrollPosition = undefined;
        scrollRevision++;
        if (layout !== "month") week?.reveal(today);
    }
    function chooseEntry(entry: WeekEntry, toggle = false): void {
        const id = entry.page.id;
        if (!toggle) selected = new Set([id]);
        else selected = new Set(selected.has(id) ? [...selected].filter(value => value !== id) : [...selected, id]);
        active = selected.has(id) ? id : undefined;
        day = entry.day;
        minute = layout === "timeline" ? Math.min(1440 - step, Math.floor(entry.from / step) * step) : undefined;
        week?.reveal(entry.day, id);
    }
    function open(id: string): void {
        selected = new Set([id]);
        openPage(id, { currentGroup: true });
    }
    function clickWeek(event: MouseEvent): void {
        const hit = event.target as Element;
        if (hit.closest(".ui-check, [data-cell-editor]")) return;
        const cell = hit.closest<HTMLElement>("[data-day]");
        if (cell?.dataset.day === undefined) return;
        const date = Number(cell.dataset.day);
        const id = hit.closest<HTMLElement>("[data-calendar-page]")?.dataset.calendarPage;
        const entry = columns[weekDays.indexOf(date)]?.find(row => row.page.id === id);
        if (entry) chooseEntry(entry, primaryModifier(event));
        else {
            selectDay(date);
            const point = layout === "timeline" && week?.pointAt(event.clientX, event.clientY);
            if (point) minute = Math.min(1440 - step, Math.floor(point.minute / step) * step);
        }
        week?.focus();
    }
    function arrow(key: string): boolean {
        const offsets: Record<string, number> = { [keys.left]: -1, [keys.right]: 1, [keys.up]: -7, [keys.down]: 7 };
        const offset = offsets[key];
        if (!offset) return false;
        if (layout === "month") {
            selectDay(movePickerDay("day", selectedDay ?? today, offset), true);
            return true;
        }
        const date = day ?? (weekDays.includes(today) ? today : weekDays[0]);
        const column = weekDays.indexOf(date);
        if (column < 0) return true;
        const current = columns[column], index = current.findIndex(entry => entry.page.id === (active ?? [...selected].at(-1)));
        const entry = current[index];
        let next: WeekEntry | undefined;
        if (Math.abs(offset) === 1) {
            const other = columns[column + offset];
            if (!other) return true;
            const time = entry?.from ?? minute ?? 0;
            next = layout === "timeline" ? other.reduce<WeekEntry | undefined>((best, row) => !best || Math.abs(row.from - time) < Math.abs(best.from - time) ? row : best, undefined)
                : other[Math.max(0, Math.min(index, other.length - 1))];
            if (!next) {
                const point = minute;
                selectDay(weekDays[column + offset]);
                minute = point;
                week?.reveal(day!);
            }
        }
        else if (index >= 0) next = current[index + Math.sign(offset)];
        else if (layout === "timeline" && minute !== undefined) next = offset > 0 ? current.find(row => row.from >= minute!) : current.findLast(row => row.from <= minute!);
        else next = offset > 0 ? current[0] : current.at(-1);
        if (next) chooseEntry(next);
        return true;
    }
    function gridKeys(event: KeyboardEvent): void {
        if (event.defaultPrevented || isComposingKey(event) || event.altKey || otherModifier(event) ||
            (event.target as Element).closest(".ui-check, [data-cell-editor]")) return;
        const key = event.key, id = active ?? [...selected].at(-1);
        if (key === keys.open && id && pageIndex.has(id) && layout !== "month") {
            if (!event.repeat) openPage(id, { currentGroup: !primaryModifier(event), otherGroup: primaryModifier(event) });
        }
        else if (primaryModifier(event)) return;
        else if (key === keys.trash && selected.size && !readonly) removePages([...selected]);
        else if ((localShortcut(event, keys.context) || localShortcut(event, keys.menu)) && id) {
            const row = document.getElementById(entryId(id, day));
            const rect = (row ?? event.currentTarget as HTMLElement).getBoundingClientRect();
            context(id, rect.left, rect.bottom, false);
        }
        else if (key === keys.previousPage) shift(-1);
        else if (key === keys.nextPage) shift(1);
        else if (key === keys.today) goToday();
        else if (!arrow(key)) return;
        event.preventDefault();
        event.stopPropagation();
    }
    function sectionKeys(event: KeyboardEvent): void {
        if (event.defaultPrevented || isComposingKey(event)) return;
        if (user?.onexit && event.key === keys.cancel && !hasOpenLayer() && !draft && !naming) {
            event.preventDefault();
            event.stopPropagation();
            user.onexit();
        }
        else if (event.key === keys.trash && (event.target as Element).closest(".agenda .virtual-list") && selected.size && !readonly)
            removePages([...selected]);
    }
    function guard(event: KeyboardEvent): void {
        if (!isComposingKey(event) || event.key !== "Enter" && event.key !== " ") return;
        if ((event.target as Element).closest("button, input[type=checkbox]")) {
            event.preventDefault();
            event.stopPropagation();
        }
    }

    let draft = $state<{ id: string; day: number; value: string; source: HistorySource; creation: NonNullable<ReturnType<typeof calendarCreation>> }>();
    $effect(() => {
        const edit = draft, current = week;
        void columns;
        if (edit && current) untrack(() => current.reveal(edit.day, edit.id));
    });
    function newPage(): void {
        if (readonly || pending || busy || draft) return;
        const first = period, to = layout === "month" ? shiftPickerPage("day", first, 1) : first + 7 * secondsPerDay;
        const point = layout === "month" && selectedDay !== undefined ? { day: selectedDay, minute: 0 } : calendarCreationPoint(precision, first, to, clock,
            selectedDay !== undefined && (precision === "day" || minute !== undefined) ? { day: selectedDay, minute: minute ?? 0 } : undefined);
        const creation = calendarCreation({ ...settings, conditions: query.conditions }, defs, point, zone, now, weekStartsOn, user?.pageId);
        const { date, start, end, status } = fields;
        if (!creation || !date) return;
        const { kind, initial } = creation, source = props.source;
        const id = crypto.randomUUID();
        if (layout === "month") {
            busy = true;
            void perform(async () => {
                try {
                    await write(() => window.api.pages.create(source, "", initial, undefined, kind, { id, writeId: crypto.randomUUID() }));
                    open(id);
                }
                finally {
                    busy = false;
                }
            });
            return;
        }
        if (!weekDays.includes(point.day)) anchor = point.day;
        day = point.day;
        minute = precision === "day" ? undefined : Math.floor(point.minute / step) * step;
        active = id;
        selected = new Set([id]);
        const number = (def?: AttributeDefinition): number | null => def && typeof initial[def.id] === "number" ? initial[def.id] as number : null;
        retained.set(id, { saved: false, page: { id, kind, title: "", date: initial[date.id] as number, start: number(start), end: number(end),
            status: status && typeof initial[status.id] === "string" ? initial[status.id] as string : null, hasStatus: !!status, pinned: !!initial.pinned } });
        draft = { id, day: point.day, value: "", source, creation };
    }
    async function finishTitle(save: boolean, focus: boolean): Promise<void> {
        const edit = draft;
        if (!edit) return;
        draft = undefined;
        if (save && !readonly) {
            const temporary = { ...retained.get(edit.id)!.page, title: edit.value };
            retained.set(edit.id, { page: temporary, saved: false });
            busy = true;
            try {
                const { kind, initial } = edit.creation;
                await write(() => window.api.pages.create(copyData(edit.source), edit.value, copyData(initial), undefined, kind,
                    { id: edit.id, writeId: crypto.randomUUID() }));
                retained.set(edit.id, { page: temporary, saved: true });
                error = "";
                refresh?.();
            }
            catch (problem) {
                error = failure(problem);
                draft = edit;
                return;
            }
            finally {
                busy = false;
            }
        }
        else {
            retained.delete(edit.id);
            if (active === edit.id) active = undefined;
            if (selected.has(edit.id)) selected = new Set([...selected].filter(id => id !== edit.id));
        }
        if (focus) await tick().then(focusView);
    }
    function removePages(ids: string[]): void {
        if (!readonly && ids.length) void perform(async () => {
            await write(() => confirmed(token => window.api.pages.trash(ids, props.source, token)));
        });
    }
    function editPage(id: string, update: (attributes: Record<string, AttributeValue>) => Record<string, AttributeValue> | undefined): void {
        if (readonly) return;
        void perform(() => write(async () => {
            const { page } = await window.api.pages.readObjects(id, [id]);
            if (!page || page.attributes.deleted || readonly) return;
            const attributes = update(page.attributes);
            if (attributes) await confirmed(token => window.api.pages.commitEdit({ pageId: id, batch: 0, blocks: [], attributes }, props.source, token));
        }));
    }
    function done(page: CalendarPage): boolean {
        return page.status !== null && complete.has(page.status);
    }
    function toggleLabel(page: CalendarPage): string {
        return t(done(page) ? "calendar.reopen" : "calendar.complete");
    }
    function canToggle(page: CalendarPage): boolean {
        return !!(!readonly && fields.status && !fields.status.readonly && (done(page) ? openOption : doneOption));
    }
    function toggle(page: CalendarPage): void {
        const status = fields.status;
        if (!status || !canToggle(page)) return;
        editPage(page.id, attributes => {
            const value = attributes[status.id];
            const option = typeof value === "string" && complete.has(value) ? openOption : doneOption;
            return option && Object.hasOwn(attributes, status.id) ? { [status.id]: option } : undefined;
        });
    }
    function entryId(id: string, date?: number): string {
        return uid + "-" + date + "-" + id;
    }
    let menu = $state(false);
    let point = $state({ x: 0, y: 0 });
    let target = $state.raw<CalendarPage>();
    let fromAgenda = false;
    const menuAnchor = { getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0) };
    const menuItems = $derived.by(() => {
        if (!menu || !target) return [];
        const page = target, ids = selected.has(page.id) ? [...selected] : [page.id];
        const allEditable = !readonly && ids.every(id => pageIndex.get(id)?.kind === "editable");
        const items: MenuItem[] = pageMenu({ id: page.id, kind: page.kind, attributes: { pinned: page.pinned } }, props.source, ids, true, allEditable)
            .filter(item => !readonly || item.id === "open" || item.id === "openSide")
            .map(item => ({ label: item.label, icon: item.icon, disabled: item.disabled, shortcut: item.shortcut, onselect: item.run }));
        if (page.hasStatus && canToggle(page)) items.unshift({ label: toggleLabel(page), icon: done(page) ? actionIcons.unread : actionIcons.read, onselect: () => toggle(page) });
        return items;
    });
    function context(id: string, x: number, y: number, agenda: boolean): void {
        const page = pageIndex.get(id);
        if (!page) return;
        if (!selected.has(id)) selected = new Set([id]);
        active = id;
        fromAgenda = agenda;
        target = page;
        point = { x, y };
        menu = true;
    }
    function contextWeek(event: MouseEvent): void {
        const hit = event.target as Element;
        const id = hit.closest<HTMLElement>("[data-calendar-page]")?.dataset.calendarPage;
        if (!id) return;
        event.preventDefault();
        const date = hit.closest<HTMLElement>("[data-day]")?.dataset.day;
        if (date !== undefined) day = Number(date);
        context(id, event.clientX, event.clientY, false);
    }

    type Drag = {
        page: CalendarPage;
        row: HTMLElement;
        pointer: number;
        origin: { x: number; y: number };
        latest: { x: number; y: number };
        events: AbortController;
        fieldKey: string;
        mode: "move" | "resize";
        offset: number;
        place: typeof layout;
        frame?: number;
        preview?: ReturnType<typeof dragPreview>;
    };
    let drag: Drag | undefined, suppressClick = false;
    let draggedId = $state<string>();
    let drop = $state.raw<CalendarPoint>();

    function canDrag(page: CalendarPage): boolean {
        return !!(!readonly && fields.date && !fields.date.readonly && (precision !== "day" || page.start === null || !fields.start?.readonly)
            && (page.end === null || !fields.end?.readonly));
    }
    function dragFields(): string {
        return JSON.stringify([fields.date?.id, fields.start?.id, fields.end?.id, precision, zone, weekStartsOn]);
    }
    function pointUnder(x: number, y: number): CalendarPoint | undefined {
        if (layout !== "month") return week?.pointAt(x, y);
        const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>(".month-grid [data-day]");
        return cell?.dataset.day !== undefined && root.contains(cell) ? { day: Number(cell.dataset.day), minute: 0 } : undefined;
    }
    function beginDrag(event: PointerEvent): void {
        suppressClick = false;
        if (event.button !== 0 || !event.isPrimary || drag || pending || draft) return;
        const hit = event.target as Element;
        const row = hit.closest<HTMLElement>("[data-calendar-page]");
        const page = row && pageIndex.get(row.dataset.calendarPage ?? "");
        if (!row || !page || !canDrag(page) || hit.closest(".ui-check, [data-cell-editor]")) return;
        const origin = { x: event.clientX, y: event.clientY }, events = new AbortController();
        const options = { signal: events.signal };
        const mode = hit.closest("[data-calendar-resize]") ? "resize" : "move";
        let offset = 0;
        if (precision !== "day") {
            const point = pointUnder(origin.x, origin.y);
            if (!point || mode === "resize" && (!fields.end || fields.end.readonly)) return;
            const value = mode === "move" ? page.date : page.end !== null && page.end >= page.date ? page.end : page.date + calendarDuration(precision);
            const time = calendarPoint(value, zone);
            offset = point.minute - time.minute + (point.day - time.day) / 60;
        }
        drag = { row, page, pointer: event.pointerId, origin, latest: origin, events, fieldKey: dragFields(), mode, offset, place: layout };
        window.addEventListener("pointermove", moveDrag, options);
        window.addEventListener("pointerup", endDrag, options);
        window.addEventListener("pointercancel", cancelDrag, options);
        window.addEventListener("blur", cancelDrag, options);
        window.addEventListener("keydown", cancelWithEscape, options);
    }
    function dragPoint(state: Drag): CalendarPoint | undefined {
        const point = pointUnder(state.latest.x, state.latest.y);
        if (!point || precision === "day") return point;
        return calendarSnap(point, precision, state.offset);
    }
    function drawDrag(state: Drag): void {
        state.frame = undefined;
        state.preview?.move(state.latest);
        const continuing = week?.scrollEdge(state.latest.x, state.latest.y);
        const next = dragPoint(state);
        if (drop?.day !== next?.day || drop?.minute !== next?.minute) drop = next;
        if (continuing) state.frame = requestAnimationFrame(() => drawDrag(state));
    }
    function moveDrag(event: PointerEvent): void {
        const state = drag;
        if (!state || event.pointerId !== state.pointer) return;
        state.latest = { x: event.clientX, y: event.clientY };
        if (!state.preview) {
            if (Math.hypot(event.clientX - state.origin.x, event.clientY - state.origin.y) < 5) return;
            if (!state.row.isConnected) {
                cancelDrag();
                return;
            }
            const box = state.row.getBoundingClientRect();
            root.setPointerCapture(state.pointer);
            root.addEventListener("lostpointercapture", cancelDrag, { signal: state.events.signal });
            state.preview = dragPreview([state.row], state.row, { x: state.origin.x - box.left, y: state.origin.y - box.top });
            draggedId = state.page.id;
            suppressClick = true;
        }
        state.frame ??= requestAnimationFrame(() => drawDrag(state));
    }
    function cancelDrag(): void {
        const state = drag;
        if (!state) return;
        drag = undefined;
        state.events.abort();
        if (state.frame !== undefined) cancelAnimationFrame(state.frame);
        if (root.hasPointerCapture(state.pointer)) root.releasePointerCapture(state.pointer);
        state.preview?.close();
        draggedId = undefined;
        drop = undefined;
    }
    function cancelWithEscape(event: KeyboardEvent): void {
        if (event.key !== keys.cancel || isComposingKey(event)) return;
        event.preventDefault();
        cancelDrag();
    }
    function endDrag(event: PointerEvent): void {
        const state = drag;
        if (!state || event.pointerId !== state.pointer) return;
        state.latest = { x: event.clientX, y: event.clientY };
        const next = state.preview ? dragPoint(state) : undefined;
        cancelDrag();
        if (!next || state.place !== layout || state.fieldKey !== dragFields()) return;
        editPage(state.page.id, attributes => state.fieldKey === dragFields() ? calendarEdit(fields, attributes, next, zone, state.mode) : undefined);
    }
    function cancelClick(event: MouseEvent): void {
        if (!suppressClick || !event.detail) return;
        suppressClick = false;
        event.preventDefault();
        event.stopPropagation();
    }
</script>