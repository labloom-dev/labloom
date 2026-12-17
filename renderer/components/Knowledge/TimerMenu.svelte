<Popover
    label={label}
    bind:open={() => open, toggle}
    align="end"
    contentProps={{ class: "reminder-popover", trapFocus: true }}
>
    {#snippet trigger({ props })}
        <IconButton {...props} icon={plans.some(plan => plan.enabled) ? "bell-dot" : "bell"} {disabled} {label} />
    {/snippet}
    <strong>{label}</strong>
    {#if removing}
        {@const plan = removing}
        <div>
            {describe(plan.timing)}
            {#if plan.dueAt !== null}{format(plan.dueAt)}{/if}
        </div>
        <div class="detail">{t("notice.removalDetails")}</div>
        <div class="actions">
            <Button disabled={busy} onclick={() => removing = undefined}>{t("dialog.cancel")}</Button>
            <Button
                variant="danger"
                disabled={busy || disabled}
                onclick={() => void update(() => services.removeReminder(pageId, definition.id, plan.id))}
            >{t("notice.confirmRemoval")}</Button>
        </div>
    {:else if editing}
        <Select
            {label}
            value={mode}
            {options}
            disabled={busy}
            onchange={value => {
                mode = value;
                invalidDate = "";
            }}
        />
        {#if mode === "custom"}
            <div class="minutes">
                <span>{t("notice.minutes")}</span>
                <Input
                    label={t("notice.minutes")}
                    bind:value={minutes}
                    inputProps={{ inputmode: "numeric" }}
                    disabled={busy}
                    invalid={!timing}
                />
            </div>
            {#if !timing}<span class="error">{t("notice.invalidMinutes")}</span>{/if}
        {:else if mode === "absolute"}
            <DatePicker
                label={t("notice.absolute")}
                precision="minute"
                {zone}
                value={at}
                nested
                readonly={busy}
                onchange={value => at = value}
                onvalidation={problem => invalidDate = problem}
            />
            {#if invalidDate}<span class="error">{invalidDate}</span>{/if}
        {/if}
        {#if dueAt === null}
            <span class="error">{t("notice.missing")}</span>
        {:else if dueAt !== undefined}
            <span>{t("notice.preview", { time: format(dueAt) })}</span>
            {#if past}<span class="error">{t("failure.timer-due-in-past")}</span>{/if}
        {/if}
        <div class="actions">
            <Button
                disabled={busy}
                onclick={() => {
                    if (plans.length) editing = false;
                    else toggle(false);
                    error = "";
                }}
            >{t("dialog.cancel")}</Button>
            <Button
                variant="primary"
                disabled={busy || disabled || !timing || dueAt == null || past || !!invalidDate}
                onclick={() => {
                    if (timing && dueAt != null) void save(timing, selected?.id, dueAt);
                }}
            >{t(selected && !selected.enabled ? "notice.enable" : "notice.save")}</Button>
        </div>
    {:else}
        {#each plans as plan (plan.id)}
            <div class="plan">
                <div>
                    {describe(plan.timing)}
                    <div class="detail">
                        {t(`notice.status.${plan.status}`)}
                        {#if plan.dueAt !== null}{format(plan.dueAt)}{/if}
                    </div>
                </div>
                <Button disabled={disabled || busy} onclick={() => edit(plan)}>{t(plan.enabled ? "menu.edit" : "notice.enable")}</Button>
                {#if plan.enabled}
                    <Button
                        variant="text"
                        disabled={disabled || busy}
                        onclick={() => void update(() => services.setReminder(pageId, definition.id, plan.timing, false, plan.id))}
                    >{t("notice.disable")}</Button>
                {/if}
                <IconButton
                    icon="trash"
                    label={t("notice.remove")}
                    disabled={disabled || busy}
                    onclick={() => {
                        error = "";
                        removing = plan;
                    }}
                />
            </div>
        {/each}
        <Button disabled={disabled || busy} onclick={() => edit()}>{t("notice.add")}</Button>
    {/if}
    {#if error}<span class="error">{message(error)}</span>{/if}
</Popover>


<style>
    :global(.ui-popover.reminder-popover) {
        display: grid;
        gap: var(--ui-space-3);
        width: min(25em, calc(100vw - var(--ui-space-5)));
        max-height: var(--bits-popover-content-available-height);
        overflow: auto;
        overflow-wrap: anywhere;
    }
    .plan, .actions, .minutes {
        display: flex;
        align-items: center;
        gap: var(--ui-space-2);
    }
    .plan > div, .minutes :global(.ui-field) {
        min-width: 0;
        flex: 1;
    }
    .actions {
        justify-content: flex-end;
    }
    .detail {
        font-size: var(--ui-font-small);
        color: var(--ui-text-secondary);
    }
    .error {
        color: var(--ui-text-danger);
    }
</style>


<script lang="ts">
    import { untrack } from "svelte";
    import Button from "../base/Button.svelte";
    import DatePicker from "../base/DatePicker.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Input from "../base/Input.svelte";
    import Popover from "../base/Popover.svelte";
    import Select from "../base/Select.svelte";
    import { currentDateReminderTime, currentTimeZone } from "../layout/preferences.svelte";
    import { t, failure, message, type ErrorValue } from "../../i18n.svelte";
    import { propertyControls } from "./propertyControls";
    import { propertyName } from "./attributeLabels";
    import { type AttributeDefinition } from "../../../shared/types/attributes";
    import { type ReminderSetting, type ReminderTiming } from "../../../shared/types/knowledge";
    import { secondsToMinute, secondsToSecond } from "../../../shared/content/time";
    import { knowledgeState } from "./feedback.svelte";
    let { pageId, definition, disabled = false }: { pageId: string; definition: AttributeDefinition; disabled?: boolean } = $props();
    const services = propertyControls();
    const label = $derived(t("property.reminder", { name: propertyName(definition) }));
    const zone = $derived(currentTimeZone());
    const timed = $derived(definition.type === "minute" || definition.type === "hour");
    let plans = $state.raw<ReminderSetting[]>([]);
    let selected = $state.raw<ReminderSetting>();
    let removing = $state.raw<ReminderSetting>();
    let open = $state(false);
    let editing = $state(false);
    let busy = $state(false);
    let mode = $state("0");
    let minutes = $state("10");
    let at = $state<number | null>(null);
    let invalidDate = $state("");
    let dueAt = $state<number | null>();
    let error = $state<ErrorValue>("");
    const past = $derived(dueAt != null && dueAt * 1000 <= Date.now());
    const presets = $derived(timed ? [0, 5, 15, 30, 60, 1440] : [0, 1440, 10080]);
    const options = $derived([
        ...presets.map(value => ({ value: String(value), label: leadLabel(value) })),
        { value: "custom", label: t("notice.custom") },
        { value: "absolute", label: t("notice.absolute") }
    ]);
    const timing = $derived.by((): ReminderTiming | null => {
        if (mode === "absolute") return at === null || invalidDate ? null : { kind: "absolute", at };
        const text = mode === "custom" ? minutes : mode;
        const leadSeconds = Number(text) * 60;
        return /^\d+$/.test(text) && Number.isSafeInteger(leadSeconds) ? { kind: "relative", leadSeconds } : null;
    });
    function format(value: number): string {
        return value % 60 ? secondsToSecond(value, zone) : secondsToMinute(value, zone);
    }
    function leadLabel(count: number): string {
        if (!count) return timed ? t("property.onTime") : t("property.morning", { time: currentDateReminderTime() });
        if (count === 60) return t("property.hourBefore");
        if (count === 1440) return t("property.dayBefore");
        if (count === 10080) return t("property.weekBefore");
        return t("property.minutesBefore", { count });
    }
    function describe(value: ReminderTiming): string {
        return value.kind === "absolute" ? t("notice.absolute") : leadLabel(value.leadSeconds / 60);
    }
    function toggle(value: boolean): void {
        open = value;
        removing = undefined;
        editing = false;
        if (open && !plans.length) edit();
    }
    function edit(plan?: ReminderSetting): void {
        selected = plan;
        const value = plan?.timing;
        const count = value?.kind === "relative" ? value.leadSeconds / 60 : 0;
        mode = value?.kind === "absolute" ? "absolute" : presets.includes(count) ? String(count) : "custom";
        minutes = String(count || 10);
        at = value?.kind === "absolute" ? value.at : null;
        invalidDate = error = "";
        editing = true;
    }
    $effect(() => {
        void knowledgeState.change.seq;
        const attrId = definition.id;
        if (!pageId) return;
        let active = true;
        void services.reminders(pageId).then(settings => {
            if (active) plans = settings[attrId] ?? [];
        }, problem => {
            if (active) error = failure(problem);
        });
        return () => {
            active = false;
        };
    });
    $effect(() => {
        if (!open || !editing) return;
        void knowledgeState.change.seq;
        void zone;
        currentDateReminderTime();
        const value = timing, page = pageId, attr = definition.id;
        dueAt = undefined;
        error = "";
        if (!value) return;
        let active = true;
        void untrack(() => services.previewReminder(page, attr, value)).then(time => {
            if (active) dueAt = time;
        }, problem => {
            if (active) error = failure(problem);
        });
        return () => {
            active = false;
        };
    });
    function save(value: ReminderTiming, id: string | undefined, expected: number): Promise<void> {
        return update(() => services.setReminder(pageId, definition.id, value, true, id, expected));
    }
    async function update(action: () => Promise<void>): Promise<void> {
        if (busy || disabled) return;
        busy = true;
        try {
            await action();
            removing = undefined;
            plans = (await services.reminders(pageId))[definition.id] ?? [];
            editing = false;
            error = "";
        }
        catch (problem) {
            error = failure(problem);
            if (error && error.kind === "timer-plan-missing") removing = undefined;
        }
        finally {
            busy = false;
        }
    }
</script>