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
                                {#if typeof item === "string"}
                                    {@render entry(item)}
                                {:else if "separator" in item}
                                    <Menubar.Separator class="ui-menu-separator" />
                                {:else}
                                    <Menubar.Sub>
                                        <Menubar.SubTrigger class="ui-menu-item" disabled={item.items.every(id => disabled(id))}>
                                            <span class="ui-menu-leading"></span>
                                            <span class="ui-menu-label">{t("editor.convert")}</span>
                                            <Icon name="chevron-right" size="var(--ui-icon-small)" />
                                        </Menubar.SubTrigger>
                                        <Menubar.SubContent class="ui-popup ui-menu" strategy="fixed" sideOffset={2} collisionPadding={8} loop>
                                            {#snippet child({ props, wrapperProps })}
                                                <TopLayer props={wrapperProps}>
                                                    <div {...props}>
                                                        {#each item.items as id (id)}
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
    <Menubar.Item class="ui-menu-item" disabled={disabled(id)} onSelect={() => choose(id)}>
        <span class="ui-menu-leading"></span><span class="ui-menu-label">{commandTitle(id, t, true)}</span>
        {#if shortcut}<kbd class="ui-shortcut">{shortcut}</kbd>{/if}
    </Menubar.Item>
{/snippet}


<style>
    :global(.menubar) {
        display: flex;
        flex: none;
    }
    :global(.menu-trigger[data-state="open"]) {
        background: var(--ui-hover);
    }
</style>


<script lang="ts">
    import { Menubar } from "bits-ui";
    import { commandMenus, commandTitle, type Command } from "../../../shared/content/commands";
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
    let chosen = false;
    function choose(id: Command): void {
        chosen = true;
        void tick().then(() => oncommand(id));
    }
</script>