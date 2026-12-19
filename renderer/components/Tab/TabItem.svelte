<Menu context items={menu}>
    {#snippet trigger({ props })}
        <div
            {...props}
            tabindex={-1}
            class="tab"
            class:active
            class:dirty
            class:drop-before={dropBefore}
            class:drop-after={dropAfter}
            draggable="true"
            role="presentation"
            {ondragstart}
            onmousedown={event => {
                if (event.button === 1) event.preventDefault();
            }}
            onauxclick={event => {
                if (event.button === 1) {
                    event.preventDefault();
                    onclose();
                }
            }}
        >
            <Tabs.Trigger value={id} class="ui-control tab-trigger" onclick={onactivate}>
                <Icon name={icon} size="var(--ui-icon-normal)" /><span class="tab-title">{title}</span>
                {#if syncing}
                    <span role="status" aria-label={t("shell.syncing")}><Icon name="sync" size="var(--ui-icon-small)" /></span>
                {/if}
                {#if dirty}
                    <span class="dirty-dot" role="img" aria-label={t("shell.unsaved")}><Icon name="circle-small-filled" size="var(--ui-icon-normal)" /></span>
                {/if}
            </Tabs.Trigger>
            <IconButton
                class="close-tab"
                icon={commandIcons.closeTab}
                size="var(--ui-icon-small)"
                label={t("shell.closeNamed", { title })}
                onclick={event => {
                    event.stopPropagation();
                    onclose();
                }}
            />
        </div>
    {/snippet}
</Menu>


<style>
    .tab {
        position: relative;
        display: flex;
        align-items: center;
        flex: none;
        min-width: var(--ui-tab-min-width);
        max-width: var(--ui-tab-max-width);
        border-right: var(--ui-stroke) solid var(--ui-divider);
        color: var(--ui-text-secondary);
    }
    .tab.active {
        background: var(--ui-surface-window);
        box-shadow: inset 0 var(--ui-active-border) var(--ui-accent);
    }
    .tab:is(.drop-before, .drop-after)::after {
        content: "";
        position: absolute;
        inset-block: 3px;
        width: 2px;
        background: var(--ui-accent);
        pointer-events: none;
        z-index: 1;
    }
    .tab.drop-before::after {
        inset-inline-start: 0;
    }
    .tab.drop-after::after {
        inset-inline-end: 0;
    }
    :global(.group-header.focused) .tab.active {
        box-shadow: inset 0 var(--ui-active-border) var(--ui-accent);
        color: var(--ui-text);
    }
    .tab :global(.tab-trigger) {
        justify-content: flex-start;
        height: 100%;
        width: 100%;
        padding: 0 calc(var(--ui-button-height) + var(--ui-space-3)) 0 var(--ui-space-4);
        border: 0;
        border-radius: 0;
        color: inherit;
        outline-offset: calc(-1 * var(--ui-focus-width));
    }
    .tab :global(.tab-trigger:is(:hover, :active)) {
        background-color: var(--ui-surface-clear);
    }
    .tab:focus-visible {
        outline: var(--ui-focus-width) solid var(--ui-focus);
        outline-offset: calc(-1 * var(--ui-focus-width));
    }
    .tab-title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .tab :global(.close-tab), .dirty-dot {
        position: absolute;
        right: var(--ui-space-2);
        width: var(--ui-icon-large);
        height: var(--ui-icon-large);
    }
    .dirty-dot {
        display: grid;
        place-items: center;
        pointer-events: none;
    }
    .tab :global(.close-tab) {
        opacity: 0;
    }
    .tab:is(:hover, :focus-within) :global(.close-tab), .tab.active:not(.dirty) :global(.close-tab) {
        opacity: 1;
    }
    .tab:is(:hover, :focus-within) .dirty-dot {
        visibility: hidden;
    }
</style>


<script lang="ts">
    import { commandIcons } from "../utils/commandIcons";
    import { Tabs } from "bits-ui";
    import { t } from "../../i18n.svelte";
    import Icon, { type IconName } from "../utils/Icon.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Menu, { type MenuItem } from "../base/Menu.svelte";

    type Props = {
        id: string;
        title: string;
        icon: IconName;
        active: boolean;
        dirty?: boolean;
        dropBefore?: boolean;
        dropAfter?: boolean;
        syncing?: boolean;
        menu: MenuItem[];
        onactivate: () => void;
        onclose: () => void;
        ondragstart?: (event: DragEvent) => void;
    };

    let {
        id,
        title,
        icon,
        active,
        dirty = false,
        dropBefore,
        dropAfter,
        syncing = false,
        menu,
        onactivate,
        onclose,
        ondragstart
    }: Props = $props();
</script>