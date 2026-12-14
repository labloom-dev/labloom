<TopLayer>
    <div class="notice">
        {#if "progress" in transfer}
            <div>{t(`backup.stage.${transfer.progress.stage}`)}</div>
            {#if transfer.progress.stage === "copy"}
                <div>{t("backup.bytes", { copied: formatSize(transfer.progress.bytes, language), total: formatSize(transfer.progress.total, language) })}</div>
            {/if}
            <Button disabled={transfer.progress.stage === "cleanup"} onclick={cancel}>{t("dialog.cancel")}</Button>
        {:else}
            <div class="heading">
                <div>{t(transfer.kind === "backup" ? "backup.title" : "backup.restoreTitle")}</div>
                <IconButton icon="close" label={t("dialog.close")} onclick={onclose} />
            </div>
            {#if "path" in transfer}
                <div>{t(transfer.kind === "backup" ? "backup.saved" : "backup.prepared")}</div>
                <div class="detail">{transfer.path}</div>
                <Button onclick={reveal}>{t(`settings.folder.${platform}`)}</Button>
            {:else}
                <div>{message(transfer.error)}</div>
                {#if transfer.error.diagnostic}<div class="detail">{transfer.error.diagnostic}</div>{/if}
                {#if transfer.error.kind === "backup-attachments-missing"}
                    <ul>
                        {#each transfer.error.files as file (file.name)}
                            <li>
                                <div class="detail">{file.name}</div>
                                {#each file.pages as page (page.id)}
                                    <Button variant="text" onclick={() => openPage(page.id)}>{page.title || t("dialog.untitled")}</Button>
                                {/each}
                            </li>
                        {/each}
                    </ul>
                {/if}
            {/if}
            {#if error}
                <div class="detail">{message(error)}</div>
            {/if}
        {/if}
    </div>
</TopLayer>


<style>
    .notice {
        position: fixed;
        inset: auto var(--ui-space-5) var(--ui-space-5) auto;
        display: grid;
        gap: var(--ui-space-2);
        justify-items: start;
        width: min(var(--ui-search-width), calc(100vw - 2 * var(--ui-space-5)));
        padding: var(--ui-space-3) var(--ui-space-4);
        border: var(--ui-stroke) solid var(--ui-border);
        border-radius: var(--ui-radius-panel);
        background: var(--ui-surface-popup);
        color: var(--ui-text);
        box-shadow: var(--ui-shadow-popup);
        font-size: var(--ui-font-body);
        overflow-wrap: anywhere;
    }
    .heading {
        display: flex;
        align-items: center;
        justify-content: space-between;
        width: 100%;
    }
    .detail {
        user-select: text;
    }
    ul {
        max-height: 35vh;
        margin: 0;
        overflow: auto;
        padding-inline-start: var(--ui-space-5);
    }
</style>


<script lang="ts">
    import { type WorkspaceTransfer } from "../../../shared/workspace/backup";
    import { type FailureInfo } from "../../../shared/failure";
    import { formatSize } from "../../../shared/utils/formatSize";
    import { currentLanguage, failure, message, t } from "../../i18n.svelte";
    import { platform } from "../../keys";
    import { openPage } from "../layout/navigation";
    import Button from "../base/Button.svelte";
    import IconButton from "../base/IconButton.svelte";
    import TopLayer from "../base/TopLayer.svelte";

    let { transfer, onclose }: { transfer: WorkspaceTransfer; onclose: () => void } = $props();
    let error = $state<FailureInfo>();
    const language = $derived(currentLanguage());
    function cancel(): void {
        void window.api.startup.cancelTransfer().catch(problem => error = failure(problem));
    }
    function reveal(): void {
        void window.api.startup.showTransferFolder().catch(problem => error = failure(problem));
    }
</script>