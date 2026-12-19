<section class="keybindings" aria-label={t("command.keybindings")}>
    <div class="keybindings-toolbar">
        <Input
            search
            bind:input={search}
            label={t("keybindings.search")}
            placeholder={t("keybindings.search")}
            clearLabel={t("keybindings.clear")}
            value={searchByKeys ? shortcutText(searchKeys) : query}
            oninput={value => {
                if (searchByKeys) searchKeys = "";
                else query = value;
            }}
            inputProps={{ readonly: searchByKeys, onkeydown: recordSearch, "data-view-find": true }}
        />
        <IconButton
            icon="keyboard"
            label={t("keybindings.recordSearch")}
            pressed={searchByKeys}
            onclick={() => {
                if (searchByKeys) searchKeys = "";
                searchByKeys = !searchByKeys;
                search?.focus({ preventScroll: true });
                search?.select();
            }}
        />
        <Menu
            items={[{ label: t("keybindings.resetAll"), icon: actionIcons.reset, disabled: saving || !Object.keys(userKeybindings()).length, onselect: resetAll }]}
        >
            {#snippet trigger({ props })}
                <IconButton {...props} icon="ellipsis" label={t("keybindings.menu")} />
            {/snippet}
        </Menu>
    </div>
    <div class="keybindings-scroll">
        <table class="keybindings-table" role="grid" aria-label={t("command.keybindings")}>
            <thead>
                <tr>
                    <th scope="col">{t("keybindings.command")}</th>
                    <th scope="col">{t("keybindings.keys")}</th>
                    <th scope="col">{t("keybindings.source")}</th>
                </tr>
            </thead>
            <tbody bind:this={body}>
                {#each visible as row, i (row.key)}
                    <tr
                        data-keybinding-row={row.id}
                        aria-selected={row.key === selection}
                        tabindex={row.key === selection || selectedIndex < 0 && i === 0 ? 0 : -1}
                        onclick={event => select(row, event.currentTarget)}
                        ondblclick={() => begin(row, row.shortcut)}
                        oncontextmenu={event => {
                            event.preventDefault();
                            openMenu(row, event.currentTarget, event.clientX, event.clientY);
                        }}
                        onkeydown={event => rowKey(event, row, i)}
                    >
                        <td>{row.title}</td>
                        <td>{#if row.text}<kbd class="ui-shortcut">{row.text}</kbd>{/if}</td>
                        <td>
                            {t(row.source === "user" ? "keybindings.user" : "keybindings.defaults")}
                            {#if row.conflict}<span class="conflict">{t("keybindings.conflict")}</span>{/if}
                        </td>
                    </tr>
                {/each}
            </tbody>
        </table>
        {#if visibleFixed.length}
            <h2>{t("keybindings.fixed")}</h2>
            {#each visibleFixed as group (group.area)}
                <section class="fixed-keys">
                    <h3>{group.areaLabel}</h3>
                    <dl>
                        {#each group.actions as action (action.label)}
                            <dt>{action.title}</dt>
                            <dd>
                                {#each action.keys as key (key)}<kbd class="ui-shortcut">{shortcutText(key)}</kbd>{/each}
                            </dd>
                        {/each}
                    </dl>
                </section>
            {/each}
        {/if}
    </div>
</section>

<Menu bind:open={menuOpen} items={rowMenu} anchor={menuAnchor} first onrestore={restoreRow} />

<Dialog
    title={t("keybindings.record")}
    bind:open={recordOpen}
    restoreFocus={() => confirmOpen ? null : restoreTarget()}
>
    <Input
        search
        label={t("keybindings.keys")}
        clearLabel={t("keybindings.clear")}
        value={shortcutText(sequence)}
        invalid={fixedAttempt || !!sequence && !firstStepValid}
        oninput={() => {
            sequence = "";
            fixedAttempt = false;
        }}
        inputProps={{ readonly: true, onkeydown: recordKey, "data-keybinding-record": true }}
    />
    {#if issues.length}
        <ul class="issues" aria-live="polite">
            {#each issues as issue (issue)}<li>{issue}</li>{/each}
        </ul>
    {/if}
    <div class="ui-dialog-actions">
        <Button onclick={() => recordOpen = false}>{t("dialog.cancel")}</Button>
        <Button variant="primary" disabled={!canSave} onclick={accept}>{t("keybindings.save")}</Button>
    </div>
</Dialog>

<ConfirmDialog
    bind:open={confirmOpen}
    title={confirmReset ? t("keybindings.resetAll") : t("keybindings.replace")}
    body={confirmReset ? t("keybindings.resetBody") : t("keybindings.replaceBody") + "\n" + affected.map(commandLabel).join("\n")}
    confirmLabel={confirmReset ? t("keybindings.resetAll") : t("keybindings.replace")}
    cancelLabel={t("dialog.cancel")}
    onconfirm={confirm}
    oncancel={restoreRow}
/>


<style>
    .keybindings {
        display: flex;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
        height: 100%;
        background: var(--ui-surface-window);
        user-select: none;
    }
    .keybindings-toolbar {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto auto;
        align-items: center;
        gap: var(--ui-space-2);
        margin: var(--ui-space-4);
    }
    .keybindings-scroll {
        flex: 1;
        min-height: 0;
        overflow: auto;
        padding: 0 var(--ui-space-4) var(--ui-space-4);
    }
    .keybindings-table {
        inline-size: 100%;
        table-layout: fixed;
        border-collapse: separate;
        border-spacing: 0;
        font-size: var(--ui-font-body);
    }
    th, td {
        padding: var(--ui-space-2) var(--ui-space-3);
        text-align: start;
        overflow-wrap: anywhere;
        border-block-end: var(--ui-stroke) solid var(--ui-divider);
    }
    thead {
        position: sticky;
        inset-block-start: 0;
        z-index: 1;
        background: var(--ui-surface-window);
    }
    th:nth-child(2) {
        inline-size: 31%;
    }
    th:nth-child(3) {
        inline-size: 24%;
    }
    tbody tr:hover {
        background: var(--ui-hover);
    }
    tbody tr[aria-selected="true"] {
        background: var(--ui-active-surface);
        color: var(--ui-active-text);
    }
    tbody tr:focus-visible {
        outline: var(--ui-focus-width) solid var(--ui-focus);
        outline-offset: calc(-1 * var(--ui-focus-width));
    }
    .conflict {
        color: var(--ui-warning);
        margin-inline-start: var(--ui-space-2);
    }
    h2 {
        font-size: var(--ui-font-title);
        margin: var(--ui-space-5) 0 var(--ui-space-3);
    }
    h3 {
        margin: 0 0 var(--ui-space-2);
        font-size: var(--ui-font-body);
    }
    .fixed-keys {
        padding: var(--ui-space-3);
        border-block-end: var(--ui-stroke) solid var(--ui-divider);
    }
    dl {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: var(--ui-space-1) var(--ui-space-3);
        margin: 0;
        font-size: var(--ui-font-small);
    }
    dd {
        display: flex;
        flex-wrap: wrap;
        gap: var(--ui-space-1) var(--ui-space-2);
        margin: 0;
    }
    .issues {
        display: grid;
        gap: var(--ui-space-1);
        margin: 0;
        padding-inline-start: var(--ui-space-4);
        color: var(--ui-warning);
        font-size: var(--ui-font-small);
    }
</style>


<script lang="ts">
    import { actionIcons } from "../utils/commandIcons";
    import { tick } from "svelte";
    import { commandIds, isComposingKey, isFixedCommand, tabShortcuts, type Command } from "../../../shared/content/commands";
    import { conflictsFor, fixedEditingSteps, replaceKeybinding, type KeybindingRow, type UserKeybindings } from "../../../shared/content/keybindings";
    import { isModifierKey, validFirstStep } from "../../../shared/content/keys";
    import { commandLabel, failure, t } from "../../i18n.svelte";
    import { effectiveKeybindings, updateKeybindings, userKeybindings } from "../../keybindings.svelte";
    import { platform, pressedStep, shortcutText } from "../../keys";
    import { cancelShortcut } from "../layout/commands";
    import { knowledgeState } from "../Knowledge/feedback.svelte";
    import { fixedKeyGroups } from "./fixedKeys";
    import Button from "../base/Button.svelte";
    import ConfirmDialog from "../base/ConfirmDialog.svelte";
    import Dialog from "../base/Dialog.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Input from "../base/Input.svelte";
    import Menu, { type MenuItem } from "../base/Menu.svelte";

    type Row = Omit<KeybindingRow, "shortcut"> & { id: Command; key: string; title: string; shortcut?: string; text: string };
    const fixed = fixedEditingSteps(platform);
    let query = $state("");
    let searchByKeys = $state(false);
    let searchKeys = $state("");
    let search = $state<HTMLInputElement>();
    let selection = $state("");
    let body = $state<HTMLTableSectionElement>();
    let menuOpen = $state(false);
    let selected = $state.raw<Row>();
    let point = { x: 0, y: 0 };
    const menuAnchor = { getBoundingClientRect: () => new DOMRect(point.x, point.y, 0, 0) };
    let recordOpen = $state(false);
    let sequence = $state("");
    let fixedAttempt = $state(false);
    let editing = $state.raw<{ id: Command; previous?: string }>();
    let confirmOpen = $state(false);
    let confirmReset = $state(false);
    let saving = $state(false);
    let chosen: string | undefined;
    const effective = $derived(effectiveKeybindings());
    const overrides = $derived(userKeybindings());
    const rows = $derived.by((): Row[] => commandIds.filter(id => !isFixedCommand(id)).flatMap<Row>(id => {
        const entries = effective[id];
        const title = commandLabel(id);
        return entries.length ? entries.map(row => ({ ...row, id, title, key: id + "\0" + row.shortcut, text: shortcutText(row.shortcut) }))
            : [{ id, title, key: id, source: overrides[id] ? "user" : "default", conflict: false, text: "" }];
    }).sort((a, b) => a.title.localeCompare(b.title)));
    const needle = $derived(query.trim().toLocaleLowerCase());
    const visible = $derived(rows.filter(row => searchByKeys
        ? !searchKeys || row.shortcut === searchKeys || row.shortcut?.startsWith(searchKeys + " ")
        : row.title.toLocaleLowerCase().includes(needle) || row.text.toLocaleLowerCase().includes(needle)));
    const selectedIndex = $derived(visible.findIndex(row => row.key === selection));
    const visibleFixed = $derived(fixedKeyGroups.map(group => {
        const areaLabel = t(`keybindings.${group.area}`);
        const actions = group.actions.map(action => ({ ...action, title: t(action.label) })).filter(action => searchByKeys
            ? !searchKeys || action.keys.includes(searchKeys)
            : (areaLabel + " " + action.title).toLocaleLowerCase().includes(needle)
                || action.keys.some(key => shortcutText(key).toLocaleLowerCase().includes(needle)));
        return { area: group.area, areaLabel, actions };
    }).filter(group => group.actions.length));
    const overlaps = $derived.by(() => {
        const draft = editing, shortcut = sequence;
        if (!draft || !shortcut) return [];
        return conflictsFor(effective, draft.id, shortcut, draft.previous);
    });
    const affected = $derived([...new Set(overlaps.map(row => row.id))]);
    const firstStepValid = $derived(validFirstStep(sequence, platform));
    const canSave = $derived(!!sequence && firstStepValid && !fixedAttempt && !saving);
    const issues = $derived.by(() => {
        if (!sequence && !fixedAttempt) return [];
        const list = !sequence || firstStepValid ? [] : [t("keybindings.firstStep")];
        if (fixedAttempt) list.push(t("keybindings.fixedEdit"));
        for (const row of overlaps) {
            const key = row.shortcut === sequence ? "keybindings.equal"
                : row.shortcut.startsWith(sequence + " ") ? "keybindings.prefix" : "keybindings.startsWith";
            list.push(t(key, { command: commandLabel(row.id) }));
        }
        for (const group of fixedKeyGroups) {
            if (group.area !== "textEditing" && group.actions.some(action => action.keys.includes(sequence))) {
                list.push(t("keybindings.fixedUse", { area: t(`keybindings.${group.area}`) }));
            }
        }
        return [...new Set(list)];
    });
    const rowMenu = $derived.by((): MenuItem[] => {
        const row = selected;
        if (!row) return [];
        return [
            { label: t("keybindings.edit"), icon: actionIcons.rename, disabled: saving, onselect: () => begin(row, row.shortcut) },
            { label: t("keybindings.add"), icon: actionIcons.add, disabled: saving, onselect: () => begin(row) },
            { label: t("keybindings.remove"), icon: actionIcons.remove, disabled: saving || !row.shortcut, onselect: () => remove(row) },
            { label: t("keybindings.reset"), icon: actionIcons.reset, disabled: saving || !Object.hasOwn(overrides, row.id), onselect: () => reset(row.id) }
        ];
    });

    function select(row: Row, element: HTMLElement): void {
        selection = row.key;
        element.focus({ preventScroll: true });
    }
    function restoreTarget(): HTMLElement | undefined {
        return (selectedIndex >= 0 ? body?.rows.item(selectedIndex) : undefined) ?? search;
    }
    function restoreRow(): void {
        if (!recordOpen && !confirmOpen) void tick().then(() => restoreTarget()?.focus({ preventScroll: true }));
    }
    function openMenu(row: Row, element: HTMLElement, x: number, y: number): void {
        select(row, element);
        selected = row;
        point = { x, y };
        menuOpen = true;
    }
    function rowKey(event: KeyboardEvent, row: Row, i: number): void {
        if (event.defaultPrevented || isComposingKey(event)) return;
        const key = pressedStep(event);
        if (key === "Enter") begin(row, row.shortcut);
        else if (key === "Delete" && row.shortcut) remove(row);
        else if (key === tabShortcuts.menu || key === tabShortcuts.context) {
            const element = event.currentTarget as HTMLElement;
            const rect = element.getBoundingClientRect();
            openMenu(row, element, rect.left, rect.bottom);
        }
        else if (key === "ArrowUp" || key === "ArrowDown") {
            const index = Math.max(0, Math.min(visible.length - 1, i + (key === "ArrowUp" ? -1 : 1)));
            const element = body?.rows.item(index);
            if (element) {
                select(visible[index], element);
                element.scrollIntoView({ block: "nearest" });
            }
        }
        else return;
        event.preventDefault();
        event.stopPropagation();
    }
    function recordSearch(event: KeyboardEvent): void {
        if (!searchByKeys || isComposingKey(event)) return;
        const step = pressedStep(event);
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat || !step) return;
        if (step === "Escape") {
            if (searchKeys) searchKeys = "";
            else searchByKeys = false;
        }
        else searchKeys = searchKeys ? searchKeys + " " + step : step;
    }
    function begin(row: Row, previous?: string): void {
        if (saving) return;
        cancelShortcut();
        editing = { id: row.id, previous };
        sequence = "";
        fixedAttempt = false;
        recordOpen = true;
    }
    function recordKey(event: KeyboardEvent): void {
        if (isComposingKey(event)) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat || isModifierKey(event.key)) return;
        const step = pressedStep(event);
        if (step === "Enter") accept();
        else if (step === "Escape") recordOpen = false;
        else if (step) {
            fixedAttempt = fixed.has(step);
            if (!fixedAttempt) sequence = sequence ? sequence + " " + step : step;
        }
    }
    function accept(): void {
        if (!canSave || !editing) return;
        recordOpen = false;
        if (sequence === editing.previous) return;
        if (affected.length) {
            confirmReset = false;
            chosen = sequence;
            confirmOpen = true;
        }
        else apply(sequence);
    }
    function apply(shortcut: string): void {
        if (!editing) return;
        void save(replaceKeybinding(overrides, effective, editing.id, shortcut, editing.previous));
    }
    function remove(row: Row): void {
        if (!saving && row.shortcut) void save(replaceKeybinding(overrides, effective, row.id, undefined, row.shortcut));
    }
    function reset(id: Command): void {
        const next = { ...overrides };
        delete next[id];
        void save(next);
    }
    function resetAll(): void {
        confirmReset = true;
        confirmOpen = true;
    }
    function confirm(): void {
        if (confirmReset) void save({});
        else if (chosen) apply(chosen);
        chosen = undefined;
    }
    async function save(next: UserKeybindings): Promise<void> {
        if (saving) return;
        saving = true;
        try {
            await updateKeybindings(next);
        }
        catch (error) {
            knowledgeState.error = failure(error);
        }
        finally {
            saving = false;
            restoreRow();
        }
    }
</script>