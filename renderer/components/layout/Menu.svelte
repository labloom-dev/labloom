<Menubar.Root class="menubar" aria-label={t("shell.menuBar")}>
    {#each menus as menu (menu.id)}
        <Menubar.Menu>
            <Menubar.Trigger
                class="ui-control menu-trigger"
                onpointerdown={() => onremember?.(document.activeElement)}
                onfocus={event => {
                    if (event.relatedTarget instanceof Element && !event.relatedTarget.closest(".menubar,[data-menubar-content]")) onremember?.(event.relatedTarget);
                }}
            >
                {t(`menu.${menu.id}`)}
            </Menubar.Trigger>
            <Menubar.Content
                class="ui-popup ui-menu"
                strategy="fixed"
                sideOffset={0}
                align="start"
                collisionPadding={4}
                loop
                onCloseAutoFocus={event => {
                    if (chosen) {
                        event.preventDefault();
                        chosen = false;
                    }
                }}
            >
                {#snippet child({ props, wrapperProps })}
                    <TopLayer props={wrapperProps}>
                        <div {...props}>
                            {#each menu.items as item (item)}
                                {@const group = menuGroup(menu.id, item, menu.items[0] === item)}
                                {#if group}
                                    {#if item !== menu.items[0] && item !== "closeWorkspace" && item !== "importPDF"}
                                        <Menubar.Separator class="ui-menu-separator" />
                                    {/if}
                                    <div class="ui-menu-group">{t(group)}</div>
                                {/if}
                                {#if typeof item === "string"}
                                    {@render entry(item)}
                                {:else if "separator" in item}
                                    <Menubar.Separator class="ui-menu-separator" />
                                {:else}
                                    <Menubar.Sub>
                                        <Menubar.SubTrigger class="ui-menu-item" disabled={item.items.every(id => disabled(id))}>
                                            <span class="ui-menu-leading"><Icon name={actionIcons.convert} size="var(--ui-icon-normal)" /></span>
                                            <span class="ui-menu-label">{t("editor.convert")}</span>
                                            <Icon name="chevron-right" size="var(--ui-icon-small)" />
                                        </Menubar.SubTrigger>
                                        <Menubar.SubContent class="ui-popup ui-menu" strategy="fixed" sideOffset={2} collisionPadding={8} loop>
                                            {#snippet child({ props, wrapperProps })}
                                                <TopLayer props={wrapperProps}>
                                                    <div {...props}>
                                                        {#each item.items as id, index (id)}
                                                            {#if index === 0 || id === "convert:unordered_list" || id === "convert:code"}
                                                                {#if index}<Menubar.Separator class="ui-menu-separator" />{/if}
                                                                <div class="ui-menu-group">
                                                                    {t(index === 0 ? "menuGroup.text" : id === "convert:code" ? "menuGroup.specialBlocks" : "menuGroup.structure")}
                                                                </div>
                                                            {/if}
                                                            {@render entry(id)}
                                                        {/each}
                                                    </div>
                                                </TopLayer>
                                            {/snippet}
                                        </Menubar.SubContent>
                                    </Menubar.Sub>
                                {/if}
                            {/each}
                        </div>
                    </TopLayer>
                {/snippet}
            </Menubar.Content>
        </Menubar.Menu>
    {/each}
</Menubar.Root>

{#snippet entry(id: Command)}
    {@const shortcut = commandShortcut(id)}
    {@const icon = commandIcon(id)}
    <Menubar.Item class="ui-menu-item" data-command={id} disabled={disabled(id)} onSelect={() => choose(id)}>
        <span class="ui-menu-leading">{#if icon}<Icon name={icon} size="var(--ui-icon-normal)" />{/if}</span>
        <span class="ui-menu-label">{commandTitle(id, t, true)}</span>
        {#if shortcut}<kbd class="ui-shortcut">{shortcut}</kbd>{/if}
    </Menubar.Item>
{/snippet}


<style>
    :global(.menubar) {
        display: flex;
        flex: none;
        gap: 0;
    }
    :global(.menu-trigger) {
        padding-inline: var(--ui-space-3);
    }
    :global(.menu-trigger[data-state="open"]) {
        background: var(--ui-hover);
    }
</style>


<script lang="ts">
    import { actionIcons, commandIcon } from "../utils/commandIcons";
    import { Menubar } from "bits-ui";
    import { commandMenus, commandTitle, type Command, type MenuEntry } from "../../../shared/content/commands";
    import { type TranslationKey } from "../../../shared/i18n";
    import { platform } from "../../keys";
    import { commandShortcut } from "../../keybindings.svelte";
    import { t } from "../../i18n.svelte";
    import { tick } from "svelte";
    import Icon from "../utils/Icon.svelte";
    import TopLayer from "../base/TopLayer.svelte";
    import "../base/controls.css";

    type Props = {
        oncommand: (id: Command) => void;
        disabled: (id: Command) => boolean;
        onremember?: (origin: Element | null) => void;
    };

    let { oncommand, disabled, onremember }: Props = $props();
    const menus = commandMenus(platform);
    function menuGroup(menu: typeof menus[number]["id"], entry: MenuEntry, first: boolean): TranslationKey | undefined {
        if (menu === "file") {
            if (first) return "menuGroup.pages";
            if (entry === "closeWorkspace") return "menuGroup.workspace";
            if (entry === "importPDF") return "menuGroup.transfer";
            if (entry === "closeTab") return "menuGroup.tabs";
            if (entry === "settings" || entry === "quit" && platform === "mac") return "menuGroup.preferences";
        }
        if (menu === "view") {
            if (first) return "menuGroup.panels";
            if (entry === "splitRight") return "menuGroup.groups";
            if (entry === "commandPalette") return "menuGroup.commands";
            if (entry === "zoomIn") return "menuGroup.display";
        }
        if (menu === "go") {
            if (first) return "menuGroup.destinations";
            if (entry === "search") return "menuGroup.navigation";
            if (entry === "nextTab") return "menuGroup.tabs";
            if (entry === "group1") return "menuGroup.groups";
        }
        return undefined;
    }
    let chosen = false;
    function choose(id: Command): void {
        chosen = true;
        void tick().then(() => oncommand(id));
    }
</script>