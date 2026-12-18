import * as preferences from "./preferences.svelte";
import { SvelteMap } from "svelte/reactivity";
import { tick } from "svelte";
import { definitionFor } from "../Tab/views";
import * as activity from "../Tab/activity.svelte";
import { commands, defaultShortcuts, isComposingKey, type Command, type CommandContext, type ConversionKind,
    type EditingCommand as AppEditingCommand, type FormatMark } from "../../../shared/content/commands";
import { dispatchShortcut } from "../../../shared/content/keybindings";
import { isModifierKey } from "../../../shared/content/keys";
import { platform, pressedStep, primaryModifier, otherModifier, typingAltGraph } from "../../keys";
import * as keybindings from "../../keybindings.svelte";
import { isTableView } from "../../../shared/workspace/table";
import { toggleTableProperties, toggleProperties } from "../Knowledge/pageHeader";
import * as dirty from "../Tab/dirty.svelte";
import { workspaceHistory, type HistorySource } from "../../../shared/history/ipc";
import * as feedback from "../Knowledge/feedback.svelte";
import { mountedSession, write } from "../Knowledge/pageSessions";
import { activateTab, canNavigateTabs, closeGroup, closeTabs, focusGroup, navigateTabs, reopenTab, tabsToClose } from "../Tab/api";
import { type LayoutNode, type TabID } from "../Tab/defs";
import * as state from "../Tab/state.svelte";
import * as persistence from "../Tab/persistence.svelte";
import { createPage, openDestination, splitCurrent } from "./navigation";
import { exportPapers, viewPaperScope } from "../Knowledge/paperExport";
import { type PaperExportScope } from "../../../shared/papers/import";
import { refreshBibliography } from "../Knowledge/paperRefresh";
import { importIdentifiers } from "../Knowledge/identifierImport";
import * as libraryImport from "../Knowledge/libraryImport.svelte";
import * as pagePackage from "../Knowledge/pagePackage.svelte";
import { focusTabGroup } from "../Tab/interactions";
import * as shell from "./shell.svelte";

export type EditingCommand = AppEditingCommand | "inlineReference" | "blockMenu";
type EditorActions = {
    run: (id: EditingCommand) => void;
    history?: boolean;
    canEdit?: (id: "undo" | "redo") => boolean;
    canFormat?: (selection: boolean) => boolean;
    format?: (mark: FormatMark) => void;
    canConvert?: () => boolean;
    convert?: (kind: ConversionKind) => void;
    find?: () => void;
    link?: () => void;
    canReapplyColor?: (mark: "fgColor" | "bgColor") => boolean;
    reapplyColor?: (mark: "fgColor" | "bgColor") => void;
};
const editors = new WeakMap<HTMLElement, EditorActions>();
const focus = new SvelteMap<"origin", HTMLElement>();
const unavailable = new SvelteMap<AppEditingCommand, boolean>();
let contextRevision = 0;

function origin(): HTMLElement | null {
    const element = focus.get("origin");
    return element?.isConnected ? element : null;
}
export function rememberFocus(element: Element | null = document.activeElement): void {
    if (!(element instanceof HTMLElement) || element === document.body ||
        element.closest(".menubar,[data-menubar-content],.search-popup,.ui-menu")) return;
    focus.set("origin", element);
}
function field(element: HTMLElement | null): element is HTMLInputElement | HTMLTextAreaElement {
    return element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement && !element.hasAttribute("data-library-keyboard");
}
function historySource(active: HTMLElement | null): HistorySource {
    const inspected = active?.closest<HTMLElement>("[data-history-page]")?.dataset.historyPage;
    if (inspected) return { kind: "page", id: inspected };
    const groupId = active?.closest<HTMLElement>("[data-group-id]")?.dataset.groupId ?? state.tabState.focusedGroupId;
    const group = state.tabState.groups.find(item => item.id === groupId);
    const tab = group?.tabs.find(item => item.id === group.activeTabId);
    return tab ? definitionFor(tab.view.type).history(tab.view.params) : workspaceHistory;
}
export function prepareCommands(element: Element | null = document.activeElement): void {
    if (element === document.body && document.hasFocus()) focus.delete("origin");
    else rememberFocus(element);
    const active = origin();
    const selected = field(active) ? active.selectionStart !== active.selectionEnd : !window.getSelection()?.isCollapsed;
    const writable = field(active) ? !active.readOnly && !active.disabled : !!active?.closest<HTMLElement>(".tiptap")?.isContentEditable;
    unavailable.set("cut", !writable || !selected);
    unavailable.set("copy", !selected);
    unavailable.set("paste", !writable);
    const revision = ++contextRevision;
    if (field(active) && !active.closest("[data-history-page]")) {
        unavailable.set("undo", !document.queryCommandEnabled("undo"));
        unavailable.set("redo", !document.queryCommandEnabled("redo"));
        return;
    }
    const tab = active?.closest<HTMLElement>("[data-tabs-content]")?.dataset.value;
    const hasChanges = !!tab && dirty.tabDirty(tab);
    unavailable.set("undo", !hasChanges);
    unavailable.set("redo", true);
    void window.api.history.state(historySource(active)).then(history => {
        if (revision !== contextRevision) return;
        unavailable.set("undo", !history.canUndo && !hasChanges);
        unavailable.set("redo", !history.canRedo);
    }).catch(console.error);
}
export function registerEditing(element: HTMLElement, run: EditorActions["run"], actions: Omit<EditorActions, "run"> = {}): () => void {
    editors.set(element, { run, ...actions });
    return () => editors.delete(element);
}
function editorAt(element: Element | null): EditorActions | undefined {
    const holder = element?.closest<HTMLElement>(".tiptap,.library,.calendar");
    return holder ? editors.get(holder) : undefined;
}
function editCommand(id: AppEditingCommand, pane: HTMLElement | null): void {
    const active = origin();
    const history = id === "undo" || id === "redo";
    if (field(active)) {
        if (!history || !active.closest("[data-history-page]")) {
            active.focus({ preventScroll: true });
            document.execCommand(id);
            return;
        }
        active.blur();
        active.focus({ preventScroll: true });
    }
    const actions = editorAt(active);
    if (history) {
        if (actions?.history) {
            actions.run(id);
            return;
        }
        const source = historySource(active);
        void feedback.perform(async () => {
            await write(async () => {
                const history = await window.api.history.state(source);
                if (id === "undo" ? history.canUndo : history.canRedo) await window.api.history.apply(source, id);
            });
        });
        return;
    }
    const target = actions ?? editorAt(pane?.querySelector(".tiptap,.library") ?? null);
    if (target) target.run(id);
    else {
        active?.focus({ preventScroll: true });
        document.execCommand(id);
    }
}

function paneFor(id: TabID | null | undefined): HTMLElement | null {
    return id ? document.querySelector(`[data-tabs-content][data-value="${CSS.escape(id)}"]:not([hidden])`) : null;
}
async function focusActive(id: TabID): Promise<void> {
    await tick();
    const target = (): HTMLElement | null => paneFor(id)?.querySelector(".tiptap,[role=grid]") ?? null;
    if (!target() && !await activity.settleTab(id)) return;
    const group = state.tabState.groups.find(group => group.id === state.tabState.focusedGroupId);
    if (group?.activeTabId !== id) return;
    const element = target();
    if (element) element.focus({ preventScroll: true });
    else focusTabGroup(group.id);
}
function orderedGroups(node: LayoutNode): string[] {
    return node.type === "group" ? [node.groupId] : node.children.flatMap(orderedGroups);
}

function context(tabId?: TabID, fromKey = false): CommandContext {
    const groups = state.tabState.groups;
    const group = (tabId ? groups.find(item => item.tabs.some(tab => tab.id === tabId)) : groups.find(item => item.id === state.tabState.focusedGroupId))!;
    const target = tabId ?? group?.activeTabId;
    const current = group?.tabs.find(tab => tab.id === target);
    const view = current?.view;
    const pane = (): HTMLElement | null => paneFor(target);
    const toolbarSearch = (): HTMLInputElement | null => pane()?.querySelector("input[data-view-find]:not(:disabled)") ?? null;
    const pageActions = (): EditorActions | undefined => editorAt(pane()?.querySelector(".page-view .tiptap[data-page-editor]") ?? null);
    const focusedEditor = (): EditorActions | undefined => {
        const active = origin();
        return active && pane()?.contains(active) && active.matches(".tiptap[contenteditable=true]") ? editorAt(active) : undefined;
    };
    const blockEditor = (): EditorActions | undefined => focusedEditor() ?? editorAt(pane()?.querySelector(".tiptap[contenteditable=true]") ?? null);
    const bibliographyScope = (): PaperExportScope | undefined => {
        if (target && isTableView(view?.type)) return viewPaperScope(target);
        if (target && view?.type === "page" && mountedSession(target, view.params.page.id)?.state.page?.kind === "editable")
            return { kind: "references", pageId: view.params.page.id };
        return undefined;
    };
    const paperSource = (): typeof workspaceHistory | { kind: "page"; id: string } => view?.type === "page" && pane()?.querySelector(".page-view .tiptap[data-page-editor][contenteditable=true]")
        ? { kind: "page" as const, id: view.params.page.id } : workspaceHistory;
    return {
        newPage() {
            const area = pane(), active = origin();
            const embedded = active?.closest(".calendar,.library[data-table-view=user]");
            if (view?.type === "calendar" || view?.type === "view-block" && area?.querySelector(".calendar")) area?.querySelector<HTMLButtonElement>("[data-calendar-create]")?.click();
            else if (embedded && area?.contains(embedded)) embedded.querySelector<HTMLButtonElement>("[data-calendar-create],[data-table-create]")?.click();
            else if ((isTableView(view?.type) || view?.type === "trash") && active?.closest(".library-grid") && area?.contains(active)) area.querySelector<HTMLButtonElement>("[data-table-create]")?.click();
            else createPage();
        },
        importPagePackage: () => void feedback.perform(pagePackage.openPagePackage),
        exportPagePackage: () => {
            if (view?.type === "page") void feedback.perform(() => pagePackage.choosePagePackage([view.params.page.id]));
        },
        canExportPagePackage: () => {
            const page = target && view?.type === "page" ? mountedSession(target, view.params.page.id)?.state.page : undefined;
            return !!page && pagePackage.supportsPagePackage(page);
        },
        importPDF: () => void feedback.perform(async () => {
            const button = isTableView(view?.type) && pane()?.querySelector<HTMLButtonElement>("[data-table-import]");
            if (button) button.click();
            else await libraryImport.importPapers(paperSource());
        }),
        addByIdentifier: () => void feedback.perform(async () => {
            const button = isTableView(view?.type) && pane()?.querySelector<HTMLButtonElement>("[data-paper-identifier]");
            if (button) button.click();
            else await importIdentifiers(paperSource());
        }),
        importBibTeX: () => void feedback.perform(() => libraryImport.importBibTeX(paperSource())),
        canRefreshBibliography: () => view?.type === "page" && !!target &&
            !!mountedSession(target, view.params.page.id)?.state.page?.attributes.paper_doi,
        refreshBibliography: () => {
            if (view?.type !== "page" || !target) return;
            const session = mountedSession(target, view.params.page.id);
            if (session && !session.state.page?.attributes.deleted) void feedback.perform(() => refreshBibliography([view.params.page.id], session.source));
        },
        canExportBibliography: () => !!bibliographyScope(),
        exportBibliography: action => {
            const scope = bibliographyScope();
            if (scope) exportPapers(action, scope);
        },
        open: openDestination,
        canClose: scope => !!group && tabsToClose(group, target ?? null, scope).length > 0,
        close: scope => void closeTabs(tabsToClose(group, target ?? null, scope)),
        canReopen: () => state.closedTabs.length > 0,
        reopen: () => {
            const opened = reopenTab(group?.id ?? state.tabState.focusedGroupId);
            if (opened) void focusActive(opened);
        },
        quit: () => window.api.app.quit(),
        workspace: id => shell.workspaceCommands.run?.(id),
        canUseWorkspace: id => !shell.workspaceCommands.busy
            && (id !== "openRecentWorkspace" || shell.workspaceCommands.hasRecent)
            && (id !== "backupWorkspace" || !shell.workspaceCommands.backingUp),
        canEdit(id) {
            if (id === "selectAll") return true;
            if (id === "undo" || id === "redo") return editorAt(origin())?.canEdit?.(id) ?? (fromKey || !unavailable.get(id));
            return !unavailable.get(id);
        },
        edit: id => editCommand(id, pane()),
        canFind: () => !!pageActions()?.find || !!toolbarSearch(),
        find() {
            const editor = pageActions();
            if (editor?.find) editor.find();
            else {
                const search = toolbarSearch();
                search?.focus({ preventScroll: true });
                search?.select();
            }
        },
        canBlockMenu: () => !!blockEditor(),
        blockMenu: () => blockEditor()?.run("blockMenu"),
        canFormat: (selection = false) => !!focusedEditor()?.canFormat?.(selection),
        format: mark => focusedEditor()?.format?.(mark),
        link: () => focusedEditor()?.link?.(),
        canConvert: () => !!focusedEditor()?.canConvert?.(),
        convert: kind => focusedEditor()?.convert?.(kind),
        canReapplyColor: mark => !!focusedEditor()?.canReapplyColor?.(mark),
        reapplyColor: mark => focusedEditor()?.reapplyColor?.(mark),
        toggleSidebar: shell.togglePanel,
        canToggleProperties: () => view?.type === "page" || isTableView(view?.type) || view?.type === "trash",
        toggleProperties() {
            if (!current) return;
            if (view?.type === "page") toggleProperties(current.id, view.params);
            else if (view?.type === "library" || view?.type === "papers" || view?.type === "trash") toggleTableProperties(current.id, view.params);
        },
        split(direction) {
            if (tabId) activateTab(tabId);
            const newGroup = splitCurrent(group.id, direction);
            if (newGroup) void tick().then(() => focusTabGroup(newGroup));
        },
        groupCount: () => groups.length,
        closeTabGroup() {
            void closeGroup(group.id).then(async closed => {
                if (!closed) return;
                await tick();
                focusTabGroup(state.tabState.focusedGroupId);
            }).catch(console.error);
        },
        showSearch(palette) {
            const active = origin() ?? document.activeElement;
            if (!shell.isSearchOpen()) prepareCommands(active);
            shell.showSearch(palette, active);
        },
        zoom: () => preferences.values.appearance.zoom,
        setZoom: zoom => void preferences.savePreferences({ appearance: { zoom } }),
        fullscreen: () => window.api.app.toggleFullscreen(),
        canNavigate: canNavigateTabs,
        navigate(direction) {
            const id = navigateTabs(direction);
            if (!id) return;
            const groupId = state.tabState.focusedGroupId;
            void tick().then(() => {
                if (state.tabState.focusedGroupId === groupId && state.tabState.groups.find(group => group.id === groupId)?.activeTabId === id) focusTabGroup(groupId);
            });
        },
        canClearHistory: persistence.canClearHistory,
        clearHistory: () => void feedback.perform(persistence.clearHistory),
        canCycleTab: () => (group?.tabs.length ?? 0) > 1,
        cycleTab(direction) {
            const index = group.tabs.findIndex(tab => tab.id === group.activeTabId), count = group.tabs.length;
            const tab = group.tabs[(index + direction + count) % count];
            if (tab) {
                activateTab(tab.id);
                void focusActive(tab.id);
            }
        },
        focusGroup(index) {
            const targetId = orderedGroups(state.tabState.layout)[index];
            const target = groups.find(item => item.id === targetId);
            if (!target) return;
            focusGroup(target.id);
            if (target.activeTabId) void focusActive(target.activeTabId);
            else focusTabGroup(target.id);
        },
        devtools: () => window.api.app.openDevTools(),
        notices: shell.showNotices,
        operations: shell.showOperations
    };
}
export function commandDisabled(id: Command, tabId?: TabID): boolean {
    return commands[id].enabled?.(context(tabId)) === false;
}
export function runCommand(id: Command, tabId?: TabID): void {
    const current = context(tabId);
    if (commands[id].enabled?.(current) !== false) commands[id].run(current);
}
export function nativeMenuCommand(id: Command): void {
    const active = origin();
    active?.focus({ preventScroll: true });
    prepareCommands(active);
    const current = context(undefined, true);
    if (commands[id].enabled?.(current) !== false) commands[id].run(current);
}

let pending: Parameters<typeof dispatchShortcut>[1];
let pendingTree: ReturnType<typeof keybindings.currentShortcutTree> | undefined;
const nativeHistory = new Set((["undo", "redo"] as const).flatMap(id => defaultShortcuts(id, platform)));
export const shortcutStatus = new SvelteMap<"sequence", string>();
export function cancelShortcut(): void {
    pending = undefined;
    pendingTree = undefined;
    shortcutStatus.delete("sequence");
}
function consume(event: KeyboardEvent): void {
    event.preventDefault();
    event.stopImmediatePropagation();
}
function dispatch(event: KeyboardEvent, continuing: boolean, step: string | undefined): boolean {
    const tree = keybindings.currentShortcutTree();
    const result = dispatchShortcut(tree, continuing ? pending : undefined, step);
    if (result.kind === "ignored") return false;
    if (result.kind === "waiting") {
        consume(event);
        pending = result.pending;
        pendingTree = tree;
        shortcutStatus.set("sequence", pending.sequence);
        return true;
    }
    if (continuing) {
        consume(event);
        cancelShortcut();
    }
    if (result.kind === "command") {
        const id = result.command;
        if (shell.isSearchOpen() && id !== "commandPalette" && id !== "search") return continuing;
        const target = event.target instanceof Element ? event.target : null;
        if ((id === "zoomIn" || id === "zoomOut") && target?.closest(".reader")) {
            if (!continuing) consume(event);
            target.closest(".reader")?.dispatchEvent(new CustomEvent("reader-zoom", { detail: id === "zoomIn" ? 1 : -1 }));
            return true;
        }
        if (id === "blockMenu" && (!target?.closest(".tiptap[contenteditable=true]") || target.closest(".view-block"))) return continuing;
        if (!shell.isSearchOpen()) {
            if (target === document.body) focus.delete("origin");
            else rememberFocus(target);
        }
        const current = context(undefined, true);
        if (commands[id].enabled?.(current) !== false) {
            if (!continuing) consume(event);
            if (!event.repeat || id !== "fullscreen" && id !== "devtools" && id !== "quit") commands[id].run(current);
            return true;
        }
    }
    return continuing;
}
export function captureShortcut(event: KeyboardEvent): void {
    if (event.defaultPrevented || isComposingKey(event) || typingAltGraph(event) || isModifierKey(event.key)) return;
    const tree = keybindings.currentShortcutTree(), step = pressedStep(event);
    if (!pending) {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (!step || field(target) || !target?.closest(".tiptap,.library,.calendar")?.matches(".tiptap")) return;
        const binding = dispatchShortcut(tree, undefined, step);
        // ProseMirror consumes native undo keys before the window's bubble listener.
        if (nativeHistory.has(step) || binding.kind === "command" && (binding.command === "undo" || binding.command === "redo")) {
            if (!dispatch(event, false, step) && nativeHistory.has(step)) event.preventDefault();
        }
        return;
    }
    if (pendingTree !== tree) {
        cancelShortcut();
        return;
    }
    if (event.repeat) {
        consume(event);
        return;
    }
    dispatch(event, true, step);
}
const nativeFormatting = new Set((["bold", "italic", "underline", "strike", "code"] as const).flatMap(id => defaultShortcuts(id, platform)));
export function globalShortcut(event: KeyboardEvent): void {
    if (event.defaultPrevented || isComposingKey(event) || isModifierKey(event.key)) return;
    if (!primaryModifier(event) && !otherModifier(event) && !event.altKey && !/^F[0-9]/.test(event.code || event.key)) return;
    const step = pressedStep(event);
    if (!step) return;
    if (dispatch(event, false, step)) return;
    // The browser can otherwise apply rich-text commands after a format key is remapped.
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (nativeFormatting.has(step) && target?.closest(".tiptap") || nativeHistory.has(step) && field(target)) event.preventDefault();
}
export function pointerNavigate(event: MouseEvent): void {
    if (event.button !== 3 && event.button !== 4) return;
    event.preventDefault();
    runCommand(event.button === 3 ? "back" : "forward");
}