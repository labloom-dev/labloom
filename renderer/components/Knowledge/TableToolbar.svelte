<header class="library-toolbar" class:wrap>
    {#if views}<SavedViewMenu {views} />{/if}
    {@render head?.()}
    <div class="toolbar-controls">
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
                    <IconButton
                        {...props}
                        data-table-filters
                        icon="filter"
                        label={t("library.filter")}
                        pressed={!!query.conditions.length}
                        onkeydown={composing}
                    />
                {/snippet}
                {@render filters()}
            </Popover>
        {/if}
        {#if sorts && !readonly}
            <Popover label={t("table.sort")} align="end">
                {#snippet trigger({ props })}
                    <IconButton
                        {...props}
                        data-table-sort
                        icon="sort-precedence"
                        label={t("table.sort")}
                        pressed={!!sort.length}
                        onkeydown={composing}
                    />
                {/snippet}
                {@render sorts()}
            </Popover>
        {/if}
        {#if query && groups && !readonly}
            <Popover label={t("table.group")} align="end">
                {#snippet trigger({ props })}
                    <IconButton
                        {...props}
                        data-table-group
                        icon="group-by-ref-type"
                        label={t("table.group")}
                        pressed={!!query.group}
                        onkeydown={composing}
                    />
                {/snippet}
                {@render groups()}
            </Popover>
        {/if}
        {@render actions?.()}
        {#if oncreate}
            <IconButton
                data-table-create
                icon={commandIcons.newPage}
                label={t("library.create")}
                shortcut={commandShortcut("newPage")}
                disabled={busy}
                onclick={oncreate}
                onkeydown={composing}
            />
        {/if}
        {#if onimport}
            <div class="import-actions">
                <IconButton
                    data-table-import
                    icon={commandIcons.importPDF}
                    label={t("command.importPDF")}
                    shortcut={commandShortcut("importPDF")}
                    disabled={busy}
                    onclick={onimport}
                />
                {#if onbibtex || onpackage}
                    <Menu
                        items={[
                            ...(onbibtex ? [{ label: t("command.importBibTeX"), icon: commandIcons.importBibTeX, onselect: onbibtex }] : []),
                            ...(onpackage ? [{ label: t("command.importPagePackage"), icon: commandIcons.importPagePackage, onselect: onpackage }] : [])
                        ]}
                    >
                        {#snippet trigger({ props })}
                            <IconButton {...props} icon="chevron-down" label={t("bibliography.importOptions")} disabled={busy} />
                        {/snippet}
                    </Menu>
                {/if}
            </div>
        {:else if onpackage}
            <IconButton
                icon={commandIcons.importPagePackage}
                label={t("command.importPagePackage")}
                shortcut={commandShortcut("importPagePackage")}
                disabled={busy}
                onclick={onpackage}
            />
        {/if}
        {#if onidentifier}
            <IconButton
                data-paper-identifier
                icon={commandIcons.addByIdentifier}
                label={t("command.addByIdentifier")}
                shortcut={commandShortcut("addByIdentifier")}
                disabled={busy}
                onclick={onidentifier}
            />
        {/if}
        {#if onempty}
            <IconButton icon="trash" label={t("library.emptyTrash")} disabled={busy || empty} onclick={onempty} />
        {/if}
        {@render tail?.()}
    </div>
</header>


<style>
    .import-actions {
        display: flex;
        align-items: center;
        gap: var(--ui-space-2);
    }
    .library-toolbar {
        display: flex;
        align-items: center;
        flex: none;
        gap: var(--ui-space-3);
        min-height: var(--ui-toolbar-height);
        padding: var(--ui-space-menu) var(--ui-space-4);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
        overflow-x: auto;
    }
    .toolbar-controls {
        display: flex;
        align-items: center;
        gap: var(--ui-space-3);
        flex: 1;
        min-width: 0;
    }
    .wrap {
        flex-wrap: wrap;
    }
    .wrap .toolbar-controls {
        flex-basis: min(100%, 16rem);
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
</style>


<script lang="ts">
    import { commandIcons } from "../utils/commandIcons";
    import { commandShortcut } from "../../keybindings.svelte";
    import { untrack, type Snippet } from "svelte";
    import { type ViewQuery, type ViewSort } from "../../../shared/workspace/query";
    import { isComposingKey } from "../../../shared/content/commands";
    import { t } from "../../i18n.svelte";
    import Input from "../base/Input.svelte";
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
        wrap?: boolean;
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
        wrap = false,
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