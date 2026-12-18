<div {...props} popover="manual" class="layer" {@attach attach}>{@render children()}</div>


<style>
    .layer {
        position: fixed;
        inset: auto;
        margin: 0;
        padding: 0;
        border: 0;
        color: inherit;
        background: transparent;
        overflow: visible;
        max-width: none;
        max-height: none;
    }
</style>


<script lang="ts">
    import { hasContext, setContext, type Snippet } from "svelte";
    import { layerContext, showLayer } from "./topLayer";

    type Props = {
        props?: Record<string, unknown>;
        children: Snippet;
        onEscape?: (event: KeyboardEvent) => void;
        onReplace?: () => void;
    };
    let { props, children, onEscape, onReplace }: Props = $props();
    const nested = hasContext(layerContext);
    setContext(layerContext, true);
    function attach(element: HTMLElement): () => void {
        return showLayer(element, onEscape, nested ? undefined : onReplace);
    }
</script>