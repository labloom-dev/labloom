<header class="library-toolbar">
    {#if views}<SavedViewMenu {views} />{/if}
    {@render head?.()}
    <div class="search" class:pending><Input
        search
        clearLabel={t("shell.clearFilter")}
        label={t("library.search")}
        placeholder={t("library.search")}
        bind:value={draft}
        oninput={value => {
            if (!composingSearch) keyword = value;
        }}
        inputProps={{
            "data-view-find": true,
            oncompositionstart: () => composingSearch = true,
            oncompositionend: () => {
                composingSearch = false;
                keyword = draft;
            }
        }}
    /></div>
    {#if query && filters && !readonly}
        <Popover
            label={t("library.filter")}
            bind:open={filterOpen}
            align="end"
            contentProps={{ onInteractOutside: event => {
                if ((event.target as Element | null)?.closest("[data-table-filter-chip]")) event.preventDefault();
            }, onOpenAutoFocus: event => {
                if (!addConditionFocus) return;
                const button = document.getElementById(addConditionFocus);
                if (button) {
                    event.preventDefault();
                    button.focus();
                }
            } }}
        >
            {#snippet trigger({ props })}
                <Button {...props} data-table-filters aria-pressed={!!query.conditions.length} onkeydown={composing}>{t("library.filter")}</Button>
            {/snippet}
            {@render filters()}
        </Popover>
    {/if}
    {#if sorts && !readonly}
        <Popover label={t("table.sort")} align="end">
            {#snippet trigger({ props })}
                <Button {...props} data-table-sort aria-pressed={!!sort.length} onkeydown={composing}>{t("table.sort")}</Button>
            {/snippet}
            {@render sorts()}
        </Popover>
    {/if}
    {#if query && groups && !readonly}
        <Popover label={t("table.group")} align="end">
            {#snippet trigger({ props })}
                <Button {...props} data-table-group aria-pressed={!!query.group} onkeydown={composing}>{t("table.group")}</Button>
            {/snippet}
            {@render groups()}
        </Popover>
    {/if}
    {@render actions?.()}
    {#if oncreate}
        <Button
            data-table-create
            aria-keyshortcuts={commandAria("newPage")}
            disabled={busy}
            onclick={oncreate}
            onkeydown={composing}
        >
            {t("library.create")}
        </Button>
    {/if}
    {#if onimport}
        <div class="import-actions">
            <Button data-table-import disabled={busy} onclick={onimport}>{t("command.importPDF")}</Button>
            {#if onbibtex || onpackage}
                <Menu
                    items={[
                        ...(onbibtex ? [{ label: t("command.importBibTeX"), onselect: onbibtex }] : []),
                        ...(onpackage ? [{ label: t("command.importPagePackage"), onselect: onpackage }] : [])
                    ]}
                >
                    {#snippet trigger({ props })}
                        <IconButton {...props} icon="chevron-down" label={t("bibliography.importOptions")} disabled={busy} />
                    {/snippet}
                </Menu>
            {/if}
        </div>
    {:else if onpackage}
        <Button disabled={busy} onclick={onpackage}>{t("command.importPagePackage")}</Button>
    {/if}
    {#if onidentifier}
        <IconButton
            data-paper-identifier
            icon="wand"
            label={t("command.addByIdentifier")}
            disabled={busy}
            onclick={onidentifier}
        />
    {/if}
    {#if onempty}
        <Button disabled={busy || empty} onclick={onempty}>{t("library.emptyTrash")}</Button>
    {/if}
    {@render tail?.()}
</header>


<style>
    .import-actions {
        display: flex;
        align-items: center;
    }
    .library-toolbar {
        display: flex;
        align-items: center;
        flex: none;
        gap: var(--ui-space-2);
        min-height: var(--ui-toolbar-height);
        padding-inline: var(--ui-space-2);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
        overflow-x: auto;
    }
    .pending::after {
        content: "";
        position: absolute;
        inset: auto 0 0;
        height: var(--ui-active-border);
        background: var(--ui-accent);
        animation: progress 1s ease-in-out infinite alternate;
        transform-origin: left;
    }
    @keyframes progress {
        from {
            transform: scaleX(.2);
        }
        to {
            transform: scaleX(1);
        }
    }
    .search {
        position: relative;
        flex: 1;
        min-width: var(--ui-icon-large);
    }
    .search :global(.ui-field) {
        width: 100%;
    }
    header :global(button) {
        flex-shrink: 0;
        white-space: nowrap;
    }
    header :global([aria-pressed="true"]) {
        background: var(--ui-selected);
        color: var(--ui-text-selected);
    }
</style>


<script lang="ts">
    import { commandAria } from "../../keybindings.svelte";
    import { untrack, type Snippet } from "svelte";
    import { type ViewQuery, type ViewSort } from "../../../shared/workspace/query";
    import { isComposingKey } from "../../../shared/content/commands";
    import { t } from "../../i18n.svelte";
    import Input from "../base/Input.svelte";
    import Button from "../base/Button.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Menu from "../base/Menu.svelte";
    import Popover from "../base/Popover.svelte";
    import SavedViewMenu, { type TableViewActions } from "./SavedViewMenu.svelte";

    type Props = {
        keyword?: string;
        views?: TableViewActions;
        filterOpen?: boolean;
        query?: ViewQuery;
        busy?: boolean;
        pending: boolean;
        empty?: boolean;
        sort?: ViewSort[];
        filters?: Snippet;
        sorts?: Snippet;
        groups?: Snippet;
        head?: Snippet;
        actions?: Snippet;
        tail?: Snippet;
        readonly?: boolean;
        addConditionFocus?: string;
        oncreate?: () => void;
        onimport?: () => void;
        onpackage?: () => void;
        onidentifier?: () => void;
        onbibtex?: () => void;
        onempty?: () => void;
    };

    let {
        query,
        views,
        sort = [],
        keyword = $bindable(""),
        filterOpen = $bindable(false),
        pending,
        busy = false,
        empty = false,
        filters,
        sorts,
        groups,
        head,
        actions,
        tail,
        readonly,
        addConditionFocus,
        oncreate,
        onimport,
        onpackage,
        onidentifier,
        onbibtex,
        onempty
    }: Props = $props();
    let draft = $state(untrack(() => keyword));
    let composingSearch = false;

    function composing(event: KeyboardEvent): void {
        if (isComposingKey(event) && (event.key === "Enter" || event.key === " ")) event.preventDefault();
    }
</script>