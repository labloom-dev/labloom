import { type Command } from "../content/commands";
import { type Channels } from "../ipc/contract";
import { type SaveAction, type UnsavedContent } from "../workspace/unsaved";

export type AppInfo = {
    version: string;
    electron: string;
    chromium: string;
    node: string;
    v8: string;
    os: { type: string; arch: string; version: string };
};
export type AppQueries = {
    getInfo(): Promise<AppInfo>;
    hasChromiumLicense(): Promise<boolean>;
    openChromiumLicense(): Promise<void>;
    savePrompt(id: string): Promise<boolean>;
    saveCopy(content: UnsavedContent): Promise<{ text: string; json: string } | null>;
};
export const appQueryChannels = {
    getInfo: "app:get-info",
    hasChromiumLicense: "app:has-chromium-license",
    openChromiumLicense: "app:open-chromium-license",
    savePrompt: "app:save-prompt",
    saveCopy: "app:save-copy"
} as const satisfies Channels<AppQueries>;

export type AppCommands = {
    onSpelling(listener: (word: string, suggestions: string[]) => void): () => void;
    addToDictionary(word: string): void;
    openDevTools(): void;
    toggleFullscreen(): void;
    quit(): void;
    onCommand(listener: (id: Command) => void): () => void;
    setFrameColors(color: string, symbolColor: string): void;
    editorStarted(): void;
    beforeQuit(check: (action: SaveAction, id: string) => Promise<boolean> | boolean, release: (id: string) => void): () => void;
};
export type AppMessages = Omit<AppCommands, "beforeQuit" | "onCommand" | "onSpelling"> & {
    beforeQuitResult(id: string, blocked: boolean): void;
};
export const appChannels = {
    addToDictionary: "app:add-to-dictionary",
    openDevTools: "app:open-devtools",
    toggleFullscreen: "app:toggle-fullscreen",
    quit: "app:quit",
    setFrameColors: "app:set-frame-colors",
    editorStarted: "app:editor-started",
    beforeQuitResult: "app:before-quit-result"
} as const satisfies Record<keyof AppMessages, string>;
export const spelling = "app:spelling";
export const nativeCommand = "app:native-command";
export const beforeQuit = "app:before-quit";
export const saveReleased = "app:save-released";