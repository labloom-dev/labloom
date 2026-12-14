{#if search}
    <Input
        search
        label={t("startup.searchWorkspaces")}
        placeholder={t("startup.searchWorkspaces")}
        clearLabel={t("settings.clear")}
        bind:value={query}
        inputProps={{ onkeydown: navigate }}
    />
{/if}
<div class="recent-workspaces">
    {#each matches as row (row.item.path)}
        {@const ref = { index: row.index, openedAt: row.item.openedAt }}
        <ListRow
            title={row.item.name}
            selected={search && active?.index === row.index}
            focused={search}
            buttonProps={{ id: rowId(row.index), disabled: pending }}
            actions={[{ icon: "close", label: t("startup.removeRecent"), disabled: pending, onclick: () => onremove(ref) }]}
            onclick={event => select(row, event)}
        >
            <span class="recent-name">{row.item.name}</span>
            <span class="recent-path">{row.item.path}</span>
        </ListRow>
    {:else}
        {#if search}<div class="no-matches">{t("startup.noMatchingWorkspaces")}</div>{/if}
    {/each}
</div>


<style>
    .recent-workspaces {
        margin-top: var(--ui-space-2);
        max-height: 42vh;
        overflow: auto;
    }
    .recent-workspaces :global(.ui-row) {
        height: auto;
        min-height: var(--ui-row-height);
        align-items: center;
    }
    .recent-workspaces :global(.ui-row-main) {
        display: grid;
        justify-items: start;
        min-width: 0;
        height: auto;
        padding-block: var(--ui-space-2);
        text-align: start;
        user-select: none;
    }
    .recent-workspaces :global(.ui-row-actions) {
        opacity: 1;
        pointer-events: auto;
    }
    .recent-name, .recent-path {
        max-width: 100%;
        overflow-wrap: anywhere;
    }
    .recent-path, .no-matches {
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
    }
    .recent-path {
        user-select: text;
    }
</style>


<script lang="ts">
    import { type RecentWorkspace, type RecentWorkspaceRef } from "../../../shared/types/startup";
    import { isComposingKey } from "../../../shared/content/commands";
    import { t } from "../../i18n.svelte";
    import Input from "../base/Input.svelte";
    import ListRow from "../base/ListRow.svelte";

    type Props = {
        items: readonly RecentWorkspace[];
        search?: boolean;
        currentPath?: string;
        pending?: boolean;
        onselect: (item: RecentWorkspaceRef) => void;
        onremove: (item: RecentWorkspaceRef) => void;
    };
    type Row = { item: RecentWorkspace; index: number };
    let { items, search = false, currentPath, pending = false, onselect, onremove }: Props = $props();
    let query = $state("");
    let highlighted = $state<number>();
    const id = $props.id();
    const rowId = (index: number): string => id + "-recent-" + index;
    const needle = $derived(query.trim().toLowerCase());
    const matches = $derived(items.map((item, index) => ({ item, index })).filter(({ item }) => item.path !== currentPath
        && (item.name.toLowerCase().includes(needle) || item.path.toLowerCase().includes(needle))));
    const active = $derived(matches.find(row => row.index === highlighted) ?? matches[0]);
    function select(row: Row, event?: MouseEvent): void {
        if (pending) return;
        if (event?.target instanceof HTMLElement && event.target.closest(".recent-path") && !window.getSelection()?.isCollapsed) return;
        onselect({ index: row.index, openedAt: row.item.openedAt });
    }
    function navigate(event: KeyboardEvent): void {
        if (!active || isComposingKey(event) || pending) return;
        if (event.key === "Enter") {
            event.preventDefault();
            select(active);
            return;
        }
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        const next = (matches.indexOf(active) + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
        highlighted = matches[next].index;
        document.getElementById(rowId(highlighted))?.scrollIntoView({ block: "nearest" });
    }
</script>