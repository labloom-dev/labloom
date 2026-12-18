import { actionIcons, commandIcons } from "../utils/commandIcons";
import * as keybindings from "../../keybindings.svelte";
import { type ViewParams } from "../../../shared/workspace/View";
import * as i18n from "../../i18n.svelte";
import * as tabs from "../Tab/api";
import * as activity from "../Tab/activity.svelte";
import { type TabID } from "../Tab/defs";
import { type HeaderActions } from "../Tab/views";
import { viewMenu } from "../Tab/viewMenu";
import * as feedback from "./feedback.svelte";
import * as sessions from "./pageSessions";
import { duplicatePages } from "./pageMenu";
import * as restorePages from "./restorePages.svelte";
import * as pagePackage from "./pagePackage.svelte";
import * as pageSession from "./pageSession.svelte";
import { bibliographyActions } from "./paperExport";
import { openDestination } from "../layout/navigation";

export function toggleProperties(id: TabID, params: ViewParams["page"]): void {
    const paper = sessions.mountedSession(id, params.page.id)?.state.page?.kind === "paper";
    tabs.setViewParams(id, { ...params, showProperties: !(params.showProperties ?? paper) });
}

export function toggleTrash(session: pageSession.PageSession): void {
    const page = session.state.page;
    if (!page) return;
    if (page.attributes.deleted) void feedback.perform(async () => {
        await restorePages.restorePages([page.id], session.source);
    });
    else void feedback.perform(() => session.action((token, writeId) => window.api.pages.trash([page.id], session.source, token, writeId)));
}

export function pageActions(shown: boolean, deleted: boolean | undefined, busy: boolean, toggle: () => void, trash: () => void): HeaderActions {
    return {
        buttons: [{ icon: commandIcons.toggleProperties, label: i18n.t("editor.properties"), shortcut: keybindings.commandShortcut("toggleProperties"), pressed: shown, onclick: toggle }],
        menu: deleted === undefined ? [] : [{ label: i18n.t(deleted ? "editor.restore" : "pageAction.trash"), icon: deleted ? actionIcons.restore : actionIcons.remove, disabled: busy, onselect: trash }]
    };
}

export function pageHeader(id: TabID, params: ViewParams["page"]): HeaderActions {
    const session = sessions.mountedSession(id, params.page.id), page = session?.state.page;
    const shown = params.showProperties ?? page?.kind === "paper", toggle = (): void => toggleProperties(id, params);
    const actions = pageActions(
        shown, page ? !!page.attributes.deleted : undefined, activity.readingTabs.has(id), toggle,
        () => {
            if (session) toggleTrash(session);
        }
    );
    if (session && page?.kind === "editable" && !page.attributes.deleted) {
        actions.menu.unshift({ label: i18n.t("pageAction.duplicate"), icon: actionIcons.duplicate, disabled: activity.readingTabs.has(id), onselect: () => duplicatePages([page.id], session.source) });
    }
    if (page) actions.menu.push({ label: i18n.t("command.exportPagePackage"), icon: commandIcons.exportPagePackage,
        disabled: activity.readingTabs.has(id) || !pagePackage.supportsPagePackage(page),
        onselect: () => void feedback.perform(() => pagePackage.choosePagePackage([page.id])) });
    const subscription = page?.kind === "feed" ? viewMenu(id) : [];
    if (subscription.length) actions.menu.push({ separator: true }, ...subscription);
    if (page?.kind === "editable") actions.menu.push({ separator: true }, ...bibliographyActions(() => ({ kind: "references", pageId: page.id })));
    return actions;
}

export function toggleTableProperties(id: TabID, params: ViewParams["library" | "trash"]): void {
    tabs.setViewParams(id, { ...params, showProperties: params.showProperties === false });
}
export function tableHeader(id: TabID, params: ViewParams["library" | "trash"], trash = false): HeaderActions {
    const commands = viewMenu(id);
    return {
        buttons: [{ icon: commandIcons.toggleProperties, label: i18n.t("editor.properties"), shortcut: keybindings.commandShortcut("toggleProperties"),
            pressed: params.showProperties !== false, onclick: () => toggleTableProperties(id, params) }],
        menu: trash ? [] : [
            ...commands, ...(commands.length ? [{ separator: true } as const] : []),
            { label: i18n.t("table.openTrash"), icon: commandIcons.trash, onselect: () => openDestination("trash") }
        ]
    };
}