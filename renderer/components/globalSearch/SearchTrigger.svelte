<Button {...props} class="search-trigger" icon={commandIcons.search} aria-keyshortcuts={commandAria("search")}>
    <span class="search-label">{commandLabel("search")}</span>
</Button>


<style>
    :global(.ui-control.search-trigger) {
        width: 100%;
        border-radius: var(--ui-radius-panel);
        background: var(--ui-surface-input);
        color: var(--ui-text-secondary);
    }
    :global(.ui-control.search-trigger:is(:hover, :active):enabled) {
        background-color: var(--ui-surface-input);
        background-image: linear-gradient(var(--ui-hover), var(--ui-hover));
        border-color: var(--ui-text-secondary);
        color: var(--ui-text);
    }
    :global(.ui-control.search-trigger:active:enabled) {
        background-image: linear-gradient(var(--ui-pressed), var(--ui-pressed));
    }
    .search-label {
        overflow: hidden;
        text-overflow: ellipsis;
    }
</style>


<script lang="ts">
    import { commandIcons } from "../utils/commandIcons";
    import { commandAria } from "../../keybindings.svelte";
    import { type HTMLButtonAttributes } from "svelte/elements";
    import { commandLabel } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    let props: HTMLButtonAttributes = $props();
</script>