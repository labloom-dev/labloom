<nav class="activity" aria-label={t("shell.mainNavigation")}>
    {#each order as id (id)}
        <IconButton
            icon={destinationIcons[id]}
            size="var(--ui-icon-large)"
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
        size="var(--ui-icon-large)"
        label={commandLabel("trash")}
        shortcut={commandShortcut("trash")}
        pressed={active === "trash"}
        onclick={() => onopen("trash")}
    />
    <IconButton
        icon={destinationIcons.settings}
        size="var(--ui-icon-large)"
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
        flex: 0 0 var(--ui-activity-width);
        width: var(--ui-activity-width);
        border-right: var(--ui-stroke) solid var(--ui-divider);
        background: var(--ui-surface-panel);
    }
    .activity > :global(button.ui-icon-button) {
        position: relative;
        flex: none;
        width: 100%;
        height: var(--ui-activity-item-height);
        border: 0;
        border-radius: 0;
        background: var(--ui-surface-clear);
        color: var(--ui-text-secondary);
        outline-offset: calc(-1 * var(--ui-focus-width));
    }
    .activity > :global(button.ui-icon-button:is([aria-pressed="true"], :hover)) {
        background: var(--ui-surface-clear);
        color: var(--ui-text);
    }
    .activity > :global([aria-pressed="true"]::before) {
        content: "";
        position: absolute;
        inset: 0 auto 0 0;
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