import { type ShortcutPlatform } from "../app/platform";
import { type Translate } from "../i18n";
import { commandIds, commandMenus, commandTitle, commands, type Command, type MenuEntry } from "./commands";
import { fixedEditingSteps, type EffectiveKeybindings } from "./keybindings";
import { formatShortcut } from "./keys";

type Role = NonNullable<(typeof commands)[Command]["role"]> | "services" | "hide" | "hideOthers" | "unhide" | "windowMenu" | "minimize" | "zoom" | "front";
export type NativeMenuItem = {
    label?: string;
    role?: Role;
    type?: "separator";
    accelerator?: string;
    registerAccelerator?: false;
    submenu?: NativeMenuItem[];
    command?: Command;
};

const acceleratorKeys: Record<string, string> = {
    ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down", "+": "Plus", Escape: "Esc",
    NumpadAdd: "numadd", NumpadSubtract: "numsub", NumpadMultiply: "nummult", NumpadDivide: "numdiv", NumpadDecimal: "numdec"
};
function accelerator(shortcut: string): string | undefined {
    const match = /^((?:(?:Ctrl|Alt|Shift|Mod)\+)*)((?:\+|[^+]+))$/.exec(shortcut);
    if (!match || shortcut.includes(" ")) return;
    const [, modifiers, key] = match;
    const translated = Object.hasOwn(acceleratorKeys, key) ? acceleratorKeys[key] : /^Numpad[0-9]$/.test(key) ? "num" + key.at(-1) : key;
    if (!/^[!-~]$|^F(?:[1-9]|1[0-9]|2[0-4])$|^(?:Left|Right|Up|Down|Plus|Esc|Enter|Tab|Space|Backspace|Delete|Home|End|PageUp|PageDown|Insert|num[0-9]|numadd|numsub|nummult|numdiv|numdec)$/.test(translated)) return;
    return modifiers.replace("Mod+", "Command+") + translated;
}

const nativeEditing = fixedEditingSteps("mac");
type Input = { key: string; meta: boolean; control: boolean; alt: boolean; shift: boolean; isComposing: boolean };
export function ignoreNativeShortcut(platform: ShortcutPlatform, input: Input): boolean {
    return platform === "mac" && (input.isComposing || input.control || input.alt || input.shift || !input.meta || !nativeEditing.has("Mod+" + input.key.toUpperCase()));
}

export function nativeMenu(platform: ShortcutPlatform, rows: EffectiveKeybindings, name: string, t: Translate): NativeMenuItem[] {
    if (platform !== "mac") return [];
    function command(id: Command): NativeMenuItem {
        const active = rows[id].find(row => !row.conflict)?.shortcut;
        const single = active && !active.includes(" ") ? active : undefined;
        const key = single ? accelerator(single) : undefined;
        const role = commands[id].role;
        const label = commandTitle(id, t, true) + (single && !key ? "\t" + formatShortcut(single, platform) : "");
        return { label, role, accelerator: key ?? (role === "quit" ? "" : undefined), registerAccelerator: false, command: role ? undefined : id };
    }
    function entry(item: MenuEntry): NativeMenuItem {
        if (typeof item === "string") return command(item);
        if ("separator" in item) return { type: "separator" };
        return { label: t("editor.convert"), submenu: item.items.map(command) };
    }
    const application = commandIds.filter(id => commands[id].appMenu);
    const settings = application.filter(id => id !== "about" && id !== "quit");
    const separator = { type: "separator" } as const;
    const window: NativeMenuItem = {
        role: "windowMenu",
        label: t("menu.window"),
        submenu: [
            { role: "minimize", label: t("menu.minimize") },
            { role: "zoom", label: t("menu.zoom") },
            separator,
            { role: "front", label: t("menu.front") }
        ]
    };
    const menus = commandMenus(platform).flatMap(menu => {
        const item = { label: t("menu." + menu.id as Parameters<Translate>[0]), submenu: menu.items.map(entry) };
        return menu.id === "help" ? [window, item] : [item];
    });
    return [{ label: name, submenu: [
        command("about"), separator,
        ...settings.map(command), separator,
        { role: "services", label: t("menu.services") }, separator,
        { role: "hide", label: t("menu.hide", { app: name }) },
        { role: "hideOthers", label: t("menu.hideOthers") },
        { role: "unhide", label: t("menu.unhide") }, separator,
        command("quit")
    ] }, ...menus];
}