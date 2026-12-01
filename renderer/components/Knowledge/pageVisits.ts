import * as activity from "../Tab/activity.svelte";
import { type TabView } from "../Tab/visits";
import { SessionViews } from "./sessionViews";

const groups = new Map<string, { views: SessionViews; release: () => void }>();
export function registerPageView(tabId: string, view: TabView): (() => void) & { refresh(): void } {
    let group = groups.get(tabId);
    const views = group?.views ?? new SessionViews();
    const remove = views.add(view);
    if (group) activity.refreshView(tabId);
    else {
        group = { views, release: activity.registerView(tabId, views) };
        groups.set(tabId, group);
    }
    return Object.assign(() => {
        remove();
        if (!views.getSize()) {
            group.release();
            groups.delete(tabId);
        }
    }, { refresh() {
        views.invalidate(view);
        activity.refreshView(tabId);
    } });
}
export function registerList(tabId: string, changed: TabView["changed"], read: TabView["read"]): () => void {
    return activity.registerView(tabId, { changed, read });
}