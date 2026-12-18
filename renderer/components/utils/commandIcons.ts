import { type Command, type ConversionKind, type Destination } from "../../../shared/content/commands";
import { blockIcons } from "../Knowledge/labels";
import { type IconName } from "./Icon.svelte";

export const destinationIcons = {
    overview: "home", feed: "rss", library: "library", papers: "book", calendar: "calendar", trash: "trash",
    settings: "settings-gear", keybindings: "keyboard", attributes: "symbol-property", about: "info", help: "question", licenses: "law"
} as const satisfies Record<Destination, IconName>;

export const commandIcons = {
    ...destinationIcons,
    newPage: "add", closeWorkspace: "folder", openWorkspace: "folder-opened", openRecentWorkspace: undefined,
    openBackup: "archive", backupWorkspace: "save", importPDF: "document-import", importPagePackage: "file-zip",
    exportPagePackage: "export", addByIdentifier: "wand", importBibTeX: "file-code", refreshBibliography: "refresh",
    exportBibTeX: "document-export", generateBibliography: "file-text", closeTab: "close", reopenTab: "history", quit: "sign-out",
    undo: "undo", redo: "redo", cut: "cut", copy: "copy", paste: "clipboard-paste", selectAll: "list-selection",
    find: "document-search", blockMenu: "gripper", bold: "bold", italic: "italic", underline: "underline", strike: "strikethrough",
    code: "code", link: "link", sidebar: "layout-sidebar-left", toggleProperties: "layout-sidebar-right",
    splitRight: "split-horizontal", splitDown: "split-vertical", closeTabGroup: "layout-panel-off", commandPalette: "terminal",
    zoomIn: "zoom-in", zoomOut: "zoom-out", resetZoom: undefined, fullscreen: "screen-full",
    search: "search", back: "arrow-left", forward: "arrow-right", clearHistory: "clear-all", nextTab: "chevron-right",
    previousTab: "chevron-left", group1: undefined, group2: undefined, group3: undefined, devtools: "tools",
    closeOtherTabs: undefined, closeTabsRight: undefined, closeAllTabs: "close-all", showNotices: "bell",
    showOperations: "tasklist", reapplyForeground: "text-color", reapplyBackground: "text-highlight"
} as const satisfies Record<Exclude<Command, `convert:${ConversionKind}`>, IconName | undefined>;

export function commandIcon(id: Command): IconName | undefined {
    if (id in commandIcons) return commandIcons[id as keyof typeof commandIcons];
    return blockIcons[id.slice("convert:".length) as ConversionKind];
}

export const actionIcons = {
    rename: "edit", remove: "trash", detach: "close", open: "go-to-file", openSide: commandIcons.splitRight, openExternal: "link-external",
    pin: "pin", unpin: "pinned", restore: "discard", refresh: "refresh", reset: "debug-restart", save: "save",
    duplicate: "copy", copy: commandIcons.copy, read: "check", paper: "book", unread: "circle-small-filled", convert: "replace", sync: "sync",
    inlineReference: "link", blockReference: "references", inlineFormula: "symbol-operator", moveUp: "arrow-up", moveDown: "arrow-down",
    expand: "chevron-right", collapse: "chevron-down", expandReference: "expand-all", color: "symbol-color",
    cardProperties: "checklist", add: commandIcons.newPage, addFeedSource: "rss"
} as const satisfies Record<string, IconName>;