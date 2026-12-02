import { type ShortcutPlatform } from "../shared/app/platform";
import { ariaShortcut, formatShortcut, hasOtherModifier, hasPrimaryModifier, isAltGraph, keyStep } from "../shared/content/keys";

export const platform: ShortcutPlatform = typeof window === "undefined" ? "win" : window.labloomPlatform ?? "win";
let layout: ReadonlyMap<string, string> | undefined;
let layoutRequest = 0;

export async function refreshKeyboardLayout(): Promise<void> {
    const request = ++layoutRequest;
    const keyboard = (navigator as Navigator & { keyboard?: { getLayoutMap(): Promise<ReadonlyMap<string, string>> } }).keyboard;
    const next = await keyboard?.getLayoutMap().catch(() => undefined);
    if (request === layoutRequest) layout = next;
}

export const primaryModifier = (event: Pick<KeyboardEvent, "ctrlKey" | "metaKey">): boolean => hasPrimaryModifier(event, platform);
export const otherModifier = (event: Pick<KeyboardEvent, "ctrlKey" | "metaKey">): boolean => hasOtherModifier(event, platform);
export const typingAltGraph = (event: KeyboardEvent): boolean => isAltGraph(event, platform);
export const pressedStep = (event: KeyboardEvent): string | undefined => keyStep(event, platform, layout);
export const localShortcut = (event: KeyboardEvent, shortcut: string): boolean => pressedStep(event) === shortcut;
export const shortcutAria = (shortcut: string): string | undefined => ariaShortcut(shortcut, platform);
export const shortcutText = (shortcut?: string): string => shortcut ? formatShortcut(shortcut, platform) : "";