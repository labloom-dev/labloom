<Dialog
    title={t("restore.title")}
    bind:open={() => !!request, open => {
        if (!open) cancelRestore();
    }}
    locked={!!request?.busy}
    wide
>
    {#if request}
        <div class="restore-groups">
            {#if request.preview.direct.length}
                <section>
                    <div class="group-heading">{t("restore.direct")}</div>
                    {#each request.preview.direct as page (page.id)}
                        <div class="restore-row">
                            <span>{page.title || t("dialog.untitled")}</span>
                            {#if page.independent}<span class="hint">{t("restore.independent")}</span>{/if}
                        </div>
                    {/each}
                </section>
            {/if}
            {#if request.preview.automatic.length}
                <section>
                    <div class="group-heading">{t("restore.automatic")}</div>
                    {#each request.preview.automatic as page (page.id)}
                        <div class="restore-row">{page.title || t("dialog.untitled")}</div>
                    {/each}
                </section>
            {/if}
            {#if request.preview.optional.length}
                <section>
                    <div class="group-heading">{t("restore.optional")}</div>
                    {#each request.preview.optional as page (page.id)}
                        <div class="restore-row">
                            <Checkbox
                                label={page.title || t("dialog.untitled")}
                                checked={request.checked.includes(page.id)}
                                disabled={request.busy}
                                onchange={checked => void checkRestorePage(page.id, checked)}
                            />
                            {#if page.checked && page.independent}<span class="hint">{t("restore.independent")}</span>{/if}
                        </div>
                    {/each}
                </section>
            {/if}
            {#if request.lost.length}
                <div class="hint">{t("restore.missing", { pages: request.lost.map(page => page.title || t("dialog.untitled")).join(t("dialog.join")) })}</div>
            {/if}
            {#if !request.preview.direct.length && !request.preview.optional.length && !request.preview.automatic.length}
                <div class="hint">{t("restore.noPages")}</div>
            {/if}
            {#if request.error}<div class="restore-error">{message(request.error)}</div>{/if}
        </div>
        <div class="ui-dialog-actions">
            <Button disabled={request.busy} onclick={cancelRestore}>{t("dialog.cancel")}</Button>
            <Button
                variant="primary"
                disabled={request.busy || !request.preview.direct.length && !request.checked.length}
                onclick={() => void submitRestore()}
            >{t("pageAction.restore")}</Button>
        </div>
    {/if}
</Dialog>


<style>
    .restore-groups {
        max-height: min(60vh, calc(20 * var(--ui-row-height)));
        overflow: auto;
    }
    section + section {
        margin-block-start: var(--ui-space-3);
    }
    .group-heading {
        margin-block-end: var(--ui-space-1);
        color: var(--ui-text-secondary);
    }
    .restore-row {
        display: flex;
        align-items: baseline;
        flex-wrap: wrap;
        gap: var(--ui-space-4);
        min-height: var(--ui-row-height);
        overflow-wrap: anywhere;
        user-select: none;
    }
    .hint {
        color: var(--ui-text-secondary);
    }
    .restore-error {
        color: var(--ui-text-danger);
    }
</style>


<script lang="ts">
    import { message, t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import Checkbox from "../base/Checkbox.svelte";
    import Dialog from "../base/Dialog.svelte";
    import { cancelRestore, checkRestorePage, currentRestore, submitRestore } from "./restorePages.svelte";

    const request = $derived(currentRestore());
</script>