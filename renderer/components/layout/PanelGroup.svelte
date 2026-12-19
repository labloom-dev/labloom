<section aria-busy={busy}>
    <Button
        class={["group-name", { expanded }]}
        variant="text"
        icon={expanded ? "chevron-down" : "chevron-right"}
        data-panel-node="group"
        data-panel-key={groupKey}
        aria-expanded={expanded}
        tabindex={-1}
        onclick={ontoggle}
    >
        {title}
    </Button>
    {#if expanded}<div class="panel-rows">{@render children()}</div>{/if}
</section>


<style>
    section :global(.group-name.ui-control) {
        display: flex;
        justify-content: flex-start;
        width: 100%;
        height: var(--ui-row-height);
        padding-inline: var(--ui-space-2);
        border: 0;
        border-radius: 0;
        border-top: var(--ui-stroke) solid var(--ui-divider);
        background-color: color-mix(in srgb, var(--ui-text) 5%, transparent);
        font-size: var(--ui-font-small);
        font-weight: 700;
    }
    section :global(.group-name.expanded) {
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
    }
    section :global(.group-name:hover:enabled) {
        background-image: linear-gradient(var(--ui-hover), var(--ui-hover));
    }
    section :global(.group-name:active:enabled) {
        background-image: linear-gradient(var(--ui-pressed), var(--ui-pressed));
    }
    section :global(.group-name:focus-visible) {
        outline-offset: calc(-1 * var(--ui-focus-width));
    }
    .panel-rows :global(.ui-row) {
        border-radius: 0;
    }
    .panel-rows :global(.ui-row-main) {
        padding-inline-start: var(--ui-space-6);
    }
</style>


<script lang="ts">
    import { type Snippet } from "svelte";
    import Button from "../base/Button.svelte";

    type Props = {
        groupKey: string;
        title: string;
        expanded: boolean;
        busy?: boolean;
        ontoggle: () => void;
        children: Snippet;
    };

    let { groupKey, title, expanded, busy = false, ontoggle, children }: Props = $props();
</script>