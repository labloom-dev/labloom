import { type RepeatDate, type RepeatRule, type RepeatSettings } from "../content/repeat";
import { type HistorySource } from "../history/ipc";
import { type AttributeValue } from "../types/attributes";
import { type Backlink, type CommitResult, type RestoreOptions, type RestoreResult, type BlockDeletion, type ContentBlock, type EditCommit, type KnowledgeChange, type Placement, type ReferenceDisplay, type RelatedPage, type ResolvedTarget, type PageList, type PageQuery, type PageBlockList, type PageKind, type PageRecord, type PageObjects, type PageSearchResult, type Target } from "../types/content";
import { type PurgeResult } from "../types/knowledge";
import { type Channels } from "../ipc/contract";
import { type tags } from "typia";

import { type OverviewIndex, type OverviewPage, type OverviewQuery } from "../workspace/overview";
import { type CalendarLookup, type CalendarResult } from "../workspace/calendar";
import { type UUIDString } from "../types/UUIDString";
import { type TrashLookup, type ViewLookup, type ViewResult } from "../workspace/table";
import { type BoardMove } from "../workspace/viewBlock";

export type RepeatView = {
    version: string | null;
    rule: RepeatRule | null;
    seriesId: string | null;
    now: number;
    zone: string;
    weekStartsOn: 0 | 1;
    value: number | null;
    next: RepeatDate | null;
    previousAt: number | null;
    pendingId: string | null;
};
export type RepeatEdit = { settings: RepeatSettings; version: string | null; next?: number };

export type PagesAPI = {
    list(query?: PageQuery): Promise<PageList>;
    search(keyword: string, offset?: number, limit?: number, kind?: PageKind, pageId?: string): Promise<{ items: PageSearchResult[]; total: number }>;
    viewIndex(lookup: ViewLookup, initialColumns?: string[], visibleGroups?: number & tags.Type<"uint32">): Promise<ViewResult>;
    releaseView(session: UUIDString): Promise<void>;
    viewBlock(pageId: UUIDString, blockId: UUIDString): Promise<ContentBlock | null>;
    moveViewCards(input: BoardMove, confirmation?: string, writeId?: string): Promise<CommitResult>;
    trashIndex(lookup: TrashLookup, initialColumns?: string[]): Promise<ViewResult>;
    listUpdates(query: PageQuery, unchanged: string[], labelColumns?: string[], paperSummary?: boolean): Promise<PageList & { order: string[]; names?: Record<string, string> }>;
    overviewIndex(query: OverviewQuery): Promise<OverviewIndex>;
    overviewRows(ids: UUIDString[], date?: string): Promise<OverviewPage[]>;
    calendarIndex(lookup: CalendarLookup): Promise<CalendarResult>;
    get(id: string): Promise<PageRecord>;
    blockList(id: string): Promise<PageBlockList>;
    readObjects(pageId: string, ids: string[]): Promise<PageObjects>;
    syncBlocks(workspaceId: string, ids: string[] & tags.MinItems<1>): Promise<ContentBlock[] | null>;
    create(source: HistorySource, title?: string, initial?: Record<string, AttributeValue>, parentId?: string, kind?: PageKind,
        identity?: { id: UUIDString; writeId: UUIDString }): Promise<PageRecord>;
    repeatState(pageId: UUIDString, field: string): Promise<RepeatView>;
    saveRepeat(pageId: UUIDString, field: string, input: RepeatEdit, source: HistorySource): Promise<void>;
    stopRepeat(pageId: UUIDString, field: string, version: string, source: HistorySource): Promise<void>;
    duplicate(ids: UUIDString[] & tags.MinItems<1>, source: HistorySource): Promise<string[]>;
    rename(id: string, title: string, source: HistorySource, confirmation?: string): Promise<CommitResult>;
    commitEdit(input: EditCommit, source: HistorySource, confirmation?: string, writeId?: string): Promise<CommitResult>;
    deleteBlock(input: BlockDeletion, source: HistorySource, confirmation?: string, writeId?: string): Promise<CommitResult>;
    place(input: Placement, source: HistorySource, confirmation?: string, writeId?: string): Promise<CommitResult>;
    trash(ids: string[], source: HistorySource, confirmation?: string, writeId?: string): Promise<CommitResult>;
    restoreRelated(ids: string[], source: HistorySource, options?: RestoreOptions): Promise<RestoreResult>;
    restore(ids: string[], source: HistorySource, writeId?: string): Promise<CommitResult>;
    purge(ids: string[], confirmation?: string): Promise<PurgeResult>;
    emptyTrash(confirmation?: string): Promise<PurgeResult>;
    backlinks(id: string): Promise<Backlink[]>;
    relatedPages(id: UUIDString): Promise<RelatedPage[]>;
    resolve(target: Target, display?: ReferenceDisplay): Promise<ResolvedTarget | null>;
    processRepeats(workspaceId: UUIDString): Promise<void>;
    onRepeatsDue(listener: () => void): () => void;
    onChanged(listener: (change: KnowledgeChange) => void): () => void;
};

export const pagesChannels = {
    list: "pages:list",
    search: "pages:search",
    viewIndex: "pages:view-index",
    releaseView: "pages:release-view",
    viewBlock: "pages:view-block",
    moveViewCards: "pages:move-view-cards",
    trashIndex: "pages:trash-index",
    listUpdates: "pages:list-updates",
    overviewIndex: "pages:overview-index",
    overviewRows: "pages:overview-rows",
    calendarIndex: "pages:calendar-index",
    get: "pages:get",
    blockList: "pages:block-list",
    readObjects: "pages:read-objects",
    syncBlocks: "pages:sync-blocks",
    create: "pages:create",
    processRepeats: "pages:process-repeats",
    repeatState: "pages:repeat-state",
    saveRepeat: "pages:save-repeat",
    stopRepeat: "pages:stop-repeat",
    duplicate: "pages:duplicate",
    rename: "pages:rename",
    commitEdit: "pages:commit-edit",
    deleteBlock: "pages:delete-block",
    place: "pages:place",
    trash: "pages:trash",
    restoreRelated: "pages:restore-related",
    restore: "pages:restore",
    purge: "pages:purge",
    emptyTrash: "pages:empty-trash",
    backlinks: "pages:backlinks",
    relatedPages: "pages:related-pages",
    resolve: "pages:resolve"
} as const satisfies Channels<PagesAPI>;
export const pagesChanged = "pages:changed";
export const pageRepeatsDue = "pages:repeats-due";