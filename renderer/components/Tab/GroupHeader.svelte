<TabBar
    {focused}
    {header}
    canMerge={tabState.groups.length > 1}
    hasTabs={!!group.tabs.length}
    onsplit={down => void split(down ? "vertical" : "horizontal")}
    onmerge={() => {
        focusGroup(group.id);
        runCommand("mergeGroup");
    }}
    oncloseall={() => {
        focusGroup(group.id);
        runCommand("closeAllTabs");
    }}
    oncreate={() => {
        focusGroup(group.id);
        createPage();
    }}
    ondragover={acceptTabDrop}
    ondrop={event => void dropTab(event, group.id)}
>
    {#each group.tabs as tab (tab.id)}
        {@const title = fromStore(definitionFor(tab.view.type).title(tab.view.params))}
        {@const kind = tab.view.type === "page" ? fromStore(pageAppearance(tab.view.params.page.id)) : null}
        {@const block = tab.view.type === "view-block" ? fromStore(observeViewBlock(tab.view.params.pageId, tab.view.params.blockId)) : null}
        <TabItem
            id={tab.id}
            title={title.current}
            icon={kind ? pageIcon(kind.current.kind, kind.current.series) : block ? viewBlockIcons[block.current?.payload.view?.type ?? "table"] : viewIcon(tab.view)}
            active={tab.id === group.activeTabId}
            dirty={tabDirty(tab.id)}
            syncing={slowTabs.has(tab.id)}
            menu={tabMenu(tab.id)}
            onactivate={() => {
                activateTab(tab.id);
                if (tab.view.type === "page") void focusEditor(tab.id);
            }}
            onclose={() => removeTab(tab.id)}
            ondragstart={event => startDrag(event, tab.id)}
            ondrop={event => dropOnTab(event, tab.id)}
        />
    {/each}
</TabBar>


<script lang="ts">
    import TabBar from "./TabBar.svelte";
    import TabItem from "./TabItem.svelte";
    import { type MenuItem } from "../base/Menu.svelte";
    import { type IconName } from "../utils/Icon.svelte";
    import { pageIcon } from "../Knowledge/labels";
    import { destinationIcons } from "../layout/destinations";
    import { commandLabel, t } from "../../i18n.svelte";
    import { commandDisabled, runCommand } from "../layout/commands";
    import { pageAppearance } from "./pageTitles";
    import { observeViewBlock, viewBlockIcons } from "../Knowledge/viewBlockState";
    import { type XYDirection } from "../XYDirection";
    import { acceptTabDrop, dropTab, focusTabGroup, tabDragType } from "./interactions";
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
    import { tabDirty } from "./dirty.svelte";

    let { group }: { group: TabGroup } = $props();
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
    function dropOnTab(event: DragEvent, id: TabID): void {
        const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
        void dropTab(event, group.id, group.tabs.findIndex(tab => tab.id === id) + Number(event.clientX >= bounds.left + bounds.width / 2));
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
            return { label, shortcut: commandShortcut(command), disabled: commandDisabled(command, id), onselect: () => runCommand(command, id) };
        }
        return [
            item("closeTab", t("shell.close")),
            item("closeOtherTabs"),
            item("closeTabsRight"),
            item("closeAllTabs"),
            { separator: true },
            item("splitRight"),
            item("splitDown"),
            { separator: true },
            item("reopenTab")
        ];
    }
</script>