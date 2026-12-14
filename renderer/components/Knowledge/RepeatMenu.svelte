<Popover
    label={t("repeat.title", { name: propertyName(definition) })}
    bind:open
    align="end"
    contentProps={{ class: "repeat-popover", trapFocus: true, onOpenAutoFocus: event => event.preventDefault() }}
>
    {#snippet trigger({ props })}
        <IconButton
            {...props}
            icon={active ? "repeat-active" : "repeat"}
            pressed={active || undefined}
            {disabled}
            label={t("repeat.title", { name: propertyName(definition) })}
        />
    {/snippet}
    {#if view}
        <div class="frequency">
            <span>{t("repeat.every")}</span>
            <Input
                label={t("repeat.interval")}
                bind:value={every}
                bind:input={intervalInput}
                inputProps={{ inputmode: "numeric" }}
                invalid={!!everyError}
                oninput={resetNext}
            />
            <Select
                label={t("repeat.unit")}
                value={unit}
                options={repeatUnits.map(value => ({ value, label: t(`repeat.units.${value}`) }))}
                onchange={value => {
                    unit = value as RepeatSettings["unit"];
                    resetNext();
                }}
            />
        </div>
        {#if everyError}<div class="error">{everyError}</div>{/if}
        {#if unit === "week"}
            <div class="weekdays">
                {#each repeatWeekdays(view.weekStartsOn) as day (day)}
                    <Button
                        variant={days.includes(day) ? "primary" : "secondary"}
                        onclick={() => {
                            days = days.includes(day) ? days.filter(item => item !== day) : [...days, day];
                            resetNext();
                        }}
                    >{repeatWeekday(day, language, "short")}</Button>
                {/each}
            </div>
            {#if !days.length}<div class="error">{t("repeat.weekdaysRequired")}</div>{/if}
        {/if}
        {#if view.rule}
            <div class="field">
                <span>{t("repeat.next")}</span>
                {#key pattern}
                    <DatePicker
                        label={t("repeat.next")}
                        {precision}
                        zone={view.zone}
                        value={nextDate ?? suggested?.value ?? null}
                        nested
                        onchange={value => nextDate = value}
                        onvalidation={problem => nextInputError = problem}
                    />
                {/key}
            </div>
            {#if nextError}<div class="error">{nextError}</div>{/if}
        {/if}
        <div class="field">
            <span>{t("repeat.end")}</span>
            <Select
                label={t("repeat.end")}
                value={endMode}
                options={endChoices}
                onchange={changeEndMode}
            />
        </div>
        {#if endMode === "date"}
            <DatePicker
                label={t("repeat.endDate")}
                precision="day"
                zone={view.zone}
                value={endDate}
                nested
                onchange={value => endDate = value}
                onvalidation={problem => endInputError = problem}
            />
        {:else if endMode === "count"}
            <Input label={t("repeat.count")} bind:value={limit} inputProps={{ inputmode: "numeric" }} invalid={!!endError} />
        {/if}
        {#if endError}<div class="error">{endError}</div>{/if}
        <div class="actions">
            <Button
                variant="primary"
                disabled={busy || disabled || !!everyError || !weekValid || !!nextError || !end.value}
                onclick={() => void save(false)}
            >{t("repeat.save")}</Button>
            {#if view.rule && view.seriesId}
                <Button
                    variant="text"
                    disabled={busy}
                    onclick={() => {
                        if (view?.seriesId) openPage(view.seriesId);
                        open = false;
                    }}
                >{t("repeat.openSeries")}</Button>
                <Button variant="text" disabled={busy || disabled} onclick={() => void save(true)}>{t("repeat.stop")}</Button>
            {/if}
        </div>
    {/if}
    {#if error}<div class="error">{message(error)}</div>{/if}
</Popover>


<style>
    :global(.ui-popover.repeat-popover) {
        display: grid;
        gap: var(--ui-space-2);
        width: min(calc(var(--ui-properties-width) + var(--ui-space-6)), calc(100vw - var(--ui-space-5)));
        user-select: none;
    }
    .frequency, .field, .weekdays, .actions {
        display: grid;
        align-items: center;
        gap: var(--ui-space-2);
    }
    .frequency {
        grid-template-columns: auto minmax(0, 1fr) minmax(0, 2fr);
    }
    .field {
        grid-template-columns: max-content minmax(0, 1fr);
    }
    .weekdays {
        grid-template-columns: repeat(7, minmax(0, 1fr));
        gap: var(--ui-space-1);
    }
    .weekdays :global(button) {
        justify-content: center;
        padding-inline: 0;
    }
    .actions {
        display: flex;
        flex-wrap: wrap;
    }
    .error {
        margin: 0;
        color: var(--ui-text-danger);
    }
</style>


<script lang="ts">
    import { untrack } from "svelte";
    import { type RepeatEdit, type RepeatView } from "../../../shared/pages/ipc";
    import { type HistorySource } from "../../../shared/history/ipc";
    import { type UUIDString } from "../../../shared/types/UUIDString";
    import { type AttributeDefinition } from "../../../shared/types/attributes";
    import { isRepeatPrecision, nextRepeatAfter, positiveInteger, repeatDateFromValue, repeatDay, repeatUnits, sameCadence, weekdayOf, type RepeatEnd, type RepeatSettings } from "../../../shared/content/repeat";
    import { repeatWeekday, repeatWeekdays } from "../../../shared/content/repeatText";
    import { currentLanguage, failure, message, t, type ErrorValue } from "../../i18n.svelte";
    import { openPage } from "../layout/navigation";
    import DatePicker from "../base/DatePicker.svelte";
    import Button from "../base/Button.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Input from "../base/Input.svelte";
    import Popover from "../base/Popover.svelte";
    import Select from "../base/Select.svelte";
    import { propertyName } from "./attributeLabels";
    import { write } from "./pageSessions";

    type Props = {
        pageId: string;
        definition: AttributeDefinition;
        source: HistorySource;
        active: boolean;
        disabled: boolean;
    };

    let { pageId, definition, source, active, disabled }: Props = $props();
    let open = $state(false);
    let busy = $state(false);
    let error = $state<ErrorValue>("");
    let view = $state.raw<RepeatView | null>(null);
    let every = $state("1");
    let intervalInput = $state<HTMLInputElement>();
    let unit = $state<RepeatSettings["unit"]>("week");
    let days = $state<number[]>([]);
    let endMode = $state<RepeatEnd["kind"]>("never");
    let endDate = $state<number | null>(null);
    let endInputError = $state("");
    let limit = $state("1");
    let nextDate = $state<number | null>(null);
    let nextInputError = $state("");
    const language = $derived(currentLanguage());
    const precision = $derived(isRepeatPrecision(definition.type) ? definition.type : "day");
    const endChoices = $derived([{ value: "never", label: t("repeat.never") }, { value: "date", label: t("repeat.until") },
        { value: "count", label: t("repeat.afterCount") }]);
    const weekValid = $derived(unit !== "week" || !!days.length);
    const integer = (value: string): string => value.trim().replace(/^0+(?=[0-9])/, "");
    const interval = $derived(integer(every));
    const everyError = $derived(positiveInteger(interval) ? "" : t("repeat.positiveInteger"));
    const pattern = $derived<RepeatSettings>({ every: interval, unit, weekdays: days, end: { kind: "never" } });
    const suggested = $derived.by(() => {
        if (!view?.rule || !weekValid || everyError) return null;
        if (sameCadence(view.rule.settings, pattern)) return view.next;
        return nextRepeatAfter({ ...view.rule, settings: pattern }, Math.max(view.now, view.previousAt ?? view.now),
            view.pendingId ? undefined : view.rule.progress.day);
    });
    const adjusted = $derived(view?.rule && nextDate !== null && nextDate !== suggested?.value
        ? repeatDateFromValue(view.rule, nextDate) : null);
    const nextError = $derived(nextInputError || (view && adjusted && adjusted.at <= Math.max(view.now, view.previousAt ?? view.now)
        ? t("failure.repeat-next-invalid") : ""));
    const end = $derived.by((): { value?: RepeatEnd; error?: string } => {
        if (!view) return {};
        if (endMode === "never") return { value: { kind: "never" } };
        if (endMode === "count") {
            const count = integer(limit);
            if (!positiveInteger(count)) return { error: t("repeat.positiveInteger") };
            if (BigInt(count) < (view.rule?.progress.count ?? 1)) return { error: t("failure.repeat-end-count") };
            return { value: { kind: "count", count } };
        }
        if (endInputError) return { error: endInputError };
        if (endDate === null) return { error: t("failure.time-incomplete-day") };
        const next = adjusted?.day ?? suggested?.day ?? (view.value !== null ? repeatDay(precision, view.value, view.zone) : undefined);
        return next !== undefined && endDate < next ? { error: t("failure.repeat-end-before-next") } : { value: { kind: "date", day: endDate } };
    });
    const endError = $derived(end.error ?? "");

    $effect(() => {
        if (open) intervalInput?.focus({ preventScroll: true });
    });

    function resetNext(): void {
        nextDate = null;
        nextInputError = "";
    }

    function changeEndMode(value: string): void {
        endMode = value as RepeatEnd["kind"];
        endInputError = "";
    }

    $effect(() => {
        if (!open) return;
        const page = pageId as UUIDString, field = definition.id;
        view = null;
        error = "";
        let live = true;
        void untrack(() => write(() => window.api.pages.repeatState(page, field))).then(result => {
            if (!live) return;
            const options = result.rule?.settings;
            every = options?.every ?? "1";
            unit = options?.unit ?? "week";
            days = options?.weekdays.slice() ?? [weekdayOf(repeatDay(precision, result.value!, result.zone))];
            endMode = options?.end.kind ?? "never";
            endDate = options?.end.kind === "date" ? options.end.day : null;
            endInputError = "";
            limit = options?.end.kind === "count" ? options.end.count : String(result.rule?.progress.count ?? 1);
            resetNext();
            view = result;
        }, problem => {
            if (live) error = failure(problem);
        });
        return () => {
            live = false;
        };
    });

    async function save(stop: boolean): Promise<void> {
        if (!view || busy || disabled) return;
        const id = pageId as UUIDString, field = definition.id, version = view.version;
        const edited = end.value && { ...pattern, weekdays: [...days], end: end.value };
        if (stop && !version || !stop && (!edited || everyError || !weekValid || nextError)) return;
        busy = true;
        error = "";
        try {
            const input: RepeatEdit = { version, settings: edited ?? pattern, ...(adjusted ? { next: adjusted.value } : {}) };
            await write(() => stop && version ? window.api.pages.stopRepeat(id, field, version, source) : window.api.pages.saveRepeat(id, field, input, source));
            open = false;
        }
        catch (problem) {
            error = failure(problem);
        }
        finally {
            busy = false;
        }
    }
</script>