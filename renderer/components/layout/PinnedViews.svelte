{#each matching as view (view.id)}
    <Menu context items={actions(view)}>
        {#snippet trigger({ props })}
            <ListRow
                icon={view.source === "library" ? "library" : "book"}
                title={view.name}
                selected={activeId === view.id}
                buttonProps={{ ...props, tabindex: -1, "data-panel-node": "view", "data-panel-key": "pinned/" + view.id,
                    onauxclick: event => {
                        if (event.button === 1) {
                            event.preventDefault();
                            openSavedView(view.source, view.id, true);
                        }
                    } }}
                onclick={event => openSavedView(view.source, view.id, primaryModifier(event))}
            >
                <Tooltip text={view.name}>{#snippet trigger({ props: tip })}<span {...tip} class="ui-row-title">{view.name}</span>{/snippet}</Tooltip>
            </ListRow>
        {/snippet}
    </Menu>
{/each}

<SavedViewDialogs
    bind:nameRequest
    bind:deleteRequest
    restoreFocus={() =>
        document.querySelector<HTMLElement>(`[data-panel-key="pinned/${CSS.escape(restoreId)}"]`)}
/>


<script lang="ts">
    import { actionIcons } from "../utils/commandIcons";
    import { type SavedView } from "../../../shared/workspace/table";
    import { t } from "../../i18n.svelte";
    import { primaryModifier } from "../../keys";
    import { tabState } from "../Tab/state.svelte";
    import Menu, { type MenuItem } from "../base/Menu.svelte";
    import ListRow from "../base/ListRow.svelte";
    import Tooltip from "../base/Tooltip.svelte";
    import { perform } from "../Knowledge/feedback.svelte";
    import SavedViewDialogs, { type NameRequest, type DeleteRequest } from "../Knowledge/SavedViewDialogs.svelte";
    import { savedViews, openSavedView, renameSavedView, pinSavedView, removeSavedView } from "../Knowledge/savedViews.svelte";

    let { keyword }: { keyword: string } = $props();
    let nameRequest = $state.raw<NameRequest | null>(null);
    let deleteRequest = $state.raw<DeleteRequest | null>(null);
    let restoreId = "";
    const matching = $derived(savedViews.items.filter(item => item.pinned && item.name.toLocaleLowerCase().includes(keyword.trim().toLocaleLowerCase())));
    const active = $derived.by(() => {
        const group = tabState.groups.find(group => group.id === tabState.focusedGroupId);
        return group?.tabs.find(tab => tab.id === group.activeTabId)?.view;
    });
    const activeId = $derived(active && (active.type === "library" || active.type === "papers") ? active.params.viewId : undefined);

    function actions(view: SavedView): MenuItem[] {
        return [
            { label: t("savedView.open"), icon: actionIcons.open, onselect: () => openSavedView(view.source, view.id) },
            { label: t("savedView.openNew"), icon: actionIcons.openSide, onselect: () => openSavedView(view.source, view.id, true) },
            { label: t("savedView.rename"), icon: actionIcons.rename, onselect: () => {
                restoreId = view.id;
                nameRequest = { kind: "rename", name: view.name, run: async name => {
                    await renameSavedView(view.id, name);
                } };
            } },
            { label: t("savedView.unpin"), icon: actionIcons.unpin, onselect: () => void perform(async () => {
                await pinSavedView(view.id, false);
            }) },
            { label: t("savedView.delete"), icon: actionIcons.remove, onselect: () => deleteRequest = { name: view.name, run: () => removeSavedView(view.id) } }
        ];
    }
</script>