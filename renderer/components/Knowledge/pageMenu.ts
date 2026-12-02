import { tableShortcuts } from "../../../shared/content/commands";
import { shortcutText } from "../../keys";
import * as i18n from "../../i18n.svelte";
import { type HistorySource } from "../../../shared/history/ipc";
import { type PageSummary } from "../../../shared/types/content";
import { openPage } from "../layout/navigation";
import * as confirmation from "./confirmation.svelte";
import * as feedback from "./feedback.svelte";
import { write } from "./pageSessions";
import { purgePages } from "./purge";

export function pageMenu(page: Pick<PageSummary, "id" | "attributes">, source: HistorySource, ids = [page.id], currentGroup = false): { id: string; label: string; shortcut?: string; run: () => void }[] {
    const run = (action: () => Promise<unknown>): void => {
        void feedback.perform(async () => {
            await write(action);
        });
    };
    if (page.attributes.deleted) return [
        { id: "restore", label: i18n.t("pageAction.restore"), run: () => run(() => window.api.pages.restore(ids, source)) },
        { id: "purge", label: i18n.t("pageAction.purge"), run: () => run(() => purgePages(ids)) }
    ];
    return [
        { id: "open", label: i18n.t("pageAction.open"), shortcut: shortcutText(tableShortcuts.open), run: () => openPage(page.id, { currentGroup }) },
        { id: "openSide", label: i18n.t("pageAction.openSide"), shortcut: shortcutText(tableShortcuts.openSide), run: () => openPage(page.id, { otherGroup: true }) },
        { id: "pin", label: i18n.t(page.attributes.pinned ? "pageAction.unpin" : "pageAction.pin"), run: () => run(() => window.api.pages.commitEdit({ pageId: page.id, batch: 0, blocks: [], attributes: { pinned: !page.attributes.pinned } }, source)) },
        { id: "trash", label: i18n.t("pageAction.trash"), shortcut: shortcutText(tableShortcuts.trash), run: () => run(() => confirmation.confirmed(token => window.api.pages.trash(ids, source, token))) }
    ];
}