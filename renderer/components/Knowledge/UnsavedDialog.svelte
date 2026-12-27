<Dialog bind:open={() => true, setOpen} title={t("unsaved.title")} wide>
    <div class="ui-dialog-body detail">
        <div class="line">{message(reason)}</div>
        {#if reason.diagnostic}<div class="line">{reason.diagnostic}</div>{/if}
        {#if pages.length}
            <ul>
                {#each pages as name, index (index)}<li>{name}</li>{/each}
            </ul>
        {/if}
        {#if paths}
            <div class="line">{t("unsaved.copied")}</div>
            <div>{paths.text}</div>
            <div>{paths.json}</div>
        {/if}
        {#if copyError}
            <div class="line">{message(copyError)}</div>
            {#if copyError.diagnostic}<div class="line">{copyError.diagnostic}</div>{/if}
        {/if}
    </div>
    <div class="ui-dialog-actions">
        <Button onclick={() => onfinish(true)}>{t("unsaved.back")}</Button>
        <Button disabled={copying} onclick={copy}>{t("unsaved.copy")}</Button>
        {#if action !== "backup"}
            <Button variant="danger" disabled={copying} onclick={() => onfinish(false)}>{t(`unsaved.discard.${action}`)}</Button>
        {/if}
    </div>
</Dialog>


<style>
    .detail {
        overflow-wrap: anywhere;
        user-select: text;
    }
    .line {
        margin: 0 0 var(--ui-space-2);
    }
    ul {
        max-height: 24vh;
        overflow: auto;
        padding-inline-start: var(--ui-space-5);
    }
    .ui-dialog-actions {
        flex-wrap: wrap;
    }
</style>


<script lang="ts">
    import { type FailureInfo } from "../../../shared/failure";
    import { type SaveAction, type UnsavedContent } from "../../../shared/workspace/unsaved";
    import { failure, message, t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import Dialog from "../base/Dialog.svelte";

    type Props = {
        action: SaveAction | "tab";
        reason: FailureInfo;
        pages: string[];
        snapshot: () => UnsavedContent;
        onfinish: (blocked: boolean) => void;
    };
    let { action, reason, pages, snapshot, onfinish }: Props = $props();
    let copying = $state(false);
    let paths = $state<{ text: string; json: string } | null>(null);
    let copyError = $state<FailureInfo>();
    function setOpen(value: boolean): void {
        if (!value) onfinish(true);
    }

    async function copy(): Promise<void> {
        copying = true;
        copyError = undefined;
        try {
            paths = await window.api.app.saveCopy(snapshot()) ?? paths;
        }
        catch (error) {
            copyError = failure(error);
        }
        finally {
            copying = false;
        }
    }
</script>