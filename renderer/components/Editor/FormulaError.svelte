<ReferencePreview {anchor} onclose={close} interactive>
    <div class="ui-popup formula-error-popup" onpointerenter={keep} onpointerleave={leave}>{error}</div>
</ReferencePreview>


<style>
    .formula-error-popup {
        padding: var(--ui-space-2) var(--ui-space-3);
        color: var(--ui-text);
        overflow-wrap: anywhere;
        user-select: text;
    }
</style>


<script lang="ts">
    import ReferencePreview from "./ReferencePreview.svelte";

    type Props = { anchor: HTMLElement; error: string; keep: () => void; leave: () => void; close: () => void };
    let { anchor, error, keep, leave, close }: Props = $props();
</script>