import { type BrowserWindow } from "electron";
import typia from "typia";
import { startupChannels, type StartupAPI } from "../../shared/startup/ipc";
import { invalid, register, route, type Routes } from "../ipc";
import * as startup from "./startup";
import * as dialogs from "../ui/fileDialogs";
import { cancelTransfer, showTransferFolder } from "../workspace/transfers";
import { type WorkspaceBackup } from "../../shared/workspace/backup";
import { recheckRecovery, recoveryNotice, submitUnsaved } from "../workspace/recovery";
import { restartApplication } from "../lifecycle";

type Args<Key extends keyof typeof startupChannels> = Parameters<StartupAPI[Key]>;
export const parseBackup = typia.createAssertEquals<WorkspaceBackup>(invalid);

export function registerStartupIPCs(window: BrowserWindow): void {
    const routes = {
        getState: route(typia.createAssert<Args<"getState">>(invalid), startup.readState),
        retry: route(typia.createAssert<Args<"retry">>(invalid), dialogs.retryWorkspace),
        chooseWorkspace: route(typia.createAssert<Args<"chooseWorkspace">>(invalid), action => dialogs.chooseWorkspace(window, action, parseBackup)),
        createLocation: route(typia.createAssert<Args<"createLocation">>(invalid), dialogs.createLocation),
        browseCreateLocation: route(typia.createAssert<Args<"browseCreateLocation">>(invalid), parent => dialogs.browseCreateLocation(window, parent)),
        previewCreateWorkspace: route(typia.createAssert<Args<"previewCreateWorkspace">>(invalid), dialogs.previewCreateWorkspace),
        createWorkspace: route(typia.createAssert<Args<"createWorkspace">>(invalid), dialogs.createWorkspace),
        closeWorkspace: route(typia.createAssert<Args<"closeWorkspace">>(invalid), () => dialogs.closeWorkspace(window)),
        openRecent: route(typia.createAssert<Args<"openRecent">>(invalid), item => dialogs.openRecent(window, item)),
        removeRecent: route(typia.createAssert<Args<"removeRecent">>(invalid), dialogs.removeRecent),
        openBackup: route(typia.createAssert<Args<"openBackup">>(invalid), () => dialogs.openBackup(window, parseBackup)),
        backup: route(typia.createAssert<Args<"backup">>(invalid), () => dialogs.backupWorkspace(window)),
        cancelTransfer: route(typia.createAssert<Args<"cancelTransfer">>(invalid), cancelTransfer),
        showTransferFolder: route(typia.createAssert<Args<"showTransferFolder">>(invalid), () => showTransferFolder(window)),
        getRecovery: route(typia.createAssert<Args<"getRecovery">>(invalid), recoveryNotice),
        submitRecovery: route(typia.createAssert<Args<"submitRecovery">>(invalid), submitUnsaved),
        copyRecovery: route(typia.createAssert<Args<"copyRecovery">>(invalid), () => dialogs.chooseRecoveryLocation(window)),
        recheckRecovery: route(typia.createAssert<Args<"recheckRecovery">>(invalid), recheckRecovery),
        restart: route(typia.createAssert<Args<"restart">>(invalid), restartApplication)
    } satisfies Routes<StartupAPI>;
    const contents = window.webContents;
    register(contents, startupChannels, routes);
}