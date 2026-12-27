<div class="manager" bind:clientWidth={width}>
    <div class="pane" style:width={paneWidth + "px"}>
        <div class="create">
            <Button icon="add" disabled={busy} onclick={create}>{t("attributes.create")}</Button>
            <Input
                search
                label={t("property.search")}
                placeholder={t("property.search")}
                clearLabel={t("shell.clearFilter")}
                bind:value={query}
            />
        </div>
        <div class="definitions" role="listbox" aria-label={t("command.attributes")} bind:this={list}>
            {#each groups as group (group.title)}
                <div role="group" aria-label={group.title}>
                    <h3>{group.title}</h3>
                    {#each group.rows as item (item.id)}
                        {@const name = propertyName(item)}
                        {@const active = draft?.id === item.id}
                        <ListRow
                            title={name}
                            selected={active}
                            onclick={() => select(item)}
                            buttonProps={{ role: "option", "aria-selected": active, disabled: busy,
                                tabindex: active || selected < 0 && item.id === items[0]?.id ? 0 : -1,
                                onkeydown: event => move(event, item.id) }}
                        >
                            <span class="ui-row-title">{name}</span>
                            <span class="ui-row-description">{t(`attributeType.${item.type}`)}</span>
                        </ListRow>
                    {/each}
                </div>
            {:else}
                <div class="empty">{t("attributes.noMatches")}</div>
            {/each}
        </div>
    </div>
    <Resizer
        direction="vertical"
        label={t("attributes.listWidth")}
        origin={paneWidth}
        min={minWidth}
        max={maxWidth}
        changeCB={value => onresize(Math.round(value))}
    />
    <div class="editor">
        {#if draft}
            <div class="fields">
                <div class="field">
                    <div class="label">{t("attributes.name")}</div>
                    <Input
                        label={t("attributes.name")}
                        value={builtin ? propertyName(draft) : draft.name}
                        disabled={builtin || busy}
                        oninput={name => {
                            if (draft) draft.name = name;
                        }}
                    />
                </div>
                <div class="field">
                    <div class="label">{t("attributes.type")}</div>
                    <Select
                        label={t("attributes.type")}
                        value={draft.type}
                        options={typeOptions}
                        disabled={builtin || busy}
                        onchange={value => changeType(value as AttributeType)}
                    />
                </div>
                {#if draft.type === "status" || draft.type === "select" || draft.type === "multiselect"}
                    <div class="field">
                        <div class="label">{t("attributes.options")}</div>
                        <div class="options" bind:this={optionsRoot}>
                            {#each draft.metadata.options ?? [] as option (option.id)}
                                <div class="option">
                                    <Input
                                        label={t("attributes.optionName")}
                                        value={editableOptions ? option.name : propertyOption(draft, option)}
                                        disabled={busy || !editableOptions}
                                        oninput={name => option.name = name}
                                    />
                                    {#if draft.type === "status"}
                                        <Checkbox
                                            label={t("attributes.complete")}
                                            checked={option.group === "complete"}
                                            disabled={busy || !editableOptions}
                                            onchange={checked => option.group = checked ? "complete" : "incomplete"}
                                        />
                                    {/if}
                                    <IconButton
                                        icon="close"
                                        label={t("attributes.removeOption")}
                                        disabled={busy || !editableOptions || retainedOption(option.id)}
                                        onclick={() => removeOption(option.id)}
                                    />
                                </div>
                            {/each}
                        </div>
                        <TextButton text={t("attributes.addOption")} icon="add" disabled={busy || !editableOptions} onclick={addOption} />
                    </div>
                {/if}
                {#if retyping && preserves}
                    <div class="preview">
                        {#if impact?.conversion}
                            <AttributeConversion {impact} conversion={impact.conversion} />
                        {:else if previewLoading}
                            {t("attributes.conversionLoading")}
                        {/if}
                    </div>
                {/if}
                {#if previewChanged && !conversionOpen}<div class="preview">{t("attributes.conversionChanged")}</div>{/if}
                <footer>
                    <Button variant="primary" disabled={busy || previewLoading} onclick={() => apply(false)}>
                        {t(retyping ? preserves ? "attributes.saveConversion" : "attributes.reviewConversion" : "attributes.save")}
                    </Button>
                    {#if !builtin}
                        <Button variant="danger" disabled={busy} onclick={() => apply(true)}>{t("attributes.delete")}</Button>
                    {/if}
                </footer>
                {#if error}<div class="error" role="alert">{message(error)}</div>{/if}
            </div>
        {/if}
    </div>
</div>

{#if conversionOpen && impact?.conversion}
    <Dialog title={t("attributes.reviewConversion")} bind:open={conversionOpen} locked={busy} wide>
        <div class="ui-dialog-body">
            {#if previewChanged}<div class="preview-change">{t("attributes.conversionChanged")}</div>{/if}
            <AttributeConversion {impact} conversion={impact.conversion} />
            {#if error}<div class="error">{message(error)}</div>{/if}
        </div>
        <div class="ui-dialog-actions conversion-actions">
            <Button disabled={busy} onclick={() => conversionOpen = false}>{t("attributes.cancelConversion")}</Button>
            <Button variant="danger" disabled={busy} onclick={() => convert(false)}>{t("attributes.directConversion")}</Button>
            <Button variant="primary" disabled={busy} onclick={() => convert(true)}>{t("attributes.backupConversion")}</Button>
        </div>
    </Dialog>
{/if}


<style>
    .manager {
        display: flex;
        height: 100%;
        min-width: 0;
        background: var(--ui-surface-window);
        font-size: var(--ui-font-body);
    }
    .pane {
        display: flex;
        flex: none;
        flex-direction: column;
        min-height: 0;
        min-width: 0;
        background: var(--ui-surface-window);
    }
    .create {
        display: flex;
        flex-direction: column;
        gap: var(--ui-space-2);
        padding: var(--ui-space-3);
    }
    .empty {
        padding: var(--ui-space-3);
        color: var(--ui-text-secondary);
    }
    .create > :global(button.ui-control) {
        align-self: flex-start;
        max-width: 100%;
    }
    .definitions {
        flex: 1;
        min-height: 0;
        overflow: auto;
    }
    h3 {
        padding-inline: var(--ui-space-3);
        margin: var(--ui-space-3) 0 var(--ui-space-2);
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
        font-weight: 600;
    }
    .definitions :global(.ui-row) {
        display: flex;
    }
    .definitions :global(.ui-row-main) {
        justify-content: space-between;
    }
    .definitions :global(.ui-row-description) {
        max-width: 50%;
    }
    .editor {
        flex: 1;
        min-width: 0;
        overflow: auto;
    }
    .fields {
        max-width: var(--ui-editor-content-width);
        padding: var(--ui-space-6);
    }
    .field + .field, footer {
        margin-top: var(--ui-space-5);
    }
    .label {
        margin-bottom: var(--ui-space-2);
        font-weight: 600;
    }
    .field :global(.ui-field) {
        width: min(24em, 100%);
    }
    .options {
        display: grid;
        gap: var(--ui-space-2);
    }
    .option {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--ui-space-2);
    }
    .option :global(.ui-field) {
        flex: 1 1 8em;
    }
    .option :global(.ui-check) {
        flex: none;
    }
    .options:not(:empty) + :global(.ui-control) {
        margin-top: var(--ui-space-2);
    }
    footer {
        display: flex;
        flex-wrap: wrap;
        gap: var(--ui-space-3);
    }
    .error {
        margin-top: var(--ui-space-2);
        color: var(--ui-text-danger);
        font-size: var(--ui-font-small);
    }
    .preview {
        margin-top: var(--ui-space-5);
        color: var(--ui-text-secondary);
    }
    .conversion-actions {
        flex-wrap: wrap;
    }
    .preview-change {
        margin-bottom: var(--ui-space-3);
    }
</style>


<script lang="ts">
    import { primaryModifier, otherModifier } from "../../keys";
    import { tick } from "svelte";
    import { attributeTypes, type AttributeDefinition, type AttributeImpact, type AttributeType } from "../../../shared/types/attributes";
    import { editableBuiltinMetadata, isBuiltin } from "../../../shared/attrs/builtins";
    import { retainsValues } from "../../../shared/attrs/convert";
    import { convertMetadata, validateDefinition } from "../../../shared/attrs/values";
    import { attributeShortcuts, isComposingKey } from "../../../shared/content/commands";
    import { LabloomError } from "../../../shared/failure";
    import { t, failure, message, type ErrorValue } from "../../i18n.svelte";
    import { copyData } from "../copyData";
    import Button from "../base/Button.svelte";
    import Checkbox from "../base/Checkbox.svelte";
    import Dialog from "../base/Dialog.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Input from "../base/Input.svelte";
    import ListRow from "../base/ListRow.svelte";
    import Select from "../base/Select.svelte";
    import TextButton from "../base/TextButton.svelte";
    import Resizer from "../utils/Resizer.svelte";
    import { propertyName, propertyOption } from "./attributeLabels";
    import { define } from "./confirmation.svelte";
    import { write } from "./pageSessions";
    import AttributeConversion from "./AttributeConversion.svelte";

    type Props = {
        definitions: AttributeDefinition[];
        readDefinitions: () => Promise<AttributeDefinition[]>;
        listWidth?: number;
        onresize: (width: number) => void;
    };

    let { definitions, readDefinitions, listWidth, onresize }: Props = $props();

    let draft = $state<AttributeDefinition | null>(null);
    let origin = $state.raw<AttributeDefinition | null>(null);
    let impact = $state.raw<AttributeImpact | null>(null);
    let previewLoading = $state(false);
    let previewChanged = $state(false);
    let conversionOpen = $state(false);
    let busy = $state(false);
    let error = $state<ErrorValue>("");
    let list: HTMLDivElement;
    let optionsRoot = $state<HTMLDivElement>();
    let width = $state(0);
    const minWidth = $derived(Math.min(144, Math.max(1, Math.floor(width * .4))));
    const maxWidth = $derived(Math.max(minWidth, Math.floor(width * .7)));
    const paneWidth = $derived(width ? Math.min(maxWidth, Math.max(minWidth, listWidth ?? 230)) : listWidth ?? 230);

    let query = $state("");
    const needle = $derived(query.trim().toLocaleLowerCase());
    const matches = $derived(definitions.filter(item => !item.hidden && item.id !== "deleted"
        && (!needle || propertyName(item).toLocaleLowerCase().includes(needle))));
    const groups = $derived([
        { title: t("attributes.builtins"), rows: matches.filter(item => isBuiltin(item.id)) },
        { title: t("attributes.custom"), rows: matches.filter(item => !isBuiltin(item.id)) }
    ].filter(group => group.rows.length));
    const items = $derived(groups.flatMap(group => group.rows));
    const selected = $derived(items.findIndex(item => item.id === draft?.id));
    const typeOptions = $derived(attributeTypes.filter(type => type !== "recurrence" && type !== "repeat-rule" || draft?.type === type)
        .map(value => ({ value, label: t(`attributeType.${value}`) })));
    const builtin = $derived(!!draft && isBuiltin(draft.id));
    const editableOptions = $derived(!!draft && (!isBuiltin(draft.id) || editableBuiltinMetadata(draft.id)));
    const retyping = $derived(!!origin && !!draft && origin.type !== draft.type);
    const preserves = $derived(!!origin && !!draft && retainsValues(origin.type, draft.type));

    // Adopt external changes while the selected definition has no local edits.
    $effect(() => {
        if (busy || !origin || !draft || JSON.stringify(draft) !== JSON.stringify(origin)) return;
        const latest = definitions.find(item => item.id === origin?.id) ?? null;
        if (JSON.stringify(latest) !== JSON.stringify(origin)) {
            origin = copyData(latest);
            draft = copyData(latest);
        }
    });

    $effect(() => {
        impact = null;
        previewChanged = false;
        previewLoading = false;
        if (!retyping || !draft || !origin) return;
        const value = copyData(draft), expected = origin;
        try {
            validateDefinition(value);
        }
        catch {
            return;
        }
        let current = true;
        previewLoading = true;
        const timer = setTimeout(async () => {
            try {
                const result = await window.api.attributes.define(value.id, value, undefined, "preview", expected);
                if (current) updatePreview(result);
            }
            catch (problem) {
                if (current) await editFailed(problem, value.id, expected);
            }
            finally {
                if (current) previewLoading = false;
            }
        }, 180);
        return () => {
            current = false;
            clearTimeout(timer);
        };
    });

    async function addOption(): Promise<void> {
        if (!draft) return;
        draft.metadata.options = [...(draft.metadata.options ?? []), {
            id: crypto.randomUUID(), name: "", ...(draft.type === "status" ? { group: "incomplete" as const } : {})
        }];
        await tick();
        optionsRoot?.querySelector<HTMLInputElement>(".option:last-child input")?.focus();
    }

    function select(value: AttributeDefinition): void {
        if (draft?.id === value.id && (!error || error.kind !== "attribute-conversion-stale")) return;
        origin = copyData(value);
        draft = copyData(value);
        error = "";
    }

    function move(event: KeyboardEvent, id: string): void {
        if (event.defaultPrevented || isComposingKey(event) || primaryModifier(event) || event.altKey || otherModifier(event) || event.shiftKey) return;
        const key = event.key;
        if (key !== attributeShortcuts.previous && key !== attributeShortcuts.next) return;
        event.preventDefault();
        event.stopPropagation();
        const current = items.findIndex(item => item.id === id);
        const next = Math.min(items.length - 1, Math.max(0, current + (key === attributeShortcuts.next ? 1 : -1)));
        const item = items[next];
        if (item) {
            select(item);
            list.querySelectorAll<HTMLButtonElement>(".ui-row-main")[next]?.focus();
        }
    }

    function create(): void {
        origin = null;
        draft = { id: `custom:${crypto.randomUUID()}`, type: "string", name: t("attributes.newName"), metadata: {} };
        error = "";
    }

    function changeType(type: AttributeType): void {
        if (!draft) return;
        const metadata = convertMetadata(draft.type, type, draft.metadata);
        if (origin?.type === "select" && type === "multiselect") {
            const options = metadata.options ?? [];
            metadata.options = [...options, ...(origin.metadata.options ?? []).filter(option => !options.some(next => next.id === option.id))];
        }
        draft = { ...draft, type, metadata };
        error = "";
    }

    function retainedOption(id: string): boolean {
        return retyping && preserves && origin?.type === "select" && !!origin.metadata.options?.some(option => option.id === id);
    }

    function removeOption(id: string): void {
        if (draft?.metadata.options) draft.metadata.options = draft.metadata.options.filter(item => item.id !== id);
    }

    async function apply(remove: boolean): Promise<void> {
        if (!draft || busy) return;
        if (!remove && retyping) {
            if (preserves && impact?.conversion) await convert(false);
            else await reviewConversion();
            return;
        }
        const id = draft.id, value = remove ? null : copyData(draft), expected = origin;
        busy = true;
        error = "";
        try {
            if (!await write(() => define(id, value, expected ?? undefined))) return;
            if (remove) {
                draft = null;
                origin = null;
                return;
            }
            await refresh(id);
        }
        catch (problem) {
            await editFailed(problem, id, expected);
        }
        finally {
            busy = false;
        }
    }

    function updatePreview(result: AttributeImpact | null): void {
        impact = result;
        if (!result?.conversion) {
            conversionOpen = false;
            error = { kind: "attribute-conversion-stale" };
            void readDefinitions().catch(problem => error = failure(problem));
        }
        else error = "";
    }

    async function reviewConversion(): Promise<void> {
        if (!draft || !origin) return;
        const value = copyData(draft), expected = origin;
        busy = true;
        error = "";
        try {
            validateDefinition(value);
            if (!impact?.conversion) updatePreview(await write(() => window.api.attributes.define(value.id, value, undefined, "preview", expected)));
            if (impact?.conversion?.mode === "reset") conversionOpen = true;
        }
        catch (problem) {
            await editFailed(problem, value.id, expected);
        }
        finally {
            busy = false;
        }
    }

    async function convert(backup: boolean): Promise<void> {
        if (!draft || !origin || !impact?.conversion || busy) return;
        const value = copyData(draft), token = impact.token, expected = origin;
        busy = true;
        error = "";
        try {
            const result = await write(() => window.api.attributes.define(value.id, value, token, backup ? "backup" : undefined, expected));
            if (result) {
                previewChanged = true;
                updatePreview(result);
                if (result.conversion?.mode === "preserve") conversionOpen = false;
                return;
            }
            conversionOpen = false;
            await refresh(value.id);
        }
        catch (problem) {
            await editFailed(problem, value.id, expected);
        }
        finally {
            busy = false;
        }
    }

    async function editFailed(problem: unknown, id: string, expected: AttributeDefinition | null): Promise<void> {
        if (draft?.id !== id || origin !== expected) return;
        const cause = failure(problem);
        if (cause.kind === "attribute-definition-stale" || cause.kind === "attribute-missing") {
            conversionOpen = false;
            try {
                const latest = (await readDefinitions()).find(item => item.id === id) ?? null;
                if (draft?.id !== id || origin !== expected) return;
                origin = copyData(latest);
                draft = copyData(latest);
                error = latest ? cause : { kind: "attribute-missing" };
            }
            catch (reloadError) {
                if (draft?.id === id && origin === expected) error = failure(reloadError);
            }
        }
        else error = cause;
    }

    async function refresh(id: string): Promise<void> {
        const saved = (await readDefinitions()).find(item => item.id === id);
        if (!saved) throw new LabloomError({ kind: "attribute-missing" });
        origin = copyData(saved);
        draft = copyData(saved);
        if (!propertyName(saved).toLocaleLowerCase().includes(needle)) query = "";
        await tick();
        if (selected >= 0) list?.querySelectorAll(".ui-row-main")[selected]?.scrollIntoView({ block: "nearest" });
    }
</script>