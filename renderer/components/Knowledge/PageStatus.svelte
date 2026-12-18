{#if recycled || error}
    <div class="page-status" role="status">
        {#if recycled}
            <span>{t("editor.trashed")}</span><Button variant="text" icon={actionIcons.restore} disabled={busy} onclick={onrestore}>{t("pageAction.restore")}</Button>
        {/if}
        {#if error}<span class="failure" title={error}>{error}</span>{/if}
    </div>
{/if}


<style>
    .page-status {
        display: flex;
        align-items: center;
        flex: none;
        gap: var(--ui-space-3);
        padding-inline: var(--ui-editor-gutter);
        min-height: var(--ui-toolbar-height);
        background: var(--ui-surface-window);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
    }
    .failure {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--ui-danger);
    }
</style>


<script lang="ts">
    import { actionIcons } from "../utils/commandIcons";
    import { t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";

    type Props = {
        recycled?: boolean;
        error?: string;
        busy?: boolean;
        onrestore: () => void;
    };

    let { recycled = false, error = "", busy = false, onrestore }: Props = $props();
</script>