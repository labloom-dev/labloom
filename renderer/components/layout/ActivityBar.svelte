<nav class="activity" aria-label={t("shell.mainNavigation")}>
    {#each order as id (id)}
        <IconButton
            icon={destinationIcons[id]}
            label={commandLabel(id)}
            shortcut={commandShortcut(id)}
            pressed={active === id}
            onclick={() => onopen(id)}
        />
    {/each}
    {@render operations?.()}
    {@render notifications?.()}
    <IconButton
        class={operations ? undefined : "bottom"}
        icon={destinationIcons.trash}
        label={commandLabel("trash")}
        shortcut={commandShortcut("trash")}
        pressed={active === "trash"}
        onclick={() => onopen("trash")}
    />
    <IconButton
        icon={destinationIcons.settings}
        label={commandLabel("settings")}
        shortcut={commandShortcut("settings")}
        pressed={active === "settings"}
        onclick={() => onopen("settings")}
    />
</nav>


<style>
    .activity {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--ui-space-3);
        padding-block: var(--ui-space-3);
        flex: 0 0 var(--ui-activity-width);
        width: var(--ui-activity-width);
        border-right: var(--ui-stroke) solid var(--ui-divider);
        background: var(--ui-surface-frame);
    }
    .activity > :global(button.ui-icon-button) {
        position: relative;
        flex: none;
        width: var(--ui-button-height);
        height: var(--ui-button-height);
        border: 0;
        background: var(--ui-surface-clear);
        color: var(--ui-text-secondary);
        outline-offset: calc(-1 * var(--ui-focus-width));
    }
    .activity > :global(button.ui-icon-button:hover:enabled) {
        background: var(--ui-hover);
    }
    .activity > :global(button.ui-icon-button[aria-pressed="true"]) {
        background: var(--ui-active-surface);
        color: var(--ui-active-text);
    }
    .activity > :global([aria-pressed="true"]::before) {
        content: "";
        position: absolute;
        inset: 0 auto 0 calc((var(--ui-button-height) - var(--ui-activity-width)) / 2);
        width: var(--ui-active-border);
        background: var(--ui-accent);
    }
    .activity :global(:is(.operations-toggle, .bottom)) {
        margin-top: auto;
    }
</style>


<script lang="ts">
    import { commandShortcut } from "../../keybindings.svelte";
    import { type Snippet } from "svelte";
    import { type Destination, destinationIcons } from "./destinations";
    import { commandLabel, t } from "../../i18n.svelte";
    import IconButton from "../base/IconButton.svelte";

    type Props = { active?: Destination; onopen: (id: Destination) => void; notifications?: Snippet; operations?: Snippet };
    let { active, onopen, notifications, operations }: Props = $props();
    const order = ["overview", "feed", "library", "papers", "calendar"] as const;
</script>