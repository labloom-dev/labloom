import { type ContentBlockKind, type PageKind } from "../../../shared/types/content";
import { type BlockView } from "../../../shared/workspace/viewBlock";
import { type IconName } from "../utils/Icon.svelte";
const kindIcons: Record<PageKind, IconName> = { editable: "edit", paper: "book", annotation: "edit", feed: "rss" };
export function pageIcon(kind: PageKind, series = false): IconName {
    return kind === "editable" && series ? "repeat" : kindIcons[kind];
}
export const blockIcons: Record<ContentBlockKind, IconName> = {
    title: "edit", paragraph: "paragraph", heading_1: "heading-1", heading_2: "heading-2", heading_3: "heading-3",
    unordered_list: "list-unordered", ordered_list: "list-ordered", blockquote: "quote", callout: "note",
    code: "code-block", formula: "math-formula", table: "table", hr: "horizontal-rule", blocked_reference: "link-external", view: "table",
    image: "file-media", video: "play-circle", file: "file"
};

export const viewBlockIcons = { table: "layout", board: "project", calendar: "calendar" } as const satisfies Record<BlockView["type"], IconName>;