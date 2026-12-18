import { resolveTimeZone } from "../../shared/content/time";
import { type SettingsImpact, type SettingsPatch } from "../../shared/settings/Settings";
import { excess } from "../knowledge/historyState";
import { expiringReminders } from "../knowledge/timerState";
import * as workspace from "../workspaceState";
import * as settings from "./store";
import { mergeSettings } from "../../shared/settings/merge";
import { validatePatch } from "./validate";

/** Counts what the current workspace would lose if this change were saved. */
export function settingsImpact(value: SettingsPatch): SettingsImpact {
    const current = settings.get().settings;
    const { history, appearance } = mergeSettings(current, validatePatch(value, current));
    if (!workspace.ready()) return { records: 0, reminders: 0 };
    const retimed = appearance.timeZone !== current.appearance.timeZone || appearance.dateReminderTime !== current.appearance.dateReminderTime;
    return {
        records: history.limit === current.history.limit ? 0 : excess(history.limit),
        reminders: retimed ? expiringReminders(resolveTimeZone(appearance.timeZone), appearance.dateReminderTime) : 0
    };
}