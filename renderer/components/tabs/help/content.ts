import { type Command } from "../../../../shared/content/commands";
import { type TranslationKey } from "../../../../shared/i18n";

export type HelpPart = string | { command: Command; shortcut: boolean } | { label: TranslationKey };
export type HelpChapter = {
    id: string;
    heading: string;
    intro: readonly HelpPart[];
    steps: readonly (readonly HelpPart[])[];
};

export function command(id: Command, shortcut = false): HelpPart {
    return { command: id, shortcut };
}

export function label(key: TranslationKey): HelpPart {
    return { label: key };
}