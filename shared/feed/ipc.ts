import { type FeedQuery, type FeedSourceInput, type FeedSourceAction, type FeedState, type FeedItem, type FeedItemDetail, type FeedImport, type FeedDownload } from "../types/feed";
import { type PaperCandidate, type PaperImport } from "../papers/import";
import { type Channels } from "../ipc/contract";

export type FeedAPI = {
    getState(query: FeedQuery, around?: string): Promise<FeedState>;
    getRows(ids: string[]): Promise<FeedItem[]>;
    getItem(id: string): Promise<FeedItemDetail>;
    resolveSource(input: FeedSourceInput): Promise<string | null>;
    saveSource(resolution: string): Promise<string>;
    discardSource(resolution: string): Promise<void>;
    setSourceStatus(id: string, action: FeedSourceAction, revision?: number): Promise<void>;
    refresh(sourceId?: string): Promise<void>;
    setRead(id: string, isRead: boolean): Promise<void>;
    markAllRead(sourceId?: string): Promise<number>;
    setPosition(id: string, progress: number): Promise<void>;
    setKeywords(keywords: string[]): Promise<string[]>;
    preparePaperImport(id: string, replace?: boolean): Promise<{ pageId: string } | { candidate: PaperCandidate }>;
    importItem(id: string, replace?: boolean, input?: PaperImport): Promise<FeedImport>;
    fetchPDF(id: string): Promise<FeedDownload | null>;
    openItem(id: string): Promise<void>;
    onChanged(listener: () => void): () => void;
};

export const feedChannels = {
    getState: "feed:get-state",
    getRows: "feed:get-rows",
    getItem: "feed:get-item",
    resolveSource: "feed:resolve-source",
    saveSource: "feed:save-source",
    discardSource: "feed:discard-source",
    setSourceStatus: "feed:set-source-status",
    refresh: "feed:refresh",
    setRead: "feed:set-read",
    markAllRead: "feed:mark-all-read",
    setPosition: "feed:set-position",
    setKeywords: "feed:set-keywords",
    preparePaperImport: "feed:prepare-paper-import",
    importItem: "feed:import-item",
    fetchPDF: "feed:fetch-pdf",
    openItem: "feed:open-item"
} as const satisfies Channels<FeedAPI>;
export const feedChanged = "feed:changed";