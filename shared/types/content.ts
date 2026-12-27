import { type CodeLanguage } from "../content/codeLanguages";
import { type MediaFile } from "../content/media";
import { type BlockView } from "../workspace/viewBlock";
import { type AttributeValue } from "./attributes";

export const pageKinds = ["editable", "paper", "annotation", "feed"] as const;
export type PageKind = typeof pageKinds[number];
export const bodylessPageKinds: readonly PageKind[] = ["feed", "paper"];
export const mediaKinds = ["image", "video", "file"] as const;
export type MediaKind = typeof mediaKinds[number];
export const blockKinds = ["title", "paragraph", "heading_1", "heading_2", "heading_3", "unordered_list", "ordered_list", "blockquote", "callout", "code", "formula", "table", "hr", "blocked_reference", "view", ...mediaKinds] as const;
export type ContentBlockKind = typeof blockKinds[number];
export type BlockMedia = ({ fileId: string } | { fileId: null; name: string }) & {
    width?: number;
    aspectRatio?: number;
    naturalWidth?: number;
};
export type Target = { kind: "page" | "block"; id: string };
export type LinkTarget = { kind: Target["kind"] | "file"; id: string };
export type InlineNode = { type: "text"; text: string; marks?: { type: string; attrs?: Record<string, AttributeValue> }[] }
    | { type: "hardBreak" }
    | { type: "formula"; attrs: { source: string } }
    | { type: "inlineReference"; attrs: { target: Target; label: string } };
export type RichNode = {
    type: string;
    text?: string;
    attrs?: Record<string, AttributeValue>;
    marks?: { type: string; attrs?: Record<string, AttributeValue> }[];
    content?: RichNode[];
};
// Omitted fields use the ordinary card: normal size, collapsed, without properties.
export type ReferenceDisplay = {
    size?: "compact" | "large";
    expanded?: true;
    properties?: true;
};
export type BlockPayload = {
    schemaVersion: 1;
    type: ContentBlockKind;
    inline: InlineNode[];
    collapsed?: boolean;
    language?: CodeLanguage;
    target?: Target | null;
    display?: ReferenceDisplay;
    referenceLabel?: string;
    table?: RichNode;
    media?: BlockMedia;
    view?: BlockView;
};
export type ContentBlock = {
    id: string;
    type: ContentBlockKind;
    payload: BlockPayload;
    children: string[];
};
export type PageSummary = {
    id: string;
    kind: PageKind;
    title: string;
    excerpt: string;
    attributes: Record<string, AttributeValue>;
};
export type RelatedPage = {
    id: string;
    title: string;
    kind: PageKind;
    status: "active" | "manual" | "unreachable";
    pinned: boolean;
};
export type PageMatch = ({
    field: "title";
}) | ({
    field: "body";
    snippet: string;
    blockId?: string;
}) | ({
    field: "attribute";
    id: string;
    name: string;
    snippet: string;
});
export type PageSearchResult = PageSummary & { match: PageMatch };
export type PageRecord = PageSummary & {
    titleBlockId: string;
    sharedUses?: Record<string, number>;
    children: string[];
    blocks: Record<string, ContentBlock>;
    mediaFiles?: Record<string, MediaFile>;
};
export type BlockListItem = {
    id: string;
    type: ContentBlockKind;
    text: string;
    depth: number;
};
export type PageBlockList = { title: string; rows: BlockListItem[] };
export type PageObjects = {
    page?: Pick<PageRecord, "attributes" | "children">;
    blocks: ContentBlock[];
    uses: Record<string, number>;
    mediaFiles?: Record<string, MediaFile>;
};
export type PageQuery = {
    ids?: string[];
    keyword?: string;
    kind?: PageKind | "";
    deleted?: boolean;
    pinned?: boolean;
    tags?: string[];
    untagged?: boolean;
    excludeKind?: PageKind;
    hasValue?: string;
    attributes?: Record<string, AttributeValue>;
    sort?: "modified" | "created" | "title";
    offset?: number;
    limit?: number;
};
export type PageList = { items: PageSummary[]; total: number };
export type EditCommit = {
    pageId: string;
    batch: number;
    blocks: ContentBlock[];
    pageChildren?: string[];
    attributes?: Record<string, AttributeValue>;
    detach?: string[];
    sync?: string[];
    linkedPapers?: { id: string; fileId: string }[];
    linkedPages?: { id: string; title: string; independent: boolean }[];
};
type Position = {
    pageId: string;
    containerId: string;
    index: number;
    blockId: string;
};
export type Placement = {
    position: Position;
    action: "insert" | "remove" | "clone" | "duplicate" | "move-up" | "move-down";
    blockId?: string;
};
export type BlockDeletion = { pageId: string } & ({ blockId: string } | { blockIds: string[] } | { placements: { containerId: string; children: string[]; indices: number[] }[] });
export type Changed = {
    pages: string[];
    blocks: string[];
    backlinks?: string[];
    highlightPages?: string[];
};
export type KnowledgeChange = Changed & {
    writeId?: string;
    titlePages?: string[];
    kinds?: Record<string, PageKind>;
    summaryPages?: string[];
    definition?: string;
    notices?: boolean;
    expiredReminders?: string[];
    purged?: string[];
    recycledPages?: string[];
    paperStates?: Record<string, "saved" | "recycled">;
};
type NamedPage = { id: string; title: string };
export type ChangePreview = {
    token: string;
    recycled: NamedPage[];
    direct: NamedPage[];
    selected?: string[];
    deletedBlocks: { id: string; excerpt: string; pages: number; positions: number; links: number }[];
    owners?: NamedPage[];
    sharedRemoval?: true;
    causes: string[];
};
export type CommitResult = {
    status: "saved";
    batch: number;
    changed: Changed;
    sharedUses?: Record<string, number>;
} | { status: "confirmation"; preview: ChangePreview };
type RestorePage = NamedPage & { kind: PageKind };
export type RestorePreview = {
    token: string;
    direct: (RestorePage & { independent: boolean })[];
    automatic: RestorePage[];
    optional: (RestorePage & { checked: boolean; independent: boolean })[];
    missing: string[];
};
export type RestoreOptions = { checked?: string[]; token?: string; previewOnly?: boolean; writeId?: string };
export type RestoreResult = Extract<CommitResult, { status: "saved" }> | { status: "confirmation"; preview: RestorePreview };
export type ResolvedTarget = {
    title: string;
    text: string;
    status: "ok" | "recycled" | "deleted";
    block?: ContentBlock;
    preview?: ContentBlock[];
    ownerId?: string;
    content?: Pick<PageRecord, "children" | "blocks" | "mediaFiles">;
    properties?: { values: Record<string, AttributeValue>; names: Record<string, string> };
};
export type Backlink = {
    sourceId: string;
    sourceBlockId?: string;
    pageKind: PageKind;
    series?: boolean;
    title: string;
    sourceKind: "reference" | "attribute";
    sourceFields?: string[];
    deleted: boolean;
};