import { SvelteMap } from "svelte/reactivity";
import { tick } from "svelte";
import { definitionFor } from "../Tab/views";
import * as activity from "../Tab/activity.svelte";
import { shortcutCommand, type Command } from "../../../shared/content/commands";
import { isTableView } from "../../../shared/workspace/table";
import { toggleTableProperties, toggleProperties } from "../Knowledge/pageHeader";
import * as dirty from "../Tab/dirty.svelte";
import { workspaceHistory, type HistorySource } from "../../../shared/history/ipc";
import * as feedback from "../Knowledge/feedback.svelte";
import { write } from "../Knowledge/pageSessions";
import { activateTab, closeGroup, focusGroup, removeTab } from "../Tab/api";
import { type LayoutNode } from "../Tab/defs";
import * as state from "../Tab/state.svelte";
import { createPage, openDestination, splitCurrent } from "./navigation";
import * as libraryImport from "../Knowledge/libraryImport.svelte";
import { focusTabGroup } from "../Tab/interactions";
import * as shell from "./shell.svelte";

export type EditingCommand = "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll" | "inlineReference" | "blockMenu";
const editors = new WeakMap<HTMLElement, (command: EditingCommand) => void>();
let lastFocus: HTMLElement | null = null;
export function rememberFocus(): void {
    if (document.activeElement instanceof HTMLElement && !document.activeElement.closest(".menubar,[data-menubar-content]")) lastFocus = document.activeElement;
}
const unavailable = new SvelteMap<EditingCommand, boolean>();
let contextRevision = 0;
function historySource(active: HTMLElement | null): HistorySource {
    const inspected = active?.closest<HTMLElement>("[data-history-page]")?.dataset.historyPage;
    if (inspected) return { kind: "page", id: inspected };
    const groupId = active?.closest<HTMLElement>("[data-group-id]")?.dataset.groupId;
    const owner = state.tabState.groups.find(item => item.id === groupId);
    const tab = owner?.tabs.find(item => item.id === owner.activeTabId);
    return tab ? definitionFor(tab.view.type).history(tab.view.params) : workspaceHistory;
}
export function prepareCommands(origin: Element | null = document.activeElement): void {
    if (origin instanceof HTMLElement && !origin.closest(".menubar,[data-menubar-content],.search-popup")) lastFocus = origin;
    const active = lastFocus?.isConnected ? lastFocus : null;
    const field = (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && !active.hasAttribute("data-library-keyboard");
    const editor = active?.closest<HTMLElement>(".tiptap");
    const selected = field ? active.selectionStart !== active.selectionEnd : !window.getSelection()?.isCollapsed;
    const writable = field ? !active.readOnly && !active.disabled : !!editor?.isContentEditable;
    unavailable.set("cut", !writable || !selected);
    unavailable.set("copy", !selected);
    unavailable.set("paste", !writable);
    const revision = ++contextRevision;
    if (field && !active?.closest("[data-history-page]")) {
        unavailable.set("undo", !document.queryCommandEnabled("undo"));
        unavailable.set("redo", !document.queryCommandEnabled("redo"));
        return;
    }
    const tab = active?.closest<HTMLElement>("[data-tabs-content]")?.dataset.value;
    const hasChanges = !!tab && dirty.tabDirty(tab);
    unavailable.set("undo", !hasChanges);
    unavailable.set("redo", true);
    void window.api.history.state(historySource(active)).then(state => {
        if (revision !== contextRevision) return;
        unavailable.set("undo", !state.canUndo && !hasChanges);
        unavailable.set("redo", !state.canRedo);
    }).catch(console.error);
}
export function registerEditing(element: HTMLElement, run: (command: EditingCommand) => void): () => void {
    editors.set(element, run);
    return () => editors.delete(element);
}
function editCommand(command: EditingCommand): void {
    const group = document.querySelector(`[data-group-id="${CSS.escape(state.tabState.focusedGroupId)}"]`);
    const active = lastFocus?.isConnected ? lastFocus : null;
    const inInspector = active?.closest("[data-history-page]");
    if (inInspector && (command === "undo" || command === "redo") && active?.matches("input,textarea")) {
        active.blur();
        active.focus({ preventScroll: true });
    }
    else if (active?.matches("input:not([data-library-keyboard]),textarea")) {
        active.focus({ preventScroll: true });
        if (command !== "inlineReference") document.execCommand(command);
        return;
    }
    if (command === "undo" || command === "redo") {
        const editor = active?.closest<HTMLElement>(".tiptap");
        const run = editor && editors.get(editor);
        if (run) {
            run(command);
            return;
        }
        const source = historySource(active);
        void feedback.perform(async () => {
            await write(async () => {
                const history = await window.api.history.state(source);
                if (command === "undo" ? history.canUndo : history.canRedo) {
                    await window.api.history.apply(source, command);
                }
            });
        });
        return;
    }
    const area = active?.closest<HTMLElement>(".tiptap,.library") ?? group?.querySelector<HTMLElement>("[data-tabs-content]:not([hidden]) .tiptap, [data-tabs-content]:not([hidden]) .library");
    const run = area && editors.get(area);
    if (run) {
        run(command);
        return;
    }
    active?.focus({ preventScroll: true });
    if (command !== "inlineReference") document.execCommand(command);
}
async function focusActive(id: string): Promise<void> {
    await tick();
    const select = (): HTMLElement | null => document.querySelector(`[data-tabs-content][data-value="${CSS.escape(id)}"] .tiptap, [data-tabs-content][data-value="${CSS.escape(id)}"] [role=grid]`);
    if (!select() && !await activity.settleTab(id)) return;
    if (state.tabState.groups.find(group => group.id === state.tabState.focusedGroupId)?.activeTabId === id) select()?.focus({ preventScroll: true });
}
export function commandDisabled(id: Command): boolean {
    const group = state.tabState.groups.find(item => item.id === state.tabState.focusedGroupId);
    const current = group?.tabs.find(tab => tab.id === group.activeTabId);
    if (id === "toggleProperties") return current?.view.type !== "page" && !isTableView(current?.view.type) && current?.view.type !== "trash";
    if (id === "blockMenu") return !group || !current || !document.querySelector(`[data-tabs-content][data-value="${CSS.escape(current.id)}"] .tiptap[contenteditable=true]`);
    if (id === "mergeGroup") return state.tabState.groups.length < 2;
    if (id === "closeTab") return !group?.activeTabId;
    if (id === "nextTab" || id === "previousTab") return (group?.tabs.length ?? 0) < 2;
    if (id === "group1" || id === "group2" || id === "group3") return state.tabState.groups.length < Number(id.slice(-1));
    return unavailable.get(id as EditingCommand) ?? false;
}

export function runCommand(id: Command): void {
    const group = state.tabState.groups.find(g => g.id === state.tabState.focusedGroupId)!;
    if (id === "toggleProperties") {
        const tab = group.tabs.find(item => item.id === group.activeTabId);
        if (tab?.view.type === "page") toggleProperties(tab.id, tab.view.params);
        if (tab && (tab.view.type === "library" || tab.view.type === "papers" || tab.view.type === "trash")) toggleTableProperties(tab.id, tab.view.params);
    }
    else if (id === "blockMenu") {
        const activeEditor = lastFocus?.closest<HTMLElement>(".tiptap");
        const pane = group.activeTabId && document.querySelector(`[data-tabs-content][data-value="${CSS.escape(group.activeTabId)}"]`);
        const editor = pane && (activeEditor && pane.contains(activeEditor) ? activeEditor : pane.querySelector<HTMLElement>(".tiptap"));
        if (editor) editors.get(editor)?.("blockMenu");
    }
    else if (id === "newPage") {
        const view = group.tabs.find(tab => tab.id === group.activeTabId)?.view;
        const pane = document.querySelector(`[data-tabs-content][data-value="${CSS.escape(group.activeTabId ?? "")}"]`);
        const viewBlock = lastFocus?.closest(".library[data-table-view=user]");
        const calendar = lastFocus?.closest(".calendar");
        const inGrid = lastFocus?.closest(".library-grid") && pane?.contains(lastFocus);
        if (view?.type === "calendar" || view?.type === "view-block" && pane?.querySelector(".calendar")) pane?.querySelector<HTMLButtonElement>("[data-calendar-create]")?.click();
        else if (calendar && pane?.contains(calendar)) calendar.querySelector<HTMLButtonElement>("[data-calendar-create]")?.click();
        else if (viewBlock && pane?.contains(viewBlock)) viewBlock.querySelector<HTMLButtonElement>("[data-table-create]")?.click();
        else if (inGrid && (isTableView(view?.type) || view?.type === "trash")) pane?.querySelector<HTMLButtonElement>("[data-table-create]")?.click();
        else createPage();
    }
    else if (id === "closeTab") {
        if (group.activeTabId) removeTab(group.activeTabId);
    }
    else if (id === "sidebar") shell.togglePanel();
    else if (id === "showNotices") shell.showNotices();
    else if (id === "search" || id === "commandPalette") {
        const origin = lastFocus?.isConnected ? lastFocus : document.activeElement;
        if (!shell.isSearchOpen()) prepareCommands(origin);
        shell.showSearch(id === "commandPalette", origin);
    }
    else if (id === "mergeGroup") {
        if (closeGroup(group.id)) void tick().then(() => focusTabGroup(state.tabState.focusedGroupId));
    }
    else if (id === "devtools") window.api.app.openDevTools();
    else if (id === "splitRight" || id === "splitDown") splitCurrent(group.id, id === "splitRight" ? "horizontal" : "vertical");
    else if (id === "nextTab" || id === "previousTab") {
        const index = group.tabs.findIndex(tab => tab.id === group.activeTabId), count = group.tabs.length;
        if (count) {
            const tab = group.tabs[(index + (id === "nextTab" ? 1 : count - 1)) % count];
            activateTab(tab.id);
            void focusActive(tab.id);
        }
    }
    else if (id === "group1" || id === "group2" || id === "group3") {
        const order = (node: LayoutNode): string[] => node.type === "group" ? [node.groupId] : node.children.flatMap(order);
        const target = state.tabState.groups.find(g => g.id === order(state.tabState.layout)[Number(id.slice(-1)) - 1]);
        if (target) {
            focusGroup(target.id);
            document.querySelector<HTMLElement>(`[data-group-id="${CSS.escape(target.id)}"] [data-tabs-content]:not([hidden]) .tiptap, [data-group-id="${CSS.escape(target.id)}"] [data-tabs-trigger][data-state=active]`)?.focus();
        }
    }
    else if (id === "importPDF") void feedback.perform(async () => {
        const tab = group.tabs.find(item => item.id === group.activeTabId);
        const button = tab && isTableView(tab.view.type) && document.querySelector<HTMLButtonElement>(
            `[data-tabs-content][data-value="${CSS.escape(tab.id)}"] [data-table-import]`);
        if (button) button.click();
        else await libraryImport.importPapers(workspaceHistory);
    });
    else if (["undo", "redo", "cut", "copy", "paste", "selectAll"].includes(id)) editCommand(id as EditingCommand);
    else openDestination(id as Parameters<typeof openDestination>[0]);
}
export function globalShortcut(event: KeyboardEvent): void {
    const id = shortcutCommand(event);
    if (!id || (shell.isSearchOpen() && id !== "commandPalette" && id !== "search")) return;
    const target = event.target instanceof Element ? event.target : null;
    if (id === "blockMenu" && target?.closest(".view-block")) return;
    if (id === "blockMenu" && !target?.closest(".tiptap[contenteditable=true]")) return;
    const historyCommand = id === "undo" || id === "redo";
    const inspectorHistory = historyCommand && target?.closest("[data-history-page]");
    const readOnlyHistory = historyCommand && target?.matches(".tiptap[contenteditable=false]");
    if (!inspectorHistory && !readOnlyHistory && ["undo", "redo", "cut", "copy", "paste", "selectAll"].includes(id) && target?.closest("input:not([data-library-keyboard]),textarea,.tiptap,[contenteditable=true]")) return;
    event.preventDefault();
    if (!shell.isSearchOpen()) {
        if (inspectorHistory && target instanceof HTMLElement) lastFocus = target;
        else rememberFocus();
    }
    runCommand(id);
}