<button {...attributes} {type} class={["ui-control", className]} data-variant={variant}>
    {#if icon}<Icon name={icon} size="var(--ui-icon-normal)" />{/if}
    {@render children?.()}
</button>


<script lang="ts">
    import { type HTMLButtonAttributes } from "svelte/elements";
    import Icon, { type IconName } from "../utils/Icon.svelte";
    import "./controls.css";

    type Props = HTMLButtonAttributes & {
        variant?: "primary" | "secondary" | "text" | "danger";
        icon?: IconName;
    };

    let { variant = "secondary", icon, children, type = "button", class: className, ...attributes }: Props = $props();
</script>