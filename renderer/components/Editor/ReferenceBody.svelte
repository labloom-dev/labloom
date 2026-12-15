<div class="reference-body" data-editor-ui bind:this={host}></div>
<span hidden bind:this={glyph}><Icon name="link-external" size="1em" /></span>


<style>
    .reference-body {
        max-height: var(--ui-editor-preview-width);
        overflow: auto;
        margin-block-start: var(--ui-space-2);
    }
    .reference-body :global(:is([data-kind="title"], .code-controls)) {
        display: none;
    }
</style>


<script lang="ts">
    import { Editor } from "@tiptap/core";
    import { blockText, hasBodyPreview, payload } from "../../../shared/content/blocks";
    import { type ContentBlock } from "../../../shared/types/content";
    import { blockJSON } from "./document";
    import { documentViews } from "./documentView.svelte";
    import Icon from "../utils/Icon.svelte";

    let { blocks }: { blocks: readonly ContentBlock[] } = $props();
    let host: HTMLElement;
    let glyph: HTMLElement;
    $effect(() => {
        const content = [{ type: "pageTitle" }, ...blocks.map(block => blockJSON(hasBodyPreview(block) ? block :
            { ...block, type: "paragraph", payload: payload("paragraph", blockText(block)) }))];
        const view = new Editor({ element: host, editable: false, content: { type: "doc", content },
            extensions: documentViews(glyph.firstElementChild!, () => () => {}),
            editorProps: { attributes: { class: "editor-document" } } });
        return () => view.destroy();
    });
</script>