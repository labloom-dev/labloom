import { type TranslationKey } from "../../../shared/i18n";
import { definitions, sections, type PreferencePatch, type Section } from "../../../shared/settings/definitions";
import * as i18n from "../../i18n.svelte";
import { platform } from "../../keys";
import { intervalLabel } from "../Feed/labels";
import * as preferences from "../layout/preferences.svelte";

type Category = Section | "keybindings" | "workspace";
type Value = string | number | boolean | null;

export const categories: Category[] = [...sections, "workspace"];
categories.splice(categories.indexOf("startup"), 0, "keybindings");

function optionText(key: string, option: string | number): string {
    switch (key) {
        case "pdfScale": return i18n.t(`reader.scale.${option}` as TranslationKey);
        case "readingSize": return option + " px";
        case "zoom": return option + "%";
        case "weekStartsOn": return i18n.t(option ? "settings.monday" : "settings.sunday");
        case "codeIndent": return i18n.t("settings.spaces", { count: option });
        case "intervalMinutes": return intervalLabel(Number(option));
        default: return i18n.t(`settings.${option}` as TranslationKey);
    }
}

export const rows = sections.flatMap(section => Object.entries(definitions[section]).map(([key, item]) => ({
    key,
    category: "category" in item ? item.category : section,
    initial: item.initial,
    value: () => (preferences.values[section] as Record<string, Value>)[key],
    patch: (value: Value): PreferencePatch => ({ [section]: { [key]: value } }),
    change(value: Value) {
        if (item.valid(value)) void preferences.savePreferences({ [section]: { [key]: value } });
    },
    describe() {
        const name = key === "language" ? i18n.t("language.label") : i18n.t(`settings.${key === "limit" ? "historyLimit" : key}` as TranslationKey);
        const hint = key === "spellcheck" && platform !== "win" ? i18n.t(platform === "mac" ? "settings.spellcheckMac" : "settings.spellcheckDownload")
            : key === "language" ? i18n.t("language.hint") : i18n.t(`settings.${key === "limit" ? "historyLimit" : key}Hint` as TranslationKey);
        const options = "options" in item ? item.options.map(option => ({ value: String(option), label: optionText(key, option) })) : [];
        const { initial } = item;
        const initialText = typeof initial === "boolean" ? i18n.t(initial ? "settings.on" : "settings.off")
            : initial === null ? i18n.t("settings.unlimited") : options.find(option => option.value === String(initial))?.label
                ?? (key === "timeZone" ? i18n.t("settings.system") : String(initial));
        return { name, hint, options, initialText };
    }
})));

export function categoryName(category: Category): string {
    return i18n.t(category === "history" ? "settings.undo" : `settings.${category}`);
}