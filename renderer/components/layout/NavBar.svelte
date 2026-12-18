<TitleBar class="workspace-titlebar">
    <div class="tools">
        <IconButton
            icon={commandIcons.sidebar}
            label={commandLabel("sidebar")}
            shortcut={commandShortcut("sidebar")}
            pressed={!collapsed}
            onclick={() => oncommand("sidebar")}
        />
        {#each ["back", "forward"] as const as id (id)}
            <IconButton
                icon={commandIcons[id]}
                label={commandLabel(id)}
                shortcut={commandShortcut(id)}
                disabled={disabled(id)}
                onclick={() => oncommand(id)}
            />
        {/each}
        {#if platform !== "mac"}<Menu {oncommand} {disabled} {onremember} />{/if}
    </div>
    <div class="search-launcher" class:waiting={!!sequence}>{@render children()}</div>
    <div class="shortcut-status" class:waiting={!!sequence} role="status" title={waiting}>{waiting}</div>
</TitleBar>


<style>
    :global(.workspace-titlebar) {
        display: grid;
        grid-template-columns: minmax(max-content, 1fr) minmax(0, var(--ui-search-width)) minmax(var(--system-controls), 1fr);
        column-gap: var(--ui-space-3);
    }
    @media (width < 720px) {
        :global(.workspace-titlebar) {
            column-gap: var(--ui-space-3);
        }
        .tools :global(.menu-trigger) {
            padding-inline: var(--ui-space-2);
        }
        .search-launcher :global(.search-trigger) {
            padding-inline: var(--ui-space-2);
            overflow: hidden;
        }
    }
    .tools {
        display: flex;
        gap: var(--ui-space-3);
        align-items: center;
        width: fit-content;
        -webkit-app-region: no-drag;
    }
    .search-launcher {
        min-width: 0;
        -webkit-app-region: no-drag;
    }
    .search-launcher.waiting {
        visibility: hidden;
    }
    .shortcut-status.waiting {
        grid-row: 1;
        grid-column: 2 / -1;
    }
    .shortcut-status {
        min-width: 0;
        margin-inline-end: var(--system-controls);
        overflow: hidden;
        text-align: end;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: var(--ui-font-small);
        user-select: none;
    }
</style>


<script lang="ts">
    import { commandIcons } from "../utils/commandIcons";
    import { type Snippet } from "svelte";
    import { platform, shortcutText } from "../../keys";
    import { commandShortcut } from "../../keybindings.svelte";
    import { shortcutStatus } from "./commands";
    import { type Command } from "../../../shared/content/commands";
    import { commandLabel, t } from "../../i18n.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Menu from "./Menu.svelte";
    import TitleBar from "./TitleBar.svelte";

    type Props = {
        collapsed: boolean;
        oncommand: (id: Command) => void;
        disabled: (id: Command) => boolean;
        onremember?: (origin: Element | null) => void;
        children: Snippet;
    };

    let { collapsed, oncommand, disabled, onremember, children }: Props = $props();
    const sequence = $derived(shortcutStatus.get("sequence"));
    const waiting = $derived(sequence ? t("keybindings.waiting", { keys: shortcutText(sequence) }) : "");
</script>