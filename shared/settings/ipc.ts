import { type SettingsChange, type SettingsPatch, type SettingsResult, type SettingsSnapshot } from "../settings/Settings";
import { type Channels } from "../ipc/contract";

export type SettingsAPI = {
    get(): Promise<SettingsSnapshot>;
    update(patch: SettingsPatch): Promise<SettingsResult>;
    change(patch: SettingsPatch, token?: string): Promise<SettingsChange>;
    flush(revision: number): Promise<SettingsResult>;
    onChanged(listener: (snapshot: SettingsSnapshot) => void): () => void;
};

export const settingsChannels = {
    get: "settings:get",
    update: "settings:update",
    change: "settings:change",
    flush: "settings:flush"
} as const satisfies Channels<SettingsAPI>;
export const settingsChanged = "settings:changed";