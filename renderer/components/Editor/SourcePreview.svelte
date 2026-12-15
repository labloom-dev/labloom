<div class="source-preview" data-editor-ui>
    {#if content.html}
        <div class="formula-output">
            <!-- eslint-disable-next-line svelte/no-at-html-tags -- KaTeX renders with trust disabled. -->
            {@html content.html}
        </div>
    {:else if content.empty}
        <div class="formula-empty">{t("editor.emptyFormula")}</div>
    {/if}
    {#if content.error !== undefined}
        <div class="preview-error"><strong>{t("editor.invalidFormula")}</strong> {content.error}</div>
    {/if}
</div>


<style>
    .source-preview {
        min-width: 0;
        min-height: 1lh;
        user-select: none;
    }
    .formula-output {
        overflow-x: auto;
        text-align: center;
    }
    .formula-output :global(.katex-display) {
        margin: 0;
        width: max-content;
        min-width: 100%;
    }
    .formula-empty {
        color: var(--ui-text-secondary);
        text-align: center;
    }
    .preview-error {
        color: var(--ui-text-danger);
        font-size: var(--ui-font-small);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        user-select: text;
    }
</style>


<script module lang="ts">
    export type PreviewContent = { html?: string; error?: string; empty?: boolean };
</script>


<script lang="ts">
    import { t } from "../../i18n.svelte";

    let { getContent }: { getContent: () => PreviewContent } = $props();
    const content = $derived(getContent());
</script>