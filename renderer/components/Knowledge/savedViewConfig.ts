import { type ViewQuery } from "../../../shared/workspace/query";
import { defaultTable, type SavedView, type TableParams } from "../../../shared/workspace/table";

export type SavedViewConfig = Pick<SavedView, "query" | "columns">;
export type SavedViewPatch = { columns?: SavedView["columns"]; query?: Partial<ViewQuery> };

export function viewParameters(view: SavedView, previous: TableParams = defaultTable(view.source)): TableParams {
    const previousGroup = previous.query.group, group = view.query.group;
    const collapsed = previous.viewId === view.id && previousGroup && group && previousGroup.granularity === group.granularity &&
        JSON.stringify(previousGroup.field) === JSON.stringify(group.field) ? previousGroup.collapsed : [];
    return { ...previous, viewId: view.id, columns: view.columns,
        query: { ...view.query, ...(group ? { group: { ...group, collapsed } } : {}) } };
}

export function patchSavedView(view: SavedView, patch?: SavedViewPatch): SavedViewConfig {
    return { columns: patch?.columns ?? view.columns, query: { ...view.query, ...patch?.query } };
}