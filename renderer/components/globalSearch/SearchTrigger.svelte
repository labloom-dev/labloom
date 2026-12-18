<Button {...props} class="search-trigger" icon={commandIcons.search} aria-keyshortcuts={commandAria("search")}>{commandLabel("search")}</Button>


<style>
    :global(.ui-control.search-trigger) {
        width: 100%;
        border-radius: var(--ui-radius-panel);
        background: var(--ui-surface-input);
        color: var(--ui-text-secondary);
    }
    :global(.ui-control.search-trigger:hover) {
        border-color: var(--ui-text-secondary);
        color: var(--ui-text);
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