import { type AppAPI } from "../shared/app";
import { type BridgeAPI } from "../shared/ipc/bridge";
import { type ShortcutPlatform } from "../shared/app/platform";

declare global {
    interface Window {
        spellingSuggestions(word: string): string[] | null;
        getPathForFile(file: File): string;
        api: AppAPI;
        bridge: BridgeAPI<AppAPI>;
        labloomPlatform?: ShortcutPlatform;
    }
}