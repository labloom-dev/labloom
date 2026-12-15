<div class="source-preview" data-editor-ui>
    {#if content.html}
        <div class="formula-output">
            <!-- eslint-disable-next-line svelte/no-at-html-tags -- KaTeX renders with trust disabled. -->
            {@html content.html}
        </div>
    {:else if content.image}
        <img
            src={content.image.src}
            width={content.image.width}
            height={content.image.height}
            alt={content.image.title || t("editor.mermaidDiagram")}
            draggable="false"
        />
    {:else if formula && content.empty}
        <div class="formula-empty">{t("editor.emptyFormula")}</div>
    {/if}
    {#if content.error !== undefined || content.externalImage}
        <div class="preview-error"><strong>{t(formula ? "editor.invalidFormula" : "editor.invalidDiagram")}</strong> {content.externalImage ? t("editor.externalDiagramImage") : content.error}</div>
    {/if}
</div>


<style>
    .source-preview {
        min-width: 0;
        min-height: 1lh;
        user-select: none;
    }
    img {
        display: block;
        margin-inline: auto;
        max-width: 100%;
        height: auto;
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
    import { type DiagramImage } from "./diagramRender";
    export type PreviewContent = { html?: string; error?: string; externalImage?: boolean; empty?: boolean; image?: DiagramImage };
</script>


<script lang="ts">
    import { t } from "../../i18n.svelte";

    let { getContent, formula }: { getContent: () => PreviewContent; formula: boolean } = $props();
    const content = $derived(getContent());
</script>