import { tableShortcuts } from "../../../shared/content/commands";
import { shortcutText } from "../../keys";
import * as i18n from "../../i18n.svelte";
import { type HistorySource } from "../../../shared/history/ipc";
import { type UUIDString } from "../../../shared/types/UUIDString";
import { type PageSummary } from "../../../shared/types/content";
import { openPage } from "../layout/navigation";
import * as confirmation from "./confirmation.svelte";
import * as feedback from "./feedback.svelte";
import { write } from "./pageSessions";
import { purgePages } from "./purge";
import * as restorePages from "./restorePages.svelte";
import * as pagePackage from "./pagePackage.svelte";

export function duplicatePages(ids: string[], source: HistorySource): void {
    void feedback.perform(async () => {
        const copies = await write(() => window.api.pages.duplicate(ids as UUIDString[], source));
        if (copies.length === 1) openPage(copies[0], { currentGroup: true });
    });
}

type PageMenuAction = { id: string; label: string; shortcut?: string; disabled?: boolean; run: () => void };

export function pageMenu(page: Pick<PageSummary, "id" | "attributes" | "kind">, source: HistorySource, ids = [page.id], currentGroup = false,
    allEditable = ids.length === 1, exportable = pagePackage.supportsPagePackage(page)): PageMenuAction[] {
    const run = (action: () => Promise<unknown>): void => {
        void feedback.perform(async () => {
            await write(action);
        });
    };
    const exportPackage = { id: "exportPackage", label: i18n.t("command.exportPagePackage"), disabled: !exportable,
        run: () => {
            if (exportable) void feedback.perform(() => pagePackage.choosePagePackage(ids));
        } };
    if (page.attributes.deleted) return [
        { id: "restore", label: i18n.t("pageAction.restore"), run: () => void feedback.perform(async () => {
            await restorePages.restorePages(ids, source);
        }) },
        { id: "purge", label: i18n.t("pageAction.purge"), run: () => run(() => purgePages(ids)) },
        exportPackage
    ];
    return [
        { id: "open", label: i18n.t("pageAction.open"), shortcut: shortcutText(tableShortcuts.open), run: () => openPage(page.id, { currentGroup }) },
        { id: "openSide", label: i18n.t("pageAction.openSide"), shortcut: shortcutText(tableShortcuts.openSide), run: () => openPage(page.id, { otherGroup: true }) },
        ...(page.kind === "editable" && allEditable ? [{ id: "duplicate", label: i18n.t("pageAction.duplicate"), run: () => duplicatePages(ids, source) }] : []),
        exportPackage,
        { id: "pin", label: i18n.t(page.attributes.pinned ? "pageAction.unpin" : "pageAction.pin"), run: () => run(() => window.api.pages.commitEdit({ pageId: page.id, batch: 0, blocks: [], attributes: { pinned: !page.attributes.pinned } }, source)) },
        { id: "trash", label: i18n.t("pageAction.trash"), shortcut: shortcutText(tableShortcuts.trash), run: () => run(() => confirmation.confirmed(token => window.api.pages.trash(ids, source, token))) }
    ];
}