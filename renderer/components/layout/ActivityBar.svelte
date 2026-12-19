<nav class="activity" aria-label={t("shell.mainNavigation")}>
    {#each order as id (id)}
        <IconButton
            icon={destinationIcons[id]}
            label={commandLabel(id)}
            shortcut={commandShortcut(id)}
            size="var(--ui-icon-activity)"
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
        size="var(--ui-icon-activity)"
        pressed={active === "trash"}
        onclick={() => onopen("trash")}
    />
    <IconButton
        icon={destinationIcons.settings}
        label={commandLabel("settings")}
        shortcut={commandShortcut("settings")}
        size="var(--ui-icon-activity)"
        pressed={active === "settings"}
        onclick={() => onopen("settings")}
    />
</nav>


<style>
    .activity {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--ui-space-2);
        padding-block: var(--ui-space-2);
        flex: 0 0 var(--ui-activity-width);
        width: var(--ui-activity-width);
        border-right: var(--ui-stroke) solid var(--ui-divider);
        background: var(--ui-surface-frame);
    }
    .activity > :global(button.ui-icon-button) {
        position: relative;
        flex: none;
        width: var(--ui-activity-item-height);
        height: var(--ui-activity-item-height);
        border: 0;
        border-radius: var(--ui-radius-control);
        background: var(--ui-surface-clear);
        color: var(--ui-text-secondary);
        outline-offset: calc(-1 * var(--ui-focus-width));
    }
    .activity > :global(button.ui-icon-button:hover:enabled) {
        background: var(--ui-hover);
    }
    .activity > :global(button.ui-icon-button:active:enabled) {
        background: var(--ui-pressed);
    }
    .activity > :global(button.ui-icon-button[aria-pressed="true"]:enabled) {
        background: var(--ui-active-surface);
        color: var(--ui-active-text);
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