<div class="settings" bind:this={root}>
    <div class="search">
        <Input
            search
            label={t("settings.search")}
            placeholder={t("settings.search")}
            clearLabel={t("settings.clear")}
            value={query}
            oninput={filter}
            inputProps={{ "data-view-find": true }}
        />
        {#if preferences.error}
            <div class="save-error">
                <div>{message(preferences.error)}</div>
                <Button disabled={preferences.saving} onclick={() => preferences.loaded ? savePreferences() : loadAppearance()}>{t("dialog.retry")}</Button>
            </div>
        {/if}
    </div>
    <div class="body">
        <nav>
            {#each groups as group (group.id)}
                <ListRow title={group.title} selected={current === group.id} onclick={() => jump(group.id)} />
            {/each}
        </nav>
        <div class="results" bind:this={viewport} onscroll={syncCategory}>
            {#each groups as group (group.id)}
                <section data-category={group.id}>
                    <h2>{group.title}</h2>
                    {#each group.fields as field (field.key)}
                        {@const value = field.value()}
                        {@const modified = value !== field.initial}
                        <div class="field" class:modified data-setting={field.key}>
                            <div class="name">
                                {field.name}
                                {#if modified}
                                    <IconButton
                                        icon="undo"
                                        label={t("settings.reset", { value: field.initialText })}
                                        onclick={() => {
                                            if (field.key === "limit") clearLimit();
                                            void change(field, field.initial);
                                        }}
                                    />
                                {/if}
                            </div>
                            {#if typeof value === "boolean"}
                                <Checkbox label={field.hint} checked={value} disabled={!preferences.loaded} onchange={field.change} />
                            {:else}
                                <div class="hint">{field.hint}</div>
                                <div class="control" class:limit={field.key === "limit"}>
                                    {#if field.key === "timeZone"}
                                        <Combobox
                                            label={field.name}
                                            options={zones}
                                            bind:value={() => String(value), () => {}}
                                            disabled={!preferences.loaded}
                                            onchange={zone => void change(field, zone)}
                                        />
                                    {:else if field.key === "dateReminderTime"}
                                        <Input
                                            label={field.name}
                                            type="time"
                                            value={timeText ?? String(value)}
                                            disabled={!preferences.loaded}
                                            oninput={text => timeText = text}
                                            inputProps={{ step: 60, onblur: () => timeText = null }}
                                            onchange={text => void change(field, text).finally(() => timeText = null)}
                                        />
                                    {:else if field.key === "intervalMinutes"}
                                        <RefreshInterval minutes={Number(value)} disabled={!preferences.loaded} onchange={field.change} />
                                    {:else if field.key === "limit"}
                                        <Input
                                            label={field.name}
                                            placeholder={t("settings.unlimited")}
                                            invalid={invalidLimit}
                                            disabled={!preferences.loaded}
                                            value={limitText ?? String(value ?? "")}
                                            oninput={text => {
                                                limitText = text;
                                                invalidLimit = false;
                                            }}
                                            inputProps={{ inputmode: "numeric", onblur: () => applyLimit(field), onkeydown: event => limitKeys(event, field) }}
                                        />
                                        {#if invalidLimit}<div class="error">{t("settings.invalidHistoryLimit")}</div>{/if}
                                    {:else}
                                        <Select
                                            label={field.name}
                                            options={field.options}
                                            value={String(value)}
                                            disabled={!preferences.loaded}
                                            onchange={text => field.change(typeof value === "number" ? Number(text) : text)}
                                        />
                                    {/if}
                                </div>
                            {/if}
                        </div>
                    {/each}
                    {#if group.id === "keybindings"}
                        <div class="field">
                            <div class="hint">{t("settings.keybindingsHint")}</div>
                            <Button onclick={() => openDestination("keybindings")}>{t("command.keybindings")}</Button>
                        </div>
                    {:else if group.id === "workspace"}
                        <div class="field">
                            {#if workspace}
                                <div class="name">{workspace.name}</div>
                                <div class="hint">{t("settings.workspaceHint")}</div>
                                <div class="path">{workspace.path}</div>
                                <Button onclick={showFolder}>{folderLabel}</Button>
                                {#if workspaceError}<div class="error">{message(workspaceError)}</div>{/if}
                            {:else}
                                <div class={workspaceError ? "error" : "hint"}>{workspaceError ? message(workspaceError) : t("settings.workspaceLoading")}</div>
                            {/if}
                        </div>
                    {/if}
                </section>
            {:else}
                <div class="empty">{t("settings.empty")}</div>
            {/each}
        </div>
    </div>
</div>


<style>
    .settings {
        display: flex;
        flex-direction: column;
        height: 100%;
        min-width: 0;
        container-type: inline-size;
        background: var(--ui-surface-window);
        color: var(--ui-text);
        font-size: var(--ui-font-body);
        user-select: none;
    }
    .search {
        padding: var(--ui-space-4);
    }
    .body {
        display: flex;
        min-height: 0;
        flex: 1;
    }
    nav {
        display: flex;
        flex-direction: column;
        flex: none;
        width: 15em;
        padding-inline: var(--ui-space-4);
        background: var(--ui-surface-window);
        overflow: auto;
        border-inline-end: var(--ui-stroke) solid var(--ui-divider);
    }
    nav :global(.ui-row) {
        flex: none;
    }
    @container (width < 620px) {
        nav {
            display: none;
        }
    }
    .results {
        flex: 1;
        min-width: 0;
        overflow: auto;
        overflow-anchor: none;
        padding-inline: var(--ui-space-4);
        padding-block-end: var(--ui-space-6);
        overflow-wrap: anywhere;
    }
    section + section {
        margin-block-start: var(--ui-space-5);
    }
    h2 {
        margin: 0;
        padding: var(--ui-space-2) var(--ui-space-4);
        font-size: var(--ui-font-title);
        font-weight: 600;
    }
    .field, .empty {
        padding: var(--ui-space-3) var(--ui-space-4);
        position: relative;
    }
    .field:hover, .field:focus-within {
        background: var(--ui-hover);
    }
    .modified::before {
        content: "";
        position: absolute;
        inset: var(--ui-space-3) auto var(--ui-space-3) 0;
        width: var(--ui-space-1);
        background: var(--ui-accent);
    }
    .name {
        display: flex;
        align-items: center;
        gap: var(--ui-space-2);
        min-height: var(--ui-button-height);
        font-weight: 600;
    }
    .field:not(:hover, :focus-within) .name :global(.ui-icon-button) {
        opacity: 0;
    }
    .hint, .path, .field :global(.ui-check), .empty {
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-body);
    }
    .field :global(.ui-check) {
        text-align: start;
        height: auto;
        min-height: var(--ui-button-height);
    }
    .path, .settings :global(input) {
        user-select: text;
    }
    .control, .field > :global(.ui-control), .error, .save-error {
        margin-top: var(--ui-space-2);
    }
    .field > :global(.ui-control) {
        white-space: normal;
        height: auto;
        min-height: var(--ui-button-height);
        max-width: 100%;
    }
    .control {
        width: min(18em, 100%);
    }
    .control :global(.ui-select), .settings :global(.ui-field) {
        width: 100%;
    }
    .limit {
        width: min(10em, 100%);
    }
    .error, .save-error {
        color: var(--ui-text-danger);
    }
    .save-error {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--ui-space-3);
    }
</style>


<script lang="ts">
    import { onMount } from "svelte";
    import { isComposingKey, settingsShortcuts } from "../../../shared/content/commands";
    import { resolveTimeZone } from "../../../shared/content/time";
    import { definitions } from "../../../shared/settings/definitions";
    import { type Workspace } from "../../../shared/types/startup";
    import { platform } from "../../keys";
    import { openDestination } from "../layout/navigation";
    import { values, loadAppearance, preferences, savePreferences } from "../layout/preferences.svelte";
    import { message, t, failure, type ErrorValue } from "../../i18n.svelte";
    import { ask } from "../Knowledge/confirmation.svelte";
    import { perform } from "../Knowledge/feedback.svelte";
    import { categories, categoryName, rows } from "./settingsRows";
    import Button from "../base/Button.svelte";
    import Checkbox from "../base/Checkbox.svelte";
    import Combobox from "../base/Combobox.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Input from "../base/Input.svelte";
    import RefreshInterval from "../Feed/RefreshInterval.svelte";
    import ListRow from "../base/ListRow.svelte";
    import Select from "../base/Select.svelte";

    const folderLabel = $derived(t(`settings.folder.${platform}`));
    async function showFolder(): Promise<void> {
        workspaceError = "";
        try {
            await window.api.workspace.showFolder();
        }
        catch (error) {
            workspaceError = failure(error);
        }
    }

    const supportedZones = Intl.supportedValuesOf("timeZone");
    let systemZone = $state(resolveTimeZone("system"));
    const zones = $derived([
        { value: "system", label: t("settings.system"), detail: systemZone },
        ...[...new Set(["UTC", ...supportedZones, values.appearance.timeZone])].filter(name => name !== "system").sort()
            .map(name => ({ value: name, label: name }))
    ]);
    let limitText = $state<string | null>(null);
    let invalidLimit = $state(false);
    let timeText = $state<string | null>(null);
    let workspace = $state<Workspace | null>(null);
    let workspaceError = $state<ErrorValue>("");
    let query = $state("");
    let root: HTMLDivElement;
    let viewport: HTMLDivElement;
    let current = $state<string>(categories[0]);
    let pinned: number | undefined;
    const entries = $derived(rows.map(row => ({ ...row, ...row.describe() })));
    const groups = $derived.by(() => {
        const words = query.trim().toLowerCase().split(/\s+/);
        const matches = (...parts: string[]): boolean => {
            const text = parts.join(" ").toLowerCase();
            return words.every(word => text.includes(word));
        };
        return categories.flatMap(id => {
            const title = categoryName(id);
            const fields = entries.filter(item => {
                if (item.category !== id) return false;
                const options = item.key === "timeZone" ? zones : item.options;
                return matches(title, item.name, item.hint, ...options.map(option => option.label));
            });
            const showAction = id === "keybindings" && matches(title, t("settings.keybindingsHint"), t("command.keybindings"))
                || id === "workspace" && matches(title, folderLabel, t("settings.workspaceHint"), workspace?.name ?? "", workspace?.path ?? "");
            return fields.length || showAction ? [{ id, title, fields }] : [];
        });
    });

    function filter(text: string): void {
        query = text;
        pinned = undefined;
        viewport.scrollTop = 0;
        current = groups[0]?.id ?? "";
    }

    function jump(id: string): void {
        const section = viewport.querySelector<HTMLElement>(`[data-category="${id}"]`);
        if (!section) return;
        viewport.scrollTop += section.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
        pinned = viewport.scrollTop;
        current = id;
    }

    function syncCategory(): void {
        if (!viewport || pinned === viewport.scrollTop || !viewport.clientHeight) return;
        pinned = undefined;
        const top = viewport.getBoundingClientRect().top + 1;
        const active = [...viewport.querySelectorAll<HTMLElement>("section")].findLast(section => section.getBoundingClientRect().top <= top);
        current = active?.dataset.category ?? groups[0]?.id ?? "";
    }

    onMount(() => {
        const refreshZone = (): void => {
            systemZone = resolveTimeZone("system");
        };
        const escape = (event: KeyboardEvent): void => {
            if (event.key !== "Escape" || !query || event.defaultPrevented || isComposingKey(event)) return;
            if (event.target instanceof Node && root.contains(event.target)) {
                event.preventDefault();
                filter("");
            }
        };
        window.addEventListener("focus", refreshZone);
        window.addEventListener("keydown", escape);
        void window.api.startup.getState().then(state => {
            if (state.status === "ready") workspace = state.workspace;
            else workspaceError = { kind: "workspace-not-ready" };
        }).catch(error => {
            workspaceError = failure(error);
        });
        return () => {
            window.removeEventListener("focus", refreshZone);
            window.removeEventListener("keydown", escape);
        };
    });

    function clearLimit(): void {
        limitText = null;
        invalidLimit = false;
    }

    /** Asks first when saving the value would drop undo records or expire reminders. */
    async function change(field: typeof rows[number], value: string | number | boolean | null): Promise<void> {
        if (field.key !== "limit" && field.key !== "timeZone" && field.key !== "dateReminderTime") {
            field.change(value);
            return;
        }
        if (value === "" || value === field.value()) return;
        await perform(async () => {
            const patch = field.patch(value);
            let response = await window.api.settings.change(patch);
            while ("impact" in response) {
                const { records, reminders } = response.impact;
                const lines = [...records ? [t("settings.losesRecords", { count: records })] : [], ...reminders ? [t("settings.expiresReminders", { count: reminders })] : []];
                if (lines.length && !await ask(() => t("settings.confirmChange"), () => lines.join("\n"), [], true)) return;
                response = await window.api.settings.change(patch, response.token);
            }
            if (!response.result.success) throw response.result.error;
        });
    }

    function applyLimit(field: typeof rows[number]): void {
        if (limitText === null) return;
        const text = limitText.trim(), limit = text ? Number(text) : null;
        invalidLimit = !definitions.history.limit.valid(limit) || !!text && !/^\d+$/.test(text);
        if (invalidLimit) return;
        clearLimit();
        if (limit !== values.history.limit) void change(field, limit);
    }

    function limitKeys(event: KeyboardEvent, field: typeof rows[number]): void {
        if (isComposingKey(event) || event.key !== settingsShortcuts.apply) return;
        event.preventDefault();
        event.stopPropagation();
        applyLimit(field);
    }
</script>