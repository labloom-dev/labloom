import { type Destination } from "../../../shared/content/commands";
import { type IconName } from "../utils/Icon.svelte";

export { type Destination };
export const destinationIcons = {
    overview: "home", feed: "rss", library: "library", papers: "book", calendar: "calendar", trash: "trash",
    settings: "settings-gear", keybindings: "keyboard", attributes: "settings-gear", about: "home", help: "book", licenses: "file-text"
} as const satisfies Record<Destination, IconName>;