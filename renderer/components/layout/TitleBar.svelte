<header class:mac={platform === "mac"} class={["titlebar", className]}>{@render children()}</header>


<style>
    .titlebar {
        -webkit-app-region: drag;
        align-items: center;
        height: var(--ui-titlebar-height);
        flex: none;
        --system-controls: max(var(--ui-space-3), calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw)));
        padding-inline-start: max(var(--ui-space-3), env(titlebar-area-x, 0px));
        background: var(--ui-titlebar-background);
        color: var(--ui-titlebar-foreground);
        box-shadow: inset 0 calc(-1 * var(--ui-stroke)) var(--ui-divider);
    }
    .titlebar.mac {
        --system-controls: var(--ui-space-3);
        padding-inline-start: calc(var(--ui-titlebar-mac-controls) / var(--ui-window-scale, 1));
    }
</style>


<script lang="ts">
    import { platform } from "../../keys";
    import { type Snippet } from "svelte";

    let { children, class: className }: { children: Snippet; class?: string } = $props();
</script>