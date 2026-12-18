import { definitions } from "../settings/definitions";
import { type Translate } from "../i18n";
import { type ShortcutPlatform } from "../app/platform";
import { type ViewParams } from "../workspace/View";
import { type ContentBlockKind, type MediaKind } from "../types/content";

export { isComposingKey } from "./keys";

export type FormatMark = "bold" | "italic" | "underline" | "strike" | "code";
export type ConversionKind = Exclude<ContentBlockKind, "title" | "view" | "blocked_reference" | MediaKind>;
export type EditingCommand = "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll";
export type FixedEditingCommand = Exclude<EditingCommand, "undo" | "redo">;
export type TabClose = "single" | "others" | "right" | "all";
export type Destination = Exclude<keyof ViewParams, "page" | "view-block">;
export type WorkspaceCommand = "closeWorkspace" | "openWorkspace" | "openRecentWorkspace" | "openBackup" | "backupWorkspace";
type Direction = -1 | 1;
export type CommandContext = {
    newPage(): void;
    importPDF(): void;
    importPagePackage(): void;
    exportPagePackage(): void;
    canExportPagePackage(): boolean;
    addByIdentifier(): void;
    importBibTeX(): void;
    refreshBibliography(): void;
    canRefreshBibliography(): boolean;
    canExportBibliography(): boolean;
    exportBibliography(action: "exportBibTeX" | "generateBibliography"): void;
    open(destination: Destination): void;
    canClose(scope: TabClose): boolean;
    close(scope: TabClose): void;
    canReopen(): boolean;
    reopen(): void;
    quit(): void;
    workspace(command: WorkspaceCommand): void;
    canUseWorkspace(command: WorkspaceCommand): boolean;
    canEdit(id: EditingCommand): boolean;
    edit(id: EditingCommand): void;
    canFind(): boolean;
    find(): void;
    canBlockMenu(): boolean;
    blockMenu(): void;
    canFormat(selection?: boolean): boolean;
    format(mark: FormatMark): void;
    link(): void;
    canConvert(): boolean;
    convert(kind: ConversionKind): void;
    canReapplyColor(mark: "fgColor" | "bgColor"): boolean;
    reapplyColor(mark: "fgColor" | "bgColor"): void;
    toggleSidebar(): void;
    canToggleProperties(): boolean;
    toggleProperties(): void;
    split(direction: "horizontal" | "vertical"): void;
    groupCount(): number;
    closeTabGroup(): void;
    showSearch(palette: boolean): void;
    fullscreen(): void;
    zoom(): Zoom;
    setZoom(value: Zoom): void;
    canNavigate(direction: Direction): boolean;
    navigate(direction: Direction): void;
    canClearHistory(): boolean;
    clearHistory(): void;
    canCycleTab(): boolean;
    cycleTab(direction: Direction): void;
    focusGroup(index: number): void;
    devtools(): void;
    notices(): void;
    operations(): void;
};
const menuOrder = ["file", "edit", "format", "view", "go", "help"] as const;
type Menu = typeof menuOrder[number];
type MenuLocation = Menu | "convert";
type CommandOptions = {
    mac?: readonly string[];
    appMenu?: true;
    role?: FixedEditingCommand | "quit";
    label?: string;
    enabled?: (context: CommandContext) => boolean;
};
type CommandDefinition = CommandOptions & {
    menu: MenuLocation | null;
    keys: readonly string[];
    run: (context: CommandContext) => void;
};
function define(menu: MenuLocation | null, keys: readonly string[], run: CommandDefinition["run"], options: CommandOptions = {}): CommandDefinition {
    return { menu, keys, run, ...options };
}
function destination(id: Destination, menu: MenuLocation | null, keys: readonly string[] = [], options?: CommandOptions): CommandDefinition {
    return define(menu, keys, context => context.open(id), options);
}
function workspaceCommand(id: WorkspaceCommand): CommandDefinition {
    return define("file", [], context => context.workspace(id), { enabled: context => context.canUseWorkspace(id) });
}
function edit(id: EditingCommand, keys: readonly string[], options?: CommandOptions): CommandDefinition {
    return define("edit", keys, context => context.edit(id), { enabled: context => context.canEdit(id), ...options });
}
function format(mark: FormatMark, shortcut: string): CommandDefinition {
    return define("format", [shortcut], context => context.format(mark), { enabled: context => context.canFormat(), label: "editor." + mark });
}
const conversionKeys = {
    paragraph: ["Alt+Mod+0"], heading_1: ["Alt+Mod+1"], heading_2: ["Alt+Mod+2"], heading_3: ["Alt+Mod+3"],
    unordered_list: ["Shift+Mod+8"], ordered_list: ["Shift+Mod+7"], blockquote: [], callout: [], code: [], formula: [], table: [], hr: []
} satisfies Record<ConversionKind, readonly string[]>;
type ConversionCommand = `convert:${ConversionKind}`;
const conversions = Object.fromEntries((Object.keys(conversionKeys) as ConversionKind[]).map(kind => [
    "convert:" + kind,
    define("convert", conversionKeys[kind], context => context.convert(kind), { enabled: context => context.canConvert(), label: "block." + kind })
])) as Record<ConversionCommand, CommandDefinition>;

const zoomLevels = definitions.appearance.zoom;
type Zoom = typeof zoomLevels.initial;
export type ZoomCommand = "zoomIn" | "zoomOut" | "resetZoom";
export function zoomTarget(id: ZoomCommand, value: Zoom): Zoom {
    if (id === "resetZoom") return zoomLevels.initial;
    return zoomLevels.options[zoomLevels.options.indexOf(value) + (id === "zoomIn" ? 1 : -1)] ?? value;
}
function zoomCommand(id: ZoomCommand, keys: string[]): CommandDefinition {
    return define("view", keys, context => context.setZoom(zoomTarget(id, context.zoom())), {
        enabled: context => context.zoom() !== zoomTarget(id, context.zoom())
    });
}

export const commands = {
    newPage: define("file", ["Mod+N"], context => context.newPage()),
    closeWorkspace: workspaceCommand("closeWorkspace"),
    openWorkspace: workspaceCommand("openWorkspace"),
    openRecentWorkspace: workspaceCommand("openRecentWorkspace"),
    openBackup: workspaceCommand("openBackup"),
    backupWorkspace: workspaceCommand("backupWorkspace"),
    importPDF: define("file", [], context => context.importPDF()),
    importPagePackage: define("file", [], context => context.importPagePackage()),
    exportPagePackage: define("file", [], context => context.exportPagePackage(), { enabled: context => context.canExportPagePackage() }),
    addByIdentifier: define("file", [], context => context.addByIdentifier()),
    importBibTeX: define("file", [], context => context.importBibTeX()),
    refreshBibliography: define(null, [], context => context.refreshBibliography(), { enabled: context => context.canRefreshBibliography() }),
    exportBibTeX: define(null, [], context => context.exportBibliography("exportBibTeX"), { enabled: context => context.canExportBibliography() }),
    generateBibliography: define(null, [], context => context.exportBibliography("generateBibliography"), { enabled: context => context.canExportBibliography() }),
    closeTab: define("file", ["Mod+W"], context => context.close("single"), { enabled: context => context.canClose("single") }),
    reopenTab: define("file", ["Shift+Mod+T"], context => context.reopen(), { enabled: context => context.canReopen() }),
    settings: destination("settings", "file", ["Mod+,"], { appMenu: true }),
    keybindings: destination("keybindings", "file", [], { appMenu: true }),
    quit: define("file", [], context => context.quit(), { mac: ["Mod+Q"], appMenu: true, role: "quit" }),
    undo: edit("undo", ["Mod+Z"]),
    redo: edit("redo", ["Mod+Y", "Shift+Mod+Z"], { mac: ["Shift+Mod+Z"] }),
    cut: edit("cut", ["Mod+X"], { role: "cut" }),
    copy: edit("copy", ["Mod+C"], { role: "copy" }),
    paste: edit("paste", ["Mod+V"], { role: "paste" }),
    selectAll: edit("selectAll", ["Mod+A"], { role: "selectAll" }),
    find: define("edit", ["Mod+F"], context => context.find(), { enabled: context => context.canFind() }),
    blockMenu: define("edit", ["Mod+/"], context => context.blockMenu(), { enabled: context => context.canBlockMenu() }),
    bold: format("bold", "Mod+B"),
    italic: format("italic", "Mod+I"),
    underline: format("underline", "Mod+U"),
    strike: format("strike", "Mod+S"),
    code: format("code", "Mod+E"),
    link: define("format", ["Mod+K"], context => context.link(), { enabled: context => context.canFormat(true) }),
    ...conversions,
    sidebar: define("view", ["Alt+Mod+B"], context => context.toggleSidebar()),
    toggleProperties: define("view", ["Alt+Mod+P"], context => context.toggleProperties(), { enabled: context => context.canToggleProperties() }),
    splitRight: define("view", ["Mod+\\"], context => context.split("horizontal")),
    splitDown: define("view", [], context => context.split("vertical")),
    closeTabGroup: define("view", [], context => context.closeTabGroup(), { enabled: context => context.groupCount() > 1 }),
    commandPalette: define("view", ["Shift+Mod+P"], context => context.showSearch(true)),
    zoomIn: zoomCommand("zoomIn", ["Mod+=", "Mod++", "Shift+Mod+=", "Mod+NumpadAdd"]),
    zoomOut: zoomCommand("zoomOut", ["Mod+-", "Mod+NumpadSubtract"]),
    resetZoom: zoomCommand("resetZoom", ["Mod+0", "Mod+Numpad0"]),
    fullscreen: define("view", ["F11"], context => context.fullscreen(), { mac: ["Ctrl+Mod+F"] }),
    overview: destination("overview", "go"),
    feed: destination("feed", "go"),
    library: destination("library", "go"),
    papers: destination("papers", "go"),
    calendar: destination("calendar", "go"),
    attributes: destination("attributes", "go"),
    search: define("go", ["Mod+P"], context => context.showSearch(false)),
    back: define("go", ["Alt+ArrowLeft"], context => context.navigate(-1), { mac: ["Mod+["], enabled: context => context.canNavigate(-1) }),
    forward: define("go", ["Alt+ArrowRight"], context => context.navigate(1), { mac: ["Mod+]"], enabled: context => context.canNavigate(1) }),
    clearHistory: define("go", [], context => context.clearHistory(), { enabled: context => context.canClearHistory() }),
    nextTab: define("go", ["Mod+Tab"], context => context.cycleTab(1), { mac: ["Ctrl+Tab"], enabled: context => context.canCycleTab() }),
    previousTab: define("go", ["Shift+Mod+Tab"], context => context.cycleTab(-1), { mac: ["Ctrl+Shift+Tab"], enabled: context => context.canCycleTab() }),
    group1: define("go", ["Mod+1"], context => context.focusGroup(0), { enabled: context => context.groupCount() >= 1 }),
    group2: define("go", ["Mod+2"], context => context.focusGroup(1), { enabled: context => context.groupCount() >= 2 }),
    group3: define("go", ["Mod+3"], context => context.focusGroup(2), { enabled: context => context.groupCount() >= 3 }),
    help: destination("help", "help", []),
    licenses: destination("licenses", "help", []),
    about: destination("about", "help", [], { appMenu: true }),
    devtools: define("help", ["F12"], context => context.devtools(), { mac: ["Alt+Mod+I"] }),
    closeOtherTabs: define(null, [], context => context.close("others"), { enabled: context => context.canClose("others") }),
    closeTabsRight: define(null, [], context => context.close("right"), { enabled: context => context.canClose("right") }),
    closeAllTabs: define(null, [], context => context.close("all"), { enabled: context => context.canClose("all") }),
    showNotices: define(null, [], context => context.notices()),
    showOperations: define(null, [], context => context.operations()),
    trash: destination("trash", null),
    reapplyForeground: define(null, [], context => context.reapplyColor("fgColor"), { enabled: context => context.canReapplyColor("fgColor") }),
    reapplyBackground: define(null, [], context => context.reapplyColor("bgColor"), { enabled: context => context.canReapplyColor("bgColor") })
};
export type Command = keyof typeof commands;
export function commandTitle(id: Command, t: Translate, inMenu = false): string {
    const key = (commands[id].label ?? "command." + id) as Parameters<Translate>[0];
    const title = t(key);
    return commands[id].menu === "convert" && !inMenu ? t("command.convertBlock", { block: title }) : title;
}
export const commandIds = Object.keys(commands) as Command[];
export const isCommand = (id: string): id is Command => Object.hasOwn(commands, id);
export const isFixedCommand = (id: Command): id is FixedEditingCommand => !!commands[id].role && commands[id].role !== "quit";
export const conversionCommand = (kind: ConversionKind): ConversionCommand => ("convert:" + kind) as ConversionCommand;
export const defaultShortcuts = (id: Command, platform: ShortcutPlatform): readonly string[] => (platform === "mac" ? commands[id].mac : undefined) ?? commands[id].keys;

export type MenuEntry = Command | { submenu: "convert"; items: readonly Command[] } | { separator: true };
export function commandMenus(platform: ShortcutPlatform): { id: Menu; items: MenuEntry[] }[] {
    return menuOrder.map(menu => {
        const entries: MenuEntry[] = commandIds.filter(id => commands[id].menu === menu && !(platform === "mac" && commands[id].appMenu));
        if (menu === "file") {
            entries.splice(entries.indexOf("closeWorkspace"), 0, { separator: true });
            entries.splice(entries.indexOf("backupWorkspace") + 1, 0, { separator: true });
        }
        if (menu === "format") entries.push({ submenu: "convert", items: commandIds.filter(id => commands[id].menu === "convert") });
        return { id: menu, items: entries };
    });
}

export const blockShortcuts = {
    fold: "Mod+Enter", language: "Alt+Mod+L", extendUp: "Shift+ArrowUp", extendDown: "Shift+ArrowDown",
    up: "Alt+ArrowUp", down: "Alt+ArrowDown", indent: "Tab", outdent: "Shift+Tab", select: "Escape", remove: "Delete", backspace: "Backspace",
    context: "ContextMenu", menu: "Shift+F10", colors: "Mod+R", toolbar: "Alt+F10", lineBreak: "Shift+Enter"
} as const;
export const tableShortcuts = {
    open: "Enter", openSide: "Mod+Enter", pin: "Shift+Mod+K", restore: "Shift+Mod+Enter", trash: "Delete", purge: "Delete",
    selectAll: commands.selectAll.keys[0], extendUp: "Shift+ArrowUp", extendDown: "Shift+ArrowDown",
    previous: "ArrowUp", next: "ArrowDown", first: "Home", last: "End", screenUp: "PageUp", screenDown: "PageDown", menu: "Shift+F10", context: "ContextMenu",
    collapse: "ArrowLeft", expand: "ArrowRight", editTitle: "F2", apply: "Enter", cancel: "Escape", nextCell: "Tab", previousCell: "Shift+Tab"
} as const;
export const feedShortcuts = {
    previous: "ArrowUp", next: "ArrowDown", first: "Home", last: "End", screenUp: "PageUp", screenDown: "PageDown", menu: "Shift+F10", context: "ContextMenu",
    openSide: "Mod+Enter", trash: "Delete"
} as const;
export const comboboxShortcuts = { previous: "ArrowUp", next: "ArrowDown", select: "Enter" } as const;
export const attributeShortcuts = { previous: "ArrowUp", next: "ArrowDown" } as const;
export const settingsShortcuts = { apply: "Enter" } as const;
export const calendarShortcuts = {
    left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown",
    previousPage: "PageUp", nextPage: "PageDown", today: "Home", cancel: "Escape",
    open: tableShortcuts.open, openSide: tableShortcuts.openSide, trash: tableShortcuts.trash, context: "ContextMenu", contextKey: "F10", menu: "Shift+F10"
} as const;
export const datePickerShortcuts = { ...calendarShortcuts, select: "Enter" } as const;
export const clockInputShortcuts = {
    left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown", apply: "Enter"
} as const;
export const annotationShortcuts = {
    next: "ArrowDown", previous: "ArrowUp", edit: "Enter", openTab: "Mod+Enter", remove: "Delete", menu: "Shift+F10", context: "ContextMenu"
} as const;
export const readerShortcuts = {
    find: "Mod+F", zoomIn: "Mod++", zoomInEqual: "Mod+=", zoomInShifted: "Shift+Mod+=", zoomInNumpad: "Mod+NumpadAdd",
    zoomOut: "Mod+-", zoomOutNumpad: "Mod+NumpadSubtract", clearSelection: "Escape"
} as const;
export const imageViewerShortcuts = { previous: "ArrowLeft", next: "ArrowRight", close: "Escape" } as const;
export const tabShortcuts = { menu: "Shift+F10", context: "ContextMenu" } as const;
export const webLinkShortcut = "Mod";