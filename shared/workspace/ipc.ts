import { type SavedTabs } from "../workspace/SavedTabs";
import { type WorkspaceNavigation } from "../settings/workspace";
import { type SavedView } from "./table";
import { type Channels } from "../ipc/contract";

export type WorkspaceAPI = {
    listSavedViews(): Promise<SavedView[]>;
    createSavedView(view: Pick<SavedView, "name" | "source" | "query" | "columns">): Promise<SavedView>;
    renameSavedView(id: SavedView["id"], name: string): Promise<SavedView>;
    updateSavedView(id: SavedView["id"], config: Partial<Pick<SavedView, "query" | "columns">>): Promise<SavedView>;
    copySavedView(id: SavedView["id"], name: string): Promise<SavedView>;
    deleteSavedView(id: SavedView["id"]): Promise<void>;
    pinSavedView(id: SavedView["id"], pinned: boolean): Promise<SavedView>;
    onSavedViewsChanged(listener: (views: SavedView[]) => void): () => void;
    showFolder(): Promise<void>;
    loadTabs(): Promise<unknown>;
    loadNavigation(): Promise<WorkspaceNavigation>;
    saveTabs(value: SavedTabs, navigation?: WorkspaceNavigation): Promise<void>;
};

export const workspaceChannels = {
    listSavedViews: "workspace:list-saved-views",
    createSavedView: "workspace:create-saved-view",
    renameSavedView: "workspace:rename-saved-view",
    updateSavedView: "workspace:update-saved-view",
    copySavedView: "workspace:copy-saved-view",
    deleteSavedView: "workspace:delete-saved-view",
    pinSavedView: "workspace:pin-saved-view",
    showFolder: "workspace:show-folder",
    loadTabs: "workspace:load-tabs",
    loadNavigation: "workspace:load-navigation",
    saveTabs: "workspace:save-tabs"
} as const satisfies Channels<WorkspaceAPI>;
export const savedViewsChanged = "workspace:saved-views-changed";