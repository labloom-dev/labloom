import { validTimeZone } from "../content/time";
import { defaultDateReminderTime, validDateReminderTime } from "../content/timers";
import { languages } from "../locale";
import { feedIntervals } from "../types/feed";

function choice<const T extends readonly (string | number)[]>(options: T, initial: NoInfer<T[number]>): {
    options: T; initial: T[number]; valid: (value: unknown) => boolean;
} {
    return { options, initial, valid: (value: unknown) => options.some(option => value === option) };
}
function toggle(initial: boolean): { initial: boolean; valid: (value: unknown) => boolean } {
    return { initial, valid: (value: unknown) => typeof value === "boolean" };
}

export const definitions = {
    appearance: {
        language: choice(languages, "zh-CN"),
        theme: choice(["light", "dark", "system"], "light"),
        readingSize: choice([14, 15, 16, 18], 15),
        motion: toggle(true),
        zoom: choice([80, 90, 100, 110, 120, 130, 140, 150], 100),
        readingFont: choice(["sans", "serif", "mono"], "sans"),
        pageWidth: choice(["standard", "full"], "standard"),
        timeZone: { category: "time", initial: "system", valid: validTimeZone },
        dateReminderTime: { category: "reminders", initial: defaultDateReminderTime, valid: validDateReminderTime }
    },
    time: { weekStartsOn: choice([1, 0], 1) },
    editor: {
        spellcheck: toggle(false),
        codeIndent: choice([2, 4], 4)
    },
    papers: {
        pdfScale: choice(["auto", "page-actual", "page-width", "page-fit"], "auto"),
        downloadPDF: toggle(true)
    },
    feed: {
        intervalMinutes: {
            options: [15, 30, 60, 120, 180, 360, 720, 1440],
            initial: feedIntervals.default as number,
            valid: (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= feedIntervals.min && value <= feedIntervals.max
        }
    },
    reminders: { systemNotifications: toggle(true) },
    history: {
        limit: {
            initial: null as number | null,
            valid: (value: unknown) => value === null || Number.isSafeInteger(value) && Number(value) > 0
        }
    },
    startup: { openLastWorkspace: toggle(true), restoreTabs: toggle(true) }
};

type Definitions = typeof definitions;
export type Section = keyof Definitions;
export type Preferences = {
    [S in Section]: {
        [K in keyof Definitions[S]]: Definitions[S][K] extends { initial: infer Value } ? Value : never
    }
};
export type PreferencePatch = { [S in Section]?: Partial<Preferences[S]> };
export const sections = Object.keys(definitions) as Section[];
export const preferenceDefaults = Object.fromEntries(sections.map(section => [
    section, Object.fromEntries(Object.entries(definitions[section]).map(([key, item]) => [key, item.initial]))
])) as Preferences;

export function mergePreferences(base: Preferences, patch: PreferencePatch): Preferences;
export function mergePreferences(base: PreferencePatch, patch: PreferencePatch): PreferencePatch;
export function mergePreferences(base: PreferencePatch, patch: PreferencePatch): PreferencePatch {
    const next: PreferencePatch = {};
    for (const section of sections) {
        if (base[section] || patch[section]) next[section] = { ...base[section], ...patch[section] };
    }
    return next;
}