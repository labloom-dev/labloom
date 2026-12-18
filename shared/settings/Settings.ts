import { type ShortcutPlatform } from "../app/platform";
import { type KeybindingSettings, type UserKeybindings } from "../content/keybindings";
import { type PreferencePatch, type Preferences } from "./definitions";
import { type RecentWorkspace } from "../types/startup";
import { type FailureInfo } from "../failure";

export type Settings = { readonly [S in keyof Preferences]: Readonly<Preferences[S]> } & {
    readonly version: 1;
    readonly recentWorkspaces: readonly RecentWorkspace[];
    readonly window: { readonly width: number; readonly height: number; readonly maximized: boolean };
    readonly keybindings: KeybindingSettings;
    readonly layout: { readonly width: number; readonly collapsed: boolean };
};
export type SettingsPatch = PreferencePatch & {
    readonly recentWorkspaces?: readonly RecentWorkspace[];
    readonly window?: Partial<Settings["window"]>;
    readonly keybindings?: Partial<Record<ShortcutPlatform, UserKeybindings>>;
    readonly layout?: Partial<Settings["layout"]>;
};
export type SettingsSnapshot = {
    readonly settings: Settings;
    readonly revision: number;
    readonly settingsRevision: number;
    readonly savedRevision: number;
    readonly dirty: boolean;
    readonly saving: boolean;
    readonly error: FailureInfo | null;
};
export type SettingsImpact = { records: number; reminders: number };
export type SettingsChange = { impact: SettingsImpact; token: string } | { result: SettingsResult };
export type SettingsResult =
    | { success: true; snapshot: SettingsSnapshot }
    | { success: false; snapshot: SettingsSnapshot; error: FailureInfo };