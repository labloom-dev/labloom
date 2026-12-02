import { tick } from "svelte";
import { type Command } from "../shared/content/commands";
import { resolveKeybindings, shortcutTree, type UserKeybindings } from "../shared/content/keybindings";
import { type SettingsSnapshot } from "../shared/settings/Settings";
import { platform, shortcutAria, shortcutText } from "./keys";

let overrides = $state.raw<UserKeybindings>({});
let revision = -1, signature = "{}";
const effective = $derived(resolveKeybindings(platform, overrides));
const tree = $derived(shortcutTree(effective));

export function receiveKeybindings(snapshot: SettingsSnapshot): void {
    if (snapshot.revision < revision) return;
    revision = snapshot.revision;
    const next = snapshot.settings.keybindings[platform];
    const text = JSON.stringify(next);
    if (text !== signature) {
        overrides = next;
        signature = text;
    }
}

export const userKeybindings = (): UserKeybindings => overrides;
export const effectiveKeybindings = (): ReturnType<typeof resolveKeybindings> => effective;
export const currentShortcutTree = (): ReturnType<typeof shortcutTree> => tree;
const activeShortcut = (id: Command): string => effective[id].find(row => !row.conflict)?.shortcut ?? "";
export const commandShortcut = (id: Command): string => shortcutText(activeShortcut(id));
export const commandAria = (id: Command): string | undefined => shortcutAria(activeShortcut(id));

export async function updateKeybindings(next: UserKeybindings): Promise<void> {
    const result = await window.api.settings.update({ keybindings: { [platform]: next } });
    receiveKeybindings(result.snapshot);
    if (!result.success) throw result.error;
    await tick();
}