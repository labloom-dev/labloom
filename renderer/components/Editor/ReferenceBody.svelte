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
    import { type ContentBlock, type ResolvedTarget } from "../../../shared/types/content";
    import { blockJSON, subtree } from "./document";
    import { documentViews, type MountCard } from "./documentView.svelte";
    import { mediaViews } from "./mediaView.svelte";
    import Icon from "../utils/Icon.svelte";

    // A preview flattens ordinary blocks to text. Expanded content keeps its structure, media and nested cards.
    type Props = { blocks?: readonly ContentBlock[]; content?: ResolvedTarget["content"]; nested?: MountCard };
    let { blocks = [], content, nested = () => () => {} }: Props = $props();
    let host: HTMLElement;
    let glyph: HTMLElement;
    $effect(() => {
        const full = content;
        const body = full ? full.children.map(id => subtree(id, full.blocks)) : blocks.map(block => blockJSON(hasBodyPreview(block) ? block :
            { ...block, type: "paragraph", payload: payload("paragraph", blockText(block)) }));
        const media = full && mediaViews({ file: id => full.mediaFiles?.[id], writable: () => false, checkpoint: () => {}, open: () => {} });
        const view = new Editor({ element: host, editable: false, content: { type: "doc", content: [{ type: "pageTitle" }, ...body] },
            extensions: documentViews(glyph.firstElementChild!, nested, media),
            editorProps: { attributes: { class: "editor-document" } } });
        return () => view.destroy();
    });
</script>