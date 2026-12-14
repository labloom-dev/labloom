import { repairKeybindings, repairUserKeybindings } from "../content/keybindings";
import { definitions, sections } from "./definitions";
import { type RecentWorkspace } from "../types/startup";
import { type Settings, type SettingsPatch } from "./Settings";
import { defaultSettings, maxPanelWidth, maxWindowDimension, minPanelWidth, minWindowHeight, minWindowWidth } from "./defaults";

function record(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
    return Object.keys(value).every(key => allowed.includes(key) && value[key] !== undefined);
}
function validRecentWorkspace(value: unknown): value is RecentWorkspace {
    return record(value) && keys(value, ["id", "name", "path", "openedAt"])
        && typeof value.id === "string" && value.id.length > 0
        && typeof value.name === "string" && value.name.length > 0
        && typeof value.path === "string" && /^(?:[a-z]:[\\/]|[\\/])/i.test(value.path)
        && Number.isSafeInteger(value.openedAt) && Number(value.openedAt) > 0;
}
function validRecentWorkspaces(value: unknown): value is RecentWorkspace[] {
    return Array.isArray(value) && value.every(validRecentWorkspace);
}
function validWindowSettings(value: unknown): value is Settings["window"] {
    return record(value) && keys(value, ["width", "height", "maximized"])
        && Number.isSafeInteger(value.width) && Number(value.width) >= minWindowWidth && Number(value.width) <= maxWindowDimension
        && Number.isSafeInteger(value.height) && Number(value.height) >= minWindowHeight && Number(value.height) <= maxWindowDimension
        && typeof value.maximized === "boolean";
}
function validLayout(value: unknown): value is Settings["layout"] {
    return record(value) && keys(value, ["width", "collapsed"])
        && typeof value.width === "number" && Number.isFinite(value.width) && value.width >= minPanelWidth && value.width <= maxPanelWidth
        && typeof value.collapsed === "boolean";
}
export function readFields(value: Record<string, unknown>): Settings {
    function field<T>(key: string, valid: (item: unknown) => item is T, fallback: T): T {
        if (!Object.hasOwn(value, key)) return fallback;
        const item = value[key];
        if (valid(item)) return item;
        console.warn("Invalid setting, using default:", key);
        return fallback;
    }
    const result = structuredClone(defaultSettings);
    for (const section of sections) {
        const group = field(section, record, {});
        for (const [key, definition] of Object.entries(definitions[section])) {
            if (!Object.hasOwn(group, key)) continue;
            if (definition.valid(group[key])) Object.assign(result[section], { [key]: group[key] });
            else console.warn("Invalid setting, using default:", section + "." + key);
        }
    }
    return {
        ...result,
        recentWorkspaces: field("recentWorkspaces", validRecentWorkspaces, result.recentWorkspaces),
        window: field("window", validWindowSettings, result.window),
        layout: field("layout", validLayout, result.layout),
        keybindings: repairKeybindings(value.keybindings)
    };
}
function validKeybindingsPatch(value: unknown): boolean {
    if (!record(value) || !Object.keys(value).length || !keys(value, ["win", "mac", "linux"])) return false;
    for (const platform of ["win", "mac", "linux"] as const) {
        if (!Object.hasOwn(value, platform)) continue;
        const bindings = value[platform];
        if (!record(bindings) || JSON.stringify(repairUserKeybindings(bindings, platform)) !== JSON.stringify(bindings)) return false;
    }
    return true;
}
export function validPatch(value: unknown, base: Settings): value is SettingsPatch {
    if (!record(value) || !Object.keys(value).length || !keys(value, ["recentWorkspaces", "window", "layout", "keybindings", ...sections])) return false;
    if (Object.hasOwn(value, "keybindings") && !validKeybindingsPatch(value.keybindings)) return false;
    if (Object.hasOwn(value, "recentWorkspaces") && !validRecentWorkspaces(value.recentWorkspaces)) return false;
    for (const section of sections) {
        if (!Object.hasOwn(value, section)) continue;
        const patch = value[section];
        if (!record(patch) || !Object.keys(patch).length || !keys(patch, Object.keys(definitions[section]))) return false;
        for (const [key, item] of Object.entries(definitions[section])) {
            if (Object.hasOwn(patch, key) && !item.valid(patch[key])) return false;
        }
    }
    for (const section of ["window", "layout"] as const) {
        if (!Object.hasOwn(value, section)) continue;
        const patch = value[section];
        const validate = section === "window" ? validWindowSettings : validLayout;
        if (!record(patch) || !Object.keys(patch).length || !keys(patch, Object.keys(base[section]))
            || !validate({ ...base[section], ...patch })) return false;
    }
    return true;
}