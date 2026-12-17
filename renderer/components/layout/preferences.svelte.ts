import { mergePreferences, preferenceDefaults, sections, type PreferencePatch } from "../../../shared/settings/definitions";
import { resolveTimeZone } from "../../../shared/content/time";
import { type SettingsSnapshot } from "../../../shared/settings/Settings";
import * as i18n from "../../i18n.svelte";
import * as keybindings from "../../keybindings.svelte";
import * as shell from "./shell.svelte";

export const values = $state(structuredClone(preferenceDefaults));
const appearance = values.appearance;
export const preferences = $state({ loaded: false, saving: false, error: "" as i18n.ErrorValue });
let latest: SettingsSnapshot | undefined;
let pending = 0, writes = Promise.resolve(), rejected: PreferencePatch = {}, writeError: i18n.ErrorValue = "";
let savedZone = $state(appearance.timeZone);
let savedDateReminderTime = $state(appearance.dateReminderTime);
let savedWeekStart = $state(preferenceDefaults.time.weekStartsOn);
export function currentWeekStart(): 0 | 1 {
    return savedWeekStart;
}
const zone = $derived(resolveTimeZone(savedZone));
export function currentTimeZone(): string {
    return zone;
}
export function currentDateReminderTime(): string {
    return savedDateReminderTime;
}

let frameColors = "", appliedAppearance = "";
function apply(): void {
    const dark = appearance.theme === "dark"
        || (appearance.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    const signature = JSON.stringify([dark, appearance.motion, appearance.readingSize, appearance.language, appearance.readingFont, appearance.zoom]);
    if (signature === appliedAppearance) return;
    appliedAppearance = signature;
    document.documentElement.dataset.readingFont = appearance.readingFont;
    document.documentElement.style.setProperty("--ui-window-scale", String(appearance.zoom / 100));
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.dataset.motion = appearance.motion ? "on" : "off";
    document.documentElement.style.setProperty("--ui-editor-font-body", appearance.readingSize + "px");
    i18n.setLocale(appearance.language);
    const style = getComputedStyle(document.documentElement);
    const color = style.getPropertyValue("--ui-titlebar-background").trim(), symbol = style.getPropertyValue("--ui-titlebar-foreground").trim();
    if (color && symbol && frameColors !== color + symbol) {
        frameColors = color + symbol;
        window.api.app.setFrameColors(color, symbol);
    }
}

function reconcile(): void {
    if (latest && !pending) {
        for (const section of sections) Object.assign(values[section], latest.settings[section], rejected[section]);
    }
    preferences.saving = pending > 0 || !!latest?.saving;
    preferences.error = writeError || latest?.error || "";
    apply();
}

function receive(snapshot: SettingsSnapshot): void {
    if (latest && snapshot.revision < latest.revision) return;
    latest = snapshot;
    keybindings.receiveKeybindings(snapshot);
    savedZone = snapshot.settings.appearance.timeZone;
    savedDateReminderTime = snapshot.settings.appearance.dateReminderTime;
    savedWeekStart = snapshot.settings.time.weekStartsOn;
    preferences.loaded = true;
    shell.applyPanel(snapshot.settings.layout, snapshot.revision);
    reconcile();
}

export async function loadAppearance(): Promise<void> {
    try {
        receive(await window.api.settings.get());
    }
    catch (error) {
        preferences.error = i18n.failure(error);
        apply();
    }
}

export function savePreferences(patch?: PreferencePatch): Promise<void> {
    if (!preferences.loaded) return Promise.resolve();
    pending++;
    if (patch) for (const section of sections) {
        if (patch[section]) Object.assign(values[section], patch[section]);
    }
    reconcile();

    writes = writes.then(async () => {
        try {
            if (patch) rejected = mergePreferences(rejected, patch);
            if (Object.keys(rejected).length) {
                const result = await window.api.settings.update(rejected);
                receive(result.snapshot);
                if (!result.success) throw result.error;
                rejected = {};
            }
            if (!patch && latest?.dirty) {
                const result = await window.api.settings.flush(latest.settingsRevision);
                receive(result.snapshot);
                if (!result.success) throw result.error;
            }
            writeError = "";
        }
        catch (error) {
            writeError = i18n.failure(error);
        }
        finally {
            pending--;
            reconcile();
        }
    });
    return writes;
}

export const finishPreferences = (): Promise<void> => writes;

export function initializeAppearance(): () => void {
    const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
    systemTheme.addEventListener("change", apply);
    apply();
    const off = window.api.settings.onChanged(receive);
    void loadAppearance();
    return () => {
        systemTheme.removeEventListener("change", apply);
        off();
    };
}