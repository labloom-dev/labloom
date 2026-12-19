import { actionIcons, commandIcon, commandIcons } from "../utils/commandIcons";
import { shortcutText } from "../../keys";
import * as keybindings from "../../keybindings.svelte";
import { type ContentBlockKind, type ReferenceDisplay, type Target } from "../../../shared/types/content";
import { isMediaKind } from "../../../shared/content/blocks";
import * as labels from "../../../shared/content/blockLabels";
import * as shortcuts from "../../../shared/content/commands";
import * as i18n from "../../i18n.svelte";
import { type MenuItem } from "../base/Menu.svelte";

type Handle = {
    kind: ContentBlockKind;
    shared: boolean;
    folded: boolean;
    children: boolean;
    caption?: boolean;
    media?: boolean;
    reference?: { target: Target | null; display: ReferenceDisplay };
};
export type BlockAction = "row" | "column" | "fold" | "unsync" | "delete" | "removeHere" | "caption" | "addBelow";
export function block(handle: Handle, convert: (kind: ContentBlockKind) => void, act: (action: BlockAction) => void,
    pick: (mode: "reference" | "sync" | "retarget") => void, move: (direction: -1 | 1) => void, multiple = false,
    show: (display: ReferenceDisplay) => void = () => {}): MenuItem[] {
    const items: MenuItem[] = handle.media || isMediaKind(handle.kind) || handle.kind === "view" ? [] : [{ label: i18n.t("editor.convert"), icon: actionIcons.convert, items: labels.convertibleKinds.map(kind => ({
        icon: commandIcon(shortcuts.conversionCommand(kind)), label: i18n.t(`block.${kind}`), shortcut: keybindings.commandShortcut(shortcuts.conversionCommand(kind)), onselect: () => convert(kind)
    })) }];
    if (!multiple && handle.caption) items.push({ label: i18n.t("editor.addCaption"), onselect: () => act("caption") });
    if (!multiple && handle.kind === "table") items.push({ label: i18n.t("editor.row"), onselect: () => act("row") }, { label: i18n.t("editor.column"), onselect: () => act("column") });
    if (!multiple && handle.reference) items.push({ label: i18n.t("editor.retarget"), onselect: () => pick("retarget") }, ...referenceDisplay(handle.reference, show));
    if (!multiple) items.push({ label: i18n.t("editor.reference"), icon: actionIcons.blockReference, onselect: () => pick("reference") }, { label: i18n.t("editor.sync"), icon: actionIcons.sync, onselect: () => pick("sync") });
    if (!multiple && handle.shared) items.push({ label: i18n.t("editor.unsync"), onselect: () => act("unsync") });
    if (handle.children) items.push({ label: i18n.t(handle.folded ? "editor.unfold" : "editor.fold"), icon: handle.folded ? actionIcons.expand : actionIcons.collapse, shortcut: shortcutText(shortcuts.blockShortcuts.fold), onselect: () => act("fold") });
    return [...(items.length ? [{ group: i18n.t("menuGroup.block") }, ...items] : []),
        { group: i18n.t("menuGroup.insert") },
        { label: i18n.t("editor.addBelow"), icon: actionIcons.add, onselect: () => act("addBelow") },
        { group: i18n.t("menuGroup.arrange") },
        { label: i18n.t("editor.up"), icon: actionIcons.moveUp, shortcut: shortcutText(shortcuts.blockShortcuts.up), onselect: () => move(-1) },
        { label: i18n.t("editor.down"), icon: actionIcons.moveDown, shortcut: shortcutText(shortcuts.blockShortcuts.down), onselect: () => move(1) },
        { group: i18n.t("menuGroup.remove") },
        ...(handle.shared ? [{ label: i18n.t("editor.removeHere"), icon: actionIcons.detach, onselect: () => act("removeHere") }] : []),
        { label: i18n.t(handle.shared ? "editor.deleteEverywhere" : "editor.delete"), icon: actionIcons.remove, onselect: () => act("delete") }];
}

function referenceDisplay({ target, display }: NonNullable<Handle["reference"]>, show: (display: ReferenceDisplay) => void): MenuItem[] {
    const { size, ...flags } = display;
    const toggle = (key: "expanded" | "properties"): void => {
        const next = { ...display };
        if (next[key]) delete next[key];
        else next[key] = true;
        show(next);
    };
    return [{ label: i18n.t("editor.referenceSize"), items: ([["compact", "sizeCompact"], [undefined, "sizeNormal"], ["large", "sizeLarge"]] as const).map(([value, name]) => ({
        label: i18n.t(`editor.${name}`), checked: size === value, onselect: () => show({ ...flags, ...(value ? { size: value } : {}) })
    })) },
    { label: i18n.t("editor.referenceExpand"), icon: actionIcons.expandReference, checked: !!display.expanded, onselect: () => toggle("expanded") },
    ...(target?.kind === "page" ? [{ label: i18n.t("editor.referenceProperties"), icon: commandIcons.toggleProperties, checked: !!display.properties, onselect: () => toggle("properties") }] : [])];
}

export function body(run: (id: "cut" | "copy" | "paste" | "inlineReference" | "inlineFormula") => void, writable: boolean, formula = false, reference = true): MenuItem[] {
    return [{ group: i18n.t("menuGroup.clipboard") }, ...(["cut", "copy", "paste"] as const).map(id => ({ label: i18n.commandLabel(id), icon: commandIcons[id], shortcut: keybindings.commandShortcut(id),
        disabled: id !== "copy" && !writable, onselect: () => run(id) })), { group: i18n.t("menuGroup.insert") },
    { label: i18n.t("editor.inline"), icon: actionIcons.inlineReference, disabled: !writable || !reference, onselect: () => run("inlineReference") },
    { label: i18n.t("editor.inlineFormula"), icon: actionIcons.inlineFormula, disabled: !writable || !formula, onselect: () => run("inlineFormula") }];
}

export function paste(run: (synced: boolean) => void): MenuItem[] {
    return [{ label: i18n.commandLabel("paste"), icon: commandIcons.paste, onselect: () => run(false) }, { label: i18n.t("editor.pasteSynced"), icon: actionIcons.sync, onselect: () => run(true) }];
}