<section class="operation-list">
    <header>
        <h2>{t("command.showOperations")}</h2>
        <Button
            variant="text"
            disabled={!rows.some(row => !activeOperation(row))}
            onclick={() => void act(clearFinishedOperations)}
        >
            {t("operation.clearFinished")}
        </Button>
    </header>
    <div class="operation-rows">
        {#each rows as row (row.id)}
            <div class="operation-row" data-operation-status={row.status}>
                <div class="operation-details">
                    {#if row.pageId}
                        <TextButton
                            text={row.name || kind(row)}
                            onclick={() => {
                                if (row.pageId) onopen(row.pageId);
                            }}
                        />
                    {:else if row.name}
                        <div class="operation-name">{row.name}</div>
                    {/if}
                    <div class="operation-meta">
                        {#if row.name}<span>{kind(row)}</span>{/if}
                        <span>{t(`operation.status.${row.status}`)}</span>
                        {#if row.stage}<span>{t(`backup.stage.${row.stage}`)}</span>{/if}
                    </div>
                    {#if row.progress}
                        {@const { done, total, unit } = row.progress}
                        {#if total !== undefined}
                            <progress value={done} max={Math.max(1, total)}>{amount(done, unit)}</progress>
                            <div class="operation-meta">{t("operation.progress", { done: amount(done, unit), total: amount(total, unit) })}</div>
                        {:else}
                            <div class="operation-meta">{amount(done, unit)}</div>
                        {/if}
                    {/if}
                    {#if row.error}
                        <div class="operation-error">{message(row.error)}</div>
                        {#if row.error.diagnostic}<div class="operation-error">{row.error.diagnostic}</div>{/if}
                    {/if}
                </div>
                {#if activeOperation(row)}
                    <IconButton
                        icon="close"
                        label={t("dialog.cancel")}
                        disabled={row.status === "writing"}
                        onclick={() => void act(() => cancelOperation(row.id))}
                    />
                {/if}
            </div>
        {:else}
            <div class="operation-empty">{t("operation.empty")}</div>
        {/each}
    </div>
    <footer>
        <h3>{t("operation.space")}</h3>
        {#if space}
            <div>{t("operation.database", { size: amount(space.database, "bytes") })}</div>
            <div>{t("operation.attachments", { count: amount(space.attachments, "items"), size: amount(space.bytes, "bytes") })}</div>
            {#if space.missing}<div>{t("operation.missing", { count: amount(space.missing, "items") })}</div>{/if}
            <div>{t("operation.linkedPapers", { count: amount(space.linkedPapers, "items") })}</div>
        {:else if !spaceError}
            <div>{t("operation.loading")}</div>
        {/if}
        {#if spaceError}<div class="operation-error">{message(spaceError)}</div>{/if}
    </footer>
    {#if actionError}<div class="operation-error action-error">{message(actionError)}</div>{/if}
</section>


<style>
    .operation-list {
        display: flex;
        flex-direction: column;
        min-height: 0;
    }
    header, footer {
        flex: none;
        padding: var(--ui-space-2) var(--ui-space-3);
    }
    header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--ui-space-2);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
    }
    h2, h3 {
        margin: 0;
        font-size: var(--ui-font-body);
    }
    footer {
        display: grid;
        gap: var(--ui-space-1);
        border-top: var(--ui-stroke) solid var(--ui-divider);
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
    }
    .operation-rows {
        max-height: min(48vh, calc(10 * var(--ui-row-height)));
        min-height: 0;
        overflow: auto;
    }
    .operation-row {
        display: flex;
        align-items: flex-start;
        gap: var(--ui-space-2);
        padding: var(--ui-space-2) var(--ui-space-3);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
    }
    .operation-details {
        flex: 1;
        min-width: 0;
        display: grid;
        justify-items: start;
    }
    .operation-name, .operation-error {
        overflow-wrap: anywhere;
        user-select: text;
    }
    .operation-meta {
        display: flex;
        flex-wrap: wrap;
        gap: var(--ui-space-2);
        font-size: var(--ui-font-small);
        color: var(--ui-text-secondary);
    }
    .operation-empty, .action-error {
        padding: var(--ui-space-3);
    }
    .operation-empty {
        color: var(--ui-text-secondary);
    }
    .operation-error {
        color: var(--ui-text-danger);
        font-size: var(--ui-font-small);
    }
    progress {
        width: 100%;
        accent-color: var(--ui-accent);
    }
</style>


<script lang="ts">
    import { onMount } from "svelte";
    import { type Operation } from "../../../shared/operations";
    import { formatSize } from "../../../shared/utils/formatSize";
    import { currentLanguage, failure, message, t, type ErrorValue } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import IconButton from "../base/IconButton.svelte";
    import TextButton from "../base/TextButton.svelte";
    import { activeOperation, cancelOperation, clearFinishedOperations, operations } from "./operations.svelte";

    type Space = Awaited<ReturnType<typeof window.api.operations.space>>;
    let { onopen }: { onopen: (id: string) => void } = $props();
    let space = $state.raw<Space>();
    let spaceError = $state<ErrorValue>("");
    let actionError = $state<ErrorValue>("");
    const language = $derived(currentLanguage());
    const numbers = $derived(new Intl.NumberFormat(language));
    const rows = $derived([...operations.local, ...operations.remote].sort((a, b) =>
        Number(activeOperation(b)) - Number(activeOperation(a)) || b.created - a.created));
    function kind(row: Operation): string {
        return t(`operation.kind.${row.kind}`);
    }
    function amount(value: number, unit: NonNullable<Operation["progress"]>["unit"]): string {
        return unit === "bytes" ? formatSize(value, language) : numbers.format(value);
    }
    async function act(work: () => Promise<void>): Promise<void> {
        actionError = "";
        try {
            await work();
        }
        catch (error) {
            actionError = failure(error);
        }
    }
    onMount(() => {
        let alive = true;
        void window.api.operations.space().then(value => {
            if (alive) space = value;
        }).catch(error => {
            if (alive) spaceError = failure(error);
        });
        return () => {
            alive = false;
        };
    });
</script>