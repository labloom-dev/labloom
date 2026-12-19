{#snippet pinned()}<PinnedViews views={pinnedViews} />{/snippet}

<ActivityBar active={activeDestination} onopen={openDestination}>
    {#snippet operations()}<OperationsCenter />{/snippet}
    {#snippet notifications()}<NoticeCenter />{/snippet}
</ActivityBar>
{#if !shell.collapsed}
    <SidePanel width={shell.width} bind:filter>
        {#each groups as { key, title, query } (key)}
            <SidebarGroup
                groupKey={key}
                {title}
                {query}
                keyword={applied}
                {currentPage}
                expanded={applied ? !filterCollapsed.includes(key) : navigationState.expandedGroups.includes(key)}
                ontoggle={() => toggle(key)}
                after={key === "pinned" && pinnedViews.length ? pinned : undefined}
                bind:matches={pageMatches[key]}
            />
        {/each}
        {#if applied && tags && savedViews.ready && !pinnedViews.length && groups.every(group => pageMatches[group.key] === false)}
            <div class="empty" data-paragraph>{t("quickOpen.noPages")}</div>
        {/if}
    </SidePanel>
    <Resizer
        direction="vertical"
        label={t("shell.resizePanel")}
        origin={shell.width}
        min={minPanelWidth}
        max={maxPanelWidth}
        changeCB={value => {
            shell.width = value;
            persistPanel();
        }}
    />
{/if}


<style>
    .empty {
        padding: var(--ui-space-2) var(--ui-space-4);
        color: var(--ui-text-secondary);
    }
</style>


<script lang="ts">
    import SidePanel from "./SidePanel.svelte";
    import ActivityBar from "./ActivityBar.svelte";
    import NoticeCenter from "./NoticeCenter.svelte";
    import OperationsCenter from "./OperationsCenter.svelte";
    import { t } from "../../i18n.svelte";
    import { onMount } from "svelte";
    import { tabState } from "../Tab/state.svelte";
    import { navigationState, toggleGroup } from "../Tab/persistence.svelte";
    import { savedViews } from "../Knowledge/savedViews.svelte";
    import Resizer from "../utils/Resizer.svelte";
    import SidebarGroup from "./SidebarGroup.svelte";
    import PinnedViews from "./PinnedViews.svelte";
    import { destinationViews, sameView, openDestination } from "./navigation";
    import { type Destination } from "./destinations";
    import { isTableView } from "../../../shared/workspace/table";
    import { minPanelWidth, maxPanelWidth } from "../../../shared/settings/defaults";
    import { shell, persistPanel } from "./shell.svelte";
    import { type PageQuery } from "../../../shared/types/content";
    let tags = $state<{ id: string; name: string }[]>();
    let filter = $state("");
    let applied = $state("");
    let filterCollapsed = $state<string[]>([]);
    let pageMatches = $state<Record<string, boolean | undefined>>({});
    const groups: { key: string; title: string; query: PageQuery }[] = $derived([
        { key: "pinned", title: t("shell.pinned"), query: { pinned: true } },
        ...(tags ?? []).map(tag => ({ key: "tag:" + tag.id, title: tag.name, query: { tags: [tag.id] } })),
        { key: "untagged", title: t("savedView.untagged"), query: { untagged: true, excludeKind: "annotation", attributes: { independent: true } } },
        { key: "independent", title: t("shell.independent"), query: { attributes: { independent: true } } }
    ]);
    const pinnedViews = $derived(savedViews.items.filter(view => view.pinned && view.name.toLocaleLowerCase().includes(applied)));
    const group = $derived(tabState.groups.find(group => group.id === tabState.focusedGroupId));
    const activeView = $derived(group?.tabs.find(tab => tab.id === group.activeTabId)?.view);
    const currentPage = $derived(activeView?.type === "page" ? activeView.params.page.id : undefined);
    const activeDestination = $derived(isTableView(activeView?.type) || activeView?.type === "trash" || activeView?.type === "calendar" ? activeView.type
        : (Object.keys(destinationViews) as Destination[]).find(id => sameView(activeView, destinationViews[id])));
    $effect(() => {
        const value = filter.trim().toLocaleLowerCase();
        const timer = setTimeout(() => {
            if (value === applied) return;
            pageMatches = {};
            applied = value;
            if (!applied) filterCollapsed = [];
        }, 200);
        return () => clearTimeout(timer);
    });
    function toggle(key: string): void {
        if (applied) filterCollapsed = filterCollapsed.includes(key) ? filterCollapsed.filter(item => item !== key) : [...filterCollapsed, key];
        else toggleGroup(key);
    }
    onMount(() => {
        let live = true;
        const load = (): void => {
            void window.api.attributes.definitions().then(definitions => {
                if (live) tags = definitions.find(item => item.id === "tags")?.metadata.options ?? [];
            });
        };
        load();
        const off = window.api.pages.onChanged(change => {
            if (change.definition === "tags") load();
        });
        return () => {
            live = false;
            off();
        };
    });
</script>