import { actionIcons } from "../utils/commandIcons";
import { type FeedScope } from "../../../shared/workspace/FeedParams";
import { type FeedSource, type FeedSourceAction } from "../../../shared/types/feed";
import * as i18n from "../../i18n.svelte";
import { type MenuItem } from "../base/Menu.svelte";

export function sourceMenu(scope: FeedScope, source: FeedSource | undefined, anyRefreshing: boolean, canRefresh: boolean, unread: number, actions: {
    refresh: (id?: string) => void;
    edit: (source: FeedSource, mode: "edit" | "schedule" | "resubscribe") => void;
    status: (source: FeedSource, action: FeedSourceAction) => void;
    markAll: (source?: FeedSource) => void;
}): MenuItem[] {
    if (scope === "all") return [
        { label: i18n.t("feed.refreshAll"), icon: actionIcons.refresh, disabled: anyRefreshing || !canRefresh, onselect: () => actions.refresh() },
        { label: i18n.t("feed.markAllRead"), icon: actionIcons.read, disabled: !unread, onselect: () => actions.markAll() }
    ];
    if (!source) return [];
    const schedule = { label: i18n.t("feed.schedule"), icon: "history" as const, onselect: () => actions.edit(source, "schedule") };
    if (source.status === "cancelled") return [
        { label: i18n.t("feed.resubscribe"), icon: actionIcons.restore, onselect: () => actions.edit(source, "resubscribe") },
        schedule
    ];
    const paused = source.status === "paused";
    return [
        { label: i18n.t("feed.refresh"), icon: actionIcons.refresh, disabled: paused || source.refreshing, onselect: () => actions.refresh(source.id) },
        { label: i18n.t("feed.editSource"), icon: actionIcons.rename, onselect: () => actions.edit(source, "edit") },
        schedule,
        { label: i18n.t(paused ? "feed.resume" : "feed.pause"), icon: paused ? "play-circle" : "debug-pause", onselect: () => actions.status(source, paused ? "resume" : "pause") },
        { label: i18n.t("feed.markAllRead"), icon: actionIcons.read, disabled: !source.unreadCount, onselect: () => actions.markAll(source) },
        { label: i18n.t("feed.cancel"), icon: actionIcons.detach, onselect: () => actions.status(source, "cancel") }
    ];
}