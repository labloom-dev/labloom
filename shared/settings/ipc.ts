import { type SettingsImpact, type SettingsPatch, type SettingsResult, type SettingsSnapshot } from "../settings/Settings";
import { type Channels } from "../ipc/contract";

export type SettingsAPI = {
    get(): Promise<SettingsSnapshot>;
    update(patch: SettingsPatch): Promise<SettingsResult>;
    impact(patch: SettingsPatch): Promise<SettingsImpact>;
    flush(revision: number): Promise<SettingsResult>;
    onChanged(listener: (snapshot: SettingsSnapshot) => void): () => void;
};

export const settingsChannels = {
    get: "settings:get",
    update: "settings:update",
    impact: "settings:impact",
    flush: "settings:flush"
} as const satisfies Channels<SettingsAPI>;
export const settingsChanged = "settings:changed";