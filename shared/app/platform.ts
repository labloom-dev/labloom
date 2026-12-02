export type ShortcutPlatform = "win" | "mac" | "linux";

export function shortcutPlatform(platform: string): ShortcutPlatform {
    return platform === "darwin" ? "mac" : platform === "win32" ? "win" : "linux";
}