<svelte:window
    onkeydown={event => alt = event.altKey}
    onkeydowncapture={event => {
        if (event.key === "Escape") ondragcancel?.();
    }}
    onkeyup={event => alt = event.altKey}
    onblur={() => alt = false}
    ondragend={ondragcancel}
/>
<div
    class="group-header"
    class:focused
    class:empty-drop={emptyDrop}
    role="presentation"
    {ondragover}
    {ondragleave}
    {ondrop}
    onwheel={wheel}
    ondblclick={event => {
        if (event.target instanceof Element && !event.target.closest(".tab,button")) oncreate();
    }}
>
    <Tabs.List bind:ref={list} class="tab-list">{@render children()}</Tabs.List>
    {#if focused && header}
        {#each header.buttons as button (button.icon)}
            <IconButton {...button} onmousedown={event => event.preventDefault()} />
        {/each}
    {/if}
    <IconButton
        icon={commandIcons[splitId]}
        label={commandLabel(splitId)}
        shortcut={commandShortcut(splitId)}
        onpointerenter={event => alt = event.altKey}
        onclick={event => onsplit(event.altKey || alt)}
    />
    {#if canCloseGroup}
        <IconButton
            data-group-close
            icon={commandIcons.closeTabGroup}
            label={commandLabel("closeTabGroup")}
            shortcut={commandShortcut("closeTabGroup")}
            onclick={onclosegroup}
        />
    {/if}
    <Menu
        items={[
            ...focused && header?.menu.length ? [...header.menu, { separator: true } as const] : [],
            { label: commandLabel("splitDown"), icon: commandIcons.splitDown, shortcut: commandShortcut("splitDown"), onselect: () => onsplit(true) },
            ...(canCloseGroup ? [{ label: commandLabel("closeTabGroup"), icon: commandIcons.closeTabGroup, shortcut: commandShortcut("closeTabGroup"), onselect: onclosegroup }] : []),
            { label: t("shell.closeAll"), icon: commandIcons.closeAllTabs, shortcut: commandShortcut("closeAllTabs"), disabled: !hasTabs, onselect: oncloseall }
        ]}
    >
        {#snippet trigger({ props })}
            <IconButton {...props} data-tab-actions icon="ellipsis" label={t("shell.groupActions")} />
        {/snippet}
    </Menu>
</div>


<style>
    .group-header {
        position: relative;
        display: flex;
        align-items: center;
        flex: none;
        height: var(--ui-tabbar-height);
        gap: var(--ui-space-3);
        padding-inline-end: var(--ui-space-4);
        background: var(--ui-surface-tabs);
        color: var(--ui-text-secondary);
        box-shadow: inset 0 calc(-1 * var(--ui-stroke)) var(--ui-divider);
    }
    .group-header.empty-drop::before {
        content: "";
        position: absolute;
        inset: 3px auto 3px 0;
        width: 2px;
        background: var(--ui-accent);
        pointer-events: none;
    }
    .group-header > :global(.tab-list) {
        display: flex;
        align-self: stretch;
        overflow-x: auto;
        min-width: 0;
        flex: 1;
        scrollbar-width: none;
    }
    .group-header > :global(.ui-icon-button) {
        flex: none;
    }
</style>


<script lang="ts">
    import { commandIcons } from "../utils/commandIcons";
    import { commandShortcut } from "../../keybindings.svelte";
    import { Tabs } from "bits-ui";
    import { type Snippet } from "svelte";
    import { commandLabel, t } from "../../i18n.svelte";
    import IconButton from "../base/IconButton.svelte";
    import { type HeaderActions } from "./views";
    import Menu from "../base/Menu.svelte";

    type Props = {
        header?: HeaderActions;
        activeTab?: string | null;
        focused: boolean;
        canCloseGroup: boolean;
        emptyDrop?: boolean;
        hasTabs: boolean;
        onsplit: (down: boolean) => void;
        onclosegroup: () => void;
        oncloseall: () => void;
        oncreate: () => void;
        children: Snippet;
        ondragover?: (event: DragEvent) => void;
        ondragleave?: (event: DragEvent) => void;
        ondrop?: (event: DragEvent) => void;
        ondragcancel?: () => void;
    };

    let {
        header,
        activeTab,
        focused,
        canCloseGroup,
        emptyDrop,
        hasTabs,
        onsplit,
        onclosegroup,
        oncloseall,
        oncreate,
        ondragover,
        ondragleave,
        ondrop,
        ondragcancel,
        children
    }: Props = $props();
    let list = $state<HTMLElement | null>(null);
    let alt = $state(false);
    $effect(() => {
        if (!list || !activeTab) return;
        const scroller = list;
        function reveal(): void {
            const tab = scroller.querySelector(".tab.active");
            if (!tab) return;
            const tabBounds = tab.getBoundingClientRect(), listBounds = scroller.getBoundingClientRect();
            if (tabBounds.left < listBounds.left) scroller.scrollLeft += tabBounds.left - listBounds.left;
            else if (tabBounds.right > listBounds.right) scroller.scrollLeft += tabBounds.right - listBounds.right;
        }
        const observer = new ResizeObserver(reveal);
        observer.observe(scroller);
        reveal();
        return () => observer.disconnect();
    });
    const splitId = $derived(alt ? "splitDown" : "splitRight");
    function wheel(event: WheelEvent): void {
        if (!list || list.scrollWidth <= list.clientWidth) return;
        event.preventDefault();
        list.scrollLeft += event.deltaY || event.deltaX;
    }
</script>