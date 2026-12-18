import { randomUUID } from "node:crypto";
import { type SavedView } from "../shared/workspace/table";
import { decodeSavedView } from "./workspace/savedViewValidation";
import { LabloomError } from "../shared/failure";
import { defaultExpandedGroups, recentPageLimit, normalizeKeywords, type RecentPage, type WorkspaceNavigation, type WorkspaceSettings, type WorkspaceSettingsPatch } from "../shared/settings/workspace";
import * as workspace from "./workspaceState";
import * as data from "./knowledge/records";
import * as commit from "./knowledge/commit";
import { record, validUUID } from "../shared/attrs/values";
import { type SavedTabs } from "../shared/workspace/SavedTabs";

function checkStoredLayout(value: unknown): void {
    if (!record(value) || !Array.isArray(value.groups) || !record(value.layout) || typeof value.focusedGroupId !== "string") throw new LabloomError({ kind: "tabs-invalid-layout" });
}
let settings: WorkspaceSettings | undefined;
const savedViewListeners = new Set<(views: SavedView[]) => void>();

function recentPages(value: unknown): RecentPage[] {
    if (!Array.isArray(value)) return [];
    const latest = new Map<string, number>();
    for (const entry of value) {
        if (record(entry) && validUUID(entry.id) && typeof entry.openedAt === "number" && Number.isSafeInteger(entry.openedAt) && entry.openedAt >= 0 && Number.isFinite(new Date(entry.openedAt).getTime())) {
            latest.set(entry.id, Math.max(entry.openedAt, latest.get(entry.id) ?? 0));
        }
    }
    return [...latest].sort((a, b) => b[1] - a[1]).slice(0, recentPageLimit).map(([id, openedAt]) => ({ id, openedAt }));
}

function decode(value: unknown): WorkspaceSettings {
    const result: WorkspaceSettings = { tabs: null, feedKeywords: [] };
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        console.warn("Invalid workspace settings; using defaults");
        return result;
    }
    const input = value as Record<string, unknown>;
    if (input.tabs !== undefined && input.tabs !== null) {
        try {
            checkStoredLayout(input.tabs);
            result.tabs = input.tabs;
        }
        catch (error) {
            console.warn("Invalid workspace tab layout; using defaults", error);
        }
    }
    if (Array.isArray(input.expandedGroups) && input.expandedGroups.every(key => typeof key === "string")) result.expandedGroups = [...new Set<string>(input.expandedGroups)];
    if (input.recentPages !== undefined) result.recentPages = recentPages(input.recentPages);
    const keywords = input.feedKeywords;
    if (keywords !== undefined) {
        try {
            result.feedKeywords = normalizeKeywords(keywords);
        }
        catch (error) {
            console.warn("Invalid workspace feed keywords; using defaults", error);
        }
    }
    if (Array.isArray(input.savedViews)) {
        const views: SavedView[] = [], ids = new Set<string>(), names = new Set<string>();
        for (const [index, entry] of input.savedViews.entries()) {
            const view = decodeSavedView(entry);
            const name = view && viewNameKey(view);
            if (!view || !name || ids.has(view.id) || names.has(name)) {
                console.warn("Invalid saved view; skipping entry", index);
                continue;
            }
            ids.add(view.id);
            names.add(name);
            views.push(view);
        }
        result.savedViews = views;
    }
    else if (input.savedViews !== undefined) console.warn("Invalid saved views; using defaults");
    return result;
}
function read(): WorkspaceSettings {
    const text = data.statement("SELECT settings FROM workspace_meta").pluck().get() as string;
    try {
        return decode(JSON.parse(text));
    }
    catch (error) {
        console.warn("Invalid workspace settings JSON; using defaults", error);
        return { tabs: null, feedKeywords: [] };
    }
}
export function initialize(): void {
    workspace.requireWorkspace();
    settings = read();
}
export function release(): void {
    settings = undefined;
}
export function get(): WorkspaceSettings {
    workspace.requireWorkspace();
    if (!settings) throw new LabloomError({ kind: "workspace-not-ready" });
    return structuredClone(settings);
}
export function update(patch: WorkspaceSettingsPatch): WorkspaceSettings {
    workspace.requireWorkspace();
    if (!patch || typeof patch !== "object" || Array.isArray(patch) || Object.keys(patch).some(key => !["tabs", "feedKeywords", "expandedGroups", "recentPages"].includes(key))) throw new LabloomError({ kind: "invalid-argument" });
    if (Object.hasOwn(patch, "tabs") && patch.tabs !== null) checkStoredLayout(patch.tabs);
    const keywords = Object.hasOwn(patch, "feedKeywords") ? normalizeKeywords(patch.feedKeywords) : undefined;
    return commit.run({ history: false, updateModified: false, feed: keywords !== undefined }, context => {
        const next: WorkspaceSettings = { ...read(), ...structuredClone(patch), ...(keywords ? { feedKeywords: keywords } : {}) };
        data.statement("UPDATE workspace_meta SET settings=?").run(JSON.stringify(next));
        context.after(() => {
            settings = next;
        });
        return structuredClone(next);
    });
}
export function loadTabs(): unknown {
    return get().tabs;
}
export function loadNavigation(): WorkspaceNavigation {
    const { expandedGroups = [...defaultExpandedGroups], recentPages = [] } = get();
    return { expandedGroups, recentPages };
}
export function saveTabs(value: SavedTabs, navigation?: WorkspaceNavigation): void {
    workspace.requireWorkspace();
    update(navigation ? { tabs: value, expandedGroups: [...new Set(navigation.expandedGroups)], recentPages: recentPages(navigation.recentPages) } : { tabs: value });
}

function viewNameKey(view: Pick<SavedView, "name" | "source">): string {
    return view.source + ":" + view.name.toLowerCase();
}

function validateView(view: SavedView, views: SavedView[]): SavedView {
    if (!view.name.trim()) throw new LabloomError({ kind: "saved-view-name-required" });
    const checked = decodeSavedView(view);
    if (!checked) throw new LabloomError({ kind: "invalid-argument" });
    if (views.some(other => other.id !== checked.id && viewNameKey(other) === viewNameKey(checked)))
        throw new LabloomError({ kind: "saved-view-name-duplicate" });
    return checked;
}

function savedViewIndex(views: SavedView[], id: SavedView["id"]): number {
    const index = views.findIndex(view => view.id === id);
    if (index < 0) throw new LabloomError({ kind: "saved-view-unavailable" });
    return index;
}

function writeSavedViews<T>(change: (views: SavedView[]) => T): T {
    return commit.run({ history: false, updateModified: false }, context => {
        const next = read(), views = next.savedViews ?? [];
        const result = change(views);
        next.savedViews = views;
        data.statement("UPDATE workspace_meta SET settings=?").run(JSON.stringify(next));
        context.after(() => {
            settings = next;
            for (const listener of savedViewListeners) listener(structuredClone(views));
        });
        return structuredClone(result);
    });
}

export function subscribeSavedViews(listener: (views: SavedView[]) => void): () => void {
    savedViewListeners.add(listener);
    return () => {
        savedViewListeners.delete(listener);
    };
}
export function listSavedViews(): SavedView[] {
    return get().savedViews ?? [];
}
export function createSavedView(input: Pick<SavedView, "name" | "source" | "query" | "columns">): SavedView {
    return writeSavedViews(views => {
        const view = validateView({ ...input, id: randomUUID(), pinned: false }, views);
        views.push(view);
        return view;
    });
}
function changeSavedView(id: SavedView["id"], patch: Partial<Pick<SavedView, "name" | "query" | "columns" | "pinned">>): SavedView {
    return writeSavedViews(views => {
        const index = savedViewIndex(views, id);
        const view = validateView({ ...views[index], ...patch }, views);
        views[index] = view;
        return view;
    });
}
export function renameSavedView(id: SavedView["id"], name: string): SavedView {
    return changeSavedView(id, { name });
}
export function updateSavedView(id: SavedView["id"], config: Partial<Pick<SavedView, "query" | "columns">>): SavedView {
    const { query, columns } = config;
    return changeSavedView(id, { ...(query ? { query } : {}), ...(columns ? { columns } : {}) });
}
export function copySavedView(id: SavedView["id"], name: string): SavedView {
    return writeSavedViews(views => {
        const view = validateView({ ...views[savedViewIndex(views, id)], id: randomUUID(), name, pinned: false }, views);
        views.push(view);
        return view;
    });
}
export function deleteSavedView(id: SavedView["id"]): void {
    writeSavedViews(views => {
        views.splice(savedViewIndex(views, id), 1);
    });
}
export function pinSavedView(id: SavedView["id"], pinned: boolean): SavedView {
    return changeSavedView(id, { pinned });
}