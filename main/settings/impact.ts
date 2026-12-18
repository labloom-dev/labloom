import { createHash } from "node:crypto";
import { resolveTimeZone } from "../../shared/content/time";
import { type SettingsChange, type SettingsImpact, type SettingsPatch } from "../../shared/settings/Settings";
import { excess } from "../knowledge/historyState";
import { expiringReminders } from "../knowledge/timerState";
import * as workspace from "../workspaceState";
import * as settings from "./store";
import { mergeSettings } from "../../shared/settings/merge";
import { LabloomError } from "../../shared/failure";
import { validatePatch } from "./validate";

/** Counts what the current workspace would lose if this change were saved. */
export function settingsImpact(value: SettingsPatch): SettingsImpact {
    const current = settings.get().settings;
    const saved = settings.saved();
    const { history, appearance } = mergeSettings(current, validatePatch(value, current));
    if (!workspace.ready()) return { records: 0, reminders: 0 };
    const retimed = (value.appearance?.timeZone !== undefined || value.appearance?.dateReminderTime !== undefined)
        && (appearance.timeZone !== saved.appearance.timeZone || appearance.dateReminderTime !== saved.appearance.dateReminderTime);
    return {
        records: value.history?.limit === undefined || history.limit === saved.history.limit ? 0 : excess(history.limit),
        reminders: retimed ? expiringReminders(resolveTimeZone(appearance.timeZone), appearance.dateReminderTime) : 0
    };
}

export function protectedChange(patch: SettingsPatch, confirmed?: string): SettingsChange {
    if (Object.hasOwn(patch, "recentWorkspaces")) throw new LabloomError({ kind: "settings-invalid-update" });
    const impact = settingsImpact(patch);
    const token = createHash("sha256").update(JSON.stringify([
        workspace.activeWorkspace()?.generation,
        settings.get().settingsRevision,
        patch,
        impact
    ])).digest("hex");
    if ((!confirmed && (impact.records || impact.reminders)) || confirmed && confirmed !== token) return { impact, token };
    return { result: settings.update(patch) };
}