{#snippet caption(item: MenuCommand | Submenu)}
    <span class="ui-menu-leading">
        {#if item.icon}
            <Icon name={item.icon} size="var(--ui-icon-normal)" />
        {:else if "checked" in item && item.checked}<Icon name="check" size="var(--ui-icon-normal)" />
        {/if}
    </span>
    <span class="ui-menu-label">{item.label}</span>
    {#if item.icon && "checked" in item && item.checked}
        <Icon name="check" size="var(--ui-icon-normal)" />
    {/if}
    {#if "items" in item}
        <Icon name="chevron-right" size="var(--ui-icon-small)" />
    {:else if item.shortcut}<kbd class="ui-shortcut">{item.shortcut}</kbd>
    {/if}
{/snippet}

{#snippet entries(list: MenuItem[])}
    {@const needsGroups = list.filter(item => "label" in item).length > 8}
    {#each list as item, index (item)}
        {#if needsGroups && "label" in item && (!index || "separator" in list[index - 1])}
            <div class="ui-menu-group">{t(list.every(item => "checked" in item || !("label" in item)) ? "menuGroup.fields" : "menuGroup.actions")}</div>
        {/if}
        {#if "separator" in item}
            <DropdownMenu.Separator class="ui-menu-separator" />
        {:else if "group" in item}
            {#if index && !("separator" in list[index - 1])}<DropdownMenu.Separator class="ui-menu-separator" />{/if}
            <div class="ui-menu-group">{item.group}</div>
        {:else if "items" in item}
            {@const sub = { trigger: null as HTMLElement | null }}
            <DropdownMenu.Sub>
                <DropdownMenu.SubTrigger
                    class="ui-menu-item"
                    disabled={item.disabled}
                    textValue={item.label}
                    bind:ref={() => sub.trigger, value => sub.trigger = value}
                >
                    {@render caption(item)}
                </DropdownMenu.SubTrigger>
                <DropdownMenu.SubContent
                    class="ui-popup ui-menu"
                    strategy="fixed"
                    sideOffset={2}
                    collisionPadding={8}
                    loop
                    escapeKeydownBehavior="close"
                    onEscapeKeydown={() => void tick().then(() => sub.trigger?.focus({ preventScroll: true }))}
                >
                    {#snippet child({ props, wrapperProps })}
                        <TopLayer props={wrapperProps}><div {...props}>{@render entries(item.items)}</div></TopLayer>
                    {/snippet}
                </DropdownMenu.SubContent>
            </DropdownMenu.Sub>
        {:else if item.checked !== undefined}
            <DropdownMenu.CheckboxItem
                class="ui-menu-item"
                checked={item.checked}
                disabled={item.disabled}
                textValue={item.label}
                onSelect={item.onselect}
            >
                {@render caption(item)}
            </DropdownMenu.CheckboxItem>
        {:else}
            <DropdownMenu.Item class="ui-menu-item" disabled={item.disabled} textValue={item.label} onSelect={item.onselect}>{@render caption(item)}</DropdownMenu.Item>
        {/if}
    {/each}
{/snippet}

{#if context}
    <ContextMenu.Root bind:open>
        {#if trigger}<ContextMenu.Trigger tabindex={0} onkeydown={contextKey} child={trigger} />{/if}
        <ContextMenu.Content class="ui-popup ui-menu" strategy="fixed" onCloseAutoFocus={closed} collisionPadding={8} loop>
            {#snippet child({ props, wrapperProps })}
                <TopLayer props={wrapperProps} onReplace={replace}><div {...props}>{@render entries(items)}</div></TopLayer>
            {/snippet}
        </ContextMenu.Content>
    </ContextMenu.Root>
{:else}
    <DropdownMenu.Root bind:open>
        {#if trigger}<DropdownMenu.Trigger child={trigger} />{/if}
        <DropdownMenu.Content
            class="ui-popup ui-menu"
            strategy="fixed"
            bind:ref={content}
            customAnchor={anchor}
            {align}
            onOpenAutoFocus={opened}
            onCloseAutoFocus={closed}
            sideOffset={4}
            collisionPadding={8}
            loop
        >
            {#snippet child({ props, wrapperProps })}
                <TopLayer props={wrapperProps} onReplace={replace}><div {...props}>{@render entries(items)}</div></TopLayer>
            {/snippet}
        </DropdownMenu.Content>
    </DropdownMenu.Root>
{/if}


<script module lang="ts">
    import { localShortcut } from "../../keys";
    import { type IconName } from "../utils/Icon.svelte";
    type MenuCommand = {
        label: string;
        icon?: IconName;
        shortcut?: string;
        disabled?: boolean;
        checked?: boolean;
        onselect: () => void;
    };
    type Submenu = {
        label: string;
        icon?: IconName;
        disabled?: boolean;
        items: MenuItem[];
    };
    export type MenuItem = MenuCommand | Submenu | { separator: true } | { group: string };
</script>


<script lang="ts">
    import { isComposingKey, tabShortcuts } from "../../../shared/content/commands";
    import { tick } from "svelte";
    import { t } from "../../i18n.svelte";
    import { ContextMenu, DropdownMenu } from "bits-ui";
    import Icon from "../utils/Icon.svelte";
    import TopLayer from "./TopLayer.svelte";
    import "./controls.css";

    type Props = {
        items: MenuItem[];
        trigger?: NonNullable<DropdownMenu.TriggerProps["child"]>;
        context?: boolean;
        first?: boolean;
        onrestore?: () => void;
        anchor?: DropdownMenu.ContentProps["customAnchor"];
        align?: DropdownMenu.ContentProps["align"];
        open?: boolean;
    };

    let {
        items,
        trigger,
        context = false,
        anchor,
        align,
        first = false,
        onrestore,
        open = $bindable(false)
    }: Props = $props();

    let content = $state<HTMLElement | null>(null);
    let replaced = false;
    function replace(): void {
        replaced = true;
        open = false;
    }
    function opened(event: Event): void {
        if (!first) return;
        event.preventDefault();
        void tick().then(() => content?.querySelector<HTMLElement>("[role=\"menuitem\"]:not([data-disabled])")?.focus({ preventScroll: true }));
    }
    function closed(event: Event): void {
        if (replaced) {
            replaced = false;
            event.preventDefault();
        }
        else if (onrestore) {
            event.preventDefault();
            onrestore();
        }
    }
    function contextKey(event: KeyboardEvent): void {
        if (event.defaultPrevented || isComposingKey(event)) return;
        if (!localShortcut(event, tabShortcuts.context) && !localShortcut(event, tabShortcuts.menu)) return;
        event.preventDefault();
        event.stopPropagation();
        const target = event.currentTarget as HTMLElement;
        const rect = target.getBoundingClientRect();
        target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: rect.left, clientY: rect.bottom }));
    }
</script>