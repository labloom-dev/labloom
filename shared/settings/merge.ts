import { mergePreferences } from "./definitions";
import { type Settings, type SettingsPatch } from "./Settings";

export function mergeSettings(base: Settings, patch: SettingsPatch): Settings {
    return {
        ...base, ...patch, ...mergePreferences(base, patch),
        window: { ...base.window, ...patch.window },
        keybindings: { ...base.keybindings, ...patch.keybindings },
        layout: { ...base.layout, ...patch.layout }
    };
}