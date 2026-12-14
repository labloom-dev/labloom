<Dialog bind:open={() => true, setOpen} title={t("recovery.title")} wide>
    <div class="ui-dialog-body">
        <div>{message(recovery.reason)}</div>
        {#if recovery.reason.diagnostic}<div class="detail">{recovery.reason.diagnostic}</div>{/if}
        <div class="report">
            {@render materials(recovery.report, t("recovery.automatic"))}
        </div>
        {#if copied}
            <div class="report">
                {@render materials(copied, t("recovery.copied"))}
            </div>
        {/if}
        <div>{t("recovery.attachments")}</div>
        <div class="detail">{recovery.attachments}</div>
        {#if error}
            <div class="problem">{message(error)}</div>
            {#if error.diagnostic}<div class="detail">{error.diagnostic}</div>{/if}
        {/if}
    </div>
    <div class="ui-dialog-actions">
        <Button onclick={onclose}>{t("dialog.close")}</Button>
        <Button disabled={busy} onclick={copy}>{t("recovery.copy")}</Button>
        <Button disabled={busy} onclick={recheck}>{t("recovery.recheck")}</Button>
        <Button disabled={busy} onclick={restart}>{t("recovery.restart")}</Button>
    </div>
</Dialog>

{#snippet materials(result: RecoveryReport, heading: string)}
    <div>{heading}</div>
    <div class="detail">{result.path}</div>
    <ul>
        {#each kinds as kind (kind)}
            {@const item = result.materials[kind]}
            <li>
                <div class="item">
                    <span>{t(`recovery.items.${kind}`)}</span>
                    <span>{t(`recovery.status.${item.status}`)}</span>
                </div>
                {#if item.verified !== undefined}
                    <div>{t(item.verified ? "recovery.verified" : "recovery.unverified")}</div>
                {/if}
                {#each item.paths ?? [] as path (path)}<div class="detail">{path}</div>{/each}
                {#if item.status === "failed"}
                    <div class="problem">{message(item.error)}</div>
                    {#if item.error.diagnostic}<div class="detail">{item.error.diagnostic}</div>{/if}
                {/if}
            </li>
        {/each}
    </ul>
{/snippet}


<style>
    .ui-dialog-body {
        max-height: 55vh;
        overflow: auto;
    }
    .detail {
        user-select: text;
        overflow-wrap: anywhere;
        color: var(--ui-text-secondary);
    }
    .report, .problem {
        margin-block: var(--ui-space-2);
    }
    .item {
        display: flex;
        gap: var(--ui-space-2);
    }
    .problem {
        color: var(--ui-text-danger);
    }
    ul {
        padding-inline-start: var(--ui-space-4);
    }
    .ui-dialog-actions {
        flex-wrap: wrap;
    }
</style>


<script lang="ts">
    import { type MaterialKind, type RecoveryReport, type WorkspaceRecovery } from "../../../shared/workspace/recovery";
    import { type FailureInfo } from "../../../shared/failure";
    import { failure, message, t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import Dialog from "../base/Dialog.svelte";

    let { recovery, onclose }: { recovery: WorkspaceRecovery; onclose: () => void } = $props();
    const kinds: MaterialKind[] = ["diagnosis", "draft", "database"];
    let copied = $state.raw<RecoveryReport>();
    let busy = $state(false);
    let error = $state<FailureInfo>();
    function setOpen(open: boolean): void {
        if (!open) onclose();
    }
    async function run(action: () => Promise<void>): Promise<void> {
        busy = true;
        error = undefined;
        try {
            await action();
        }
        catch (problem) {
            error = failure(problem);
        }
        finally {
            busy = false;
        }
    }
    function copy(): void {
        void run(async () => {
            copied = await window.api.startup.copyRecovery() ?? copied;
        });
    }
    function recheck(): void {
        void run(() => window.api.startup.recheckRecovery());
    }
    function restart(): void {
        void run(() => window.api.startup.restart());
    }
</script>