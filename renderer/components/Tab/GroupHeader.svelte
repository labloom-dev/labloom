<TabBar
    activeTab={group.activeTabId}
    {focused}
    {header}
    canCloseGroup={tabState.groups.length > 1}
    hasTabs={!!group.tabs.length}
    onsplit={down => void split(down ? "vertical" : "horizontal")}
    onclosegroup={() => {
        focusGroup(group.id);
        runCommand("closeTabGroup");
    }}
    oncloseall={() => {
        focusGroup(group.id);
        runCommand("closeAllTabs");
    }}
    oncreate={() => {
        focusGroup(group.id);
        createPage();
    }}
    emptyDrop={boundary === 0 && !group.tabs.length}
    ondragover={event => {
        if (acceptTabDrop(event)) boundary = tabBoundary(event.currentTarget as HTMLElement, event.clientX);
    }}
    ondragleave={event => {
        if (!(event.relatedTarget instanceof Node) || !(event.currentTarget as HTMLElement).contains(event.relatedTarget)) boundary = undefined;
    }}
    ondrop={event => {
        boundary = undefined;
        void dropTab(event, group.id, tabBoundary(event.currentTarget as HTMLElement, event.clientX));
    }}
    ondragcancel={() => boundary = undefined}
>
    {#each group.tabs as tab, index (tab.id)}
        {@const title = fromStore(definitionFor(tab.view.type).title(tab.view.params))}
        {@const kind = tab.view.type === "page" ? fromStore(pageAppearance(tab.view.params.page.id)) : null}
        {@const block = tab.view.type === "view-block" ? fromStore(observeViewBlock(tab.view.params.pageId, tab.view.params.blockId)) : null}
        <TabItem
            id={tab.id}
            title={title.current}
            icon={kind ? pageIcon(kind.current.kind, kind.current.series) : block ? viewBlockIcons[block.current?.payload.view?.type ?? "table"] : viewIcon(tab.view)}
            active={tab.id === group.activeTabId}
            dropBefore={boundary === index}
            dropAfter={boundary === index + 1 && index === group.tabs.length - 1}
            dirty={tabShowsUnsaved(tab.id)}
            syncing={slowTabs.has(tab.id)}
            menu={tabMenu(tab.id)}
            onactivate={() => {
                activateTab(tab.id);
                if (tab.view.type === "page") void focusEditor(tab.id);
            }}
            onclose={() => removeTab(tab.id)}
            ondragstart={event => startDrag(event, tab.id)}
        />
    {/each}
</TabBar>


<script lang="ts">
    import { commandIcon } from "../utils/commandIcons";
    import TabBar from "./TabBar.svelte";
    import TabItem from "./TabItem.svelte";
    import { type MenuItem } from "../base/Menu.svelte";
    import { type IconName } from "../utils/Icon.svelte";
    import { pageIcon, viewBlockIcons } from "../Knowledge/labels";
    import { destinationIcons } from "../layout/destinations";
    import { commandLabel, t } from "../../i18n.svelte";
    import { commandDisabled, runCommand } from "../layout/commands";
    import { pageAppearance } from "./pageTitles";
    import { observeViewBlock } from "../Knowledge/viewBlockState";
    import { type XYDirection } from "../XYDirection";
    import { acceptTabDrop, dropTab, focusTabGroup, tabBoundary, tabDragType } from "./interactions";
    import { tick } from "svelte";
    import { type Tab, type TabGroup, type TabID } from "./defs";
    import { activateTab, focusGroup, removeTab } from "./api";
    import { createPage, splitCurrent } from "../layout/navigation";
    import { type Command } from "../../../shared/content/commands";
    import { commandShortcut } from "../../keybindings.svelte";
    import { fromStore } from "svelte/store";
    import { definitionFor } from "./views";
    import { tabState } from "./state.svelte";
    import { slowTabs, settleTab } from "./activity.svelte";
    import { tabShowsUnsaved } from "./dirty.svelte";

    let { group }: { group: TabGroup } = $props();
    let boundary = $state<number>();
    const focused = $derived(tabState.focusedGroupId === group.id);
    const current = $derived(group.tabs.find(tab => tab.id === group.activeTabId));
    const header = $derived(focused && current ? definitionFor(current.view.type).header?.(current.id, current.view.params) : undefined);
    function viewIcon(view: Tab["view"]): IconName {
        if (view.type === "page") return pageIcon("editable");
        if (view.type === "view-block") return "table";
        return destinationIcons[view.type];
    }
    async function focusEditor(id: TabID): Promise<void> {
        await tick();
        const selector = `[data-tabs-content][data-value="${CSS.escape(id)}"] .tiptap`;
        if (!document.querySelector(selector)) {
            if (!await settleTab(id)) return;
            await tick();
            if (document.activeElement?.closest<HTMLElement>("[data-tabs-content]")?.dataset.value === id) return;
        }
        if (tabState.focusedGroupId === group.id && group.activeTabId === id)
            document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    }
    function startDrag(event: DragEvent, id: TabID): void {
        if (event.dataTransfer) {
            event.dataTransfer.setData(tabDragType, id);
            event.dataTransfer.effectAllowed = "move";
        }
    }
    async function split(direction: XYDirection, tabId = group.activeTabId): Promise<void> {
        if (tabId) activateTab(tabId);
        const id = splitCurrent(group.id, direction);
        if (id) {
            await tick();
            focusTabGroup(id);
        }
    }
    function tabMenu(id: TabID): MenuItem[] {
        function item(command: Command, label = commandLabel(command)): MenuItem {
            return { label, icon: commandIcon(command), shortcut: commandShortcut(command), disabled: commandDisabled(command, id), onselect: () => runCommand(command, id) };
        }
        return [
            { group: t("menuGroup.tabs") },
            item("closeTab", t("shell.close")),
            item("closeOtherTabs"),
            item("closeTabsRight"),
            item("closeAllTabs"),
            item("reopenTab"),
            { group: t("menuGroup.groups") },
            item("splitRight"),
            item("splitDown"),
            ...(tabState.groups.length > 1 ? [item("closeTabGroup")] : [])
        ];
    }
</script>