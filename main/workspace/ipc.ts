import { shell, type BrowserWindow } from "electron";
import { stat } from "node:fs/promises";
import { LabloomError } from "../../shared/failure";
import * as settings from "../settings/store";
import { root } from "../workspaceState";
import typia from "typia";
import { savedViewsChanged, workspaceChannels, type WorkspaceAPI } from "../../shared/workspace/ipc";
import { invalid, register, route, type Routes } from "../ipc";
import * as workspace from "../workspaceSettings";

type Args<Key extends keyof typeof workspaceChannels> = Parameters<WorkspaceAPI[Key]>;

const routes = {
    listSavedViews: route(typia.createAssert<Args<"listSavedViews">>(invalid), workspace.listSavedViews),
    createSavedView: route(typia.createAssert<Args<"createSavedView">>(invalid), workspace.createSavedView),
    renameSavedView: route(typia.createAssert<Args<"renameSavedView">>(invalid), workspace.renameSavedView),
    updateSavedView: route(typia.createAssert<Args<"updateSavedView">>(invalid), workspace.updateSavedView),
    copySavedView: route(typia.createAssert<Args<"copySavedView">>(invalid), workspace.copySavedView),
    deleteSavedView: route(typia.createAssert<Args<"deleteSavedView">>(invalid), workspace.deleteSavedView),
    pinSavedView: route(typia.createAssert<Args<"pinSavedView">>(invalid), workspace.pinSavedView),
    showFolder: route(typia.createAssert<Args<"showFolder">>(invalid), async () => {
        const path = root();
        const info = await stat(path).catch(error => {
            if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
        });
        if (!info?.isDirectory()) throw new LabloomError({ kind: "workspace-folder-missing", path });
        const error = await shell.openPath(path);
        if (error) throw new LabloomError({ kind: "workspace-open-folder-failed", diagnostic: error });
    }),
    loadTabs: route(typia.createAssert<Args<"loadTabs">>(invalid), () => settings.get().settings.startup.restoreTabs ? workspace.loadTabs() : null),
    loadNavigation: route(typia.createAssert<Args<"loadNavigation">>(invalid), workspace.loadNavigation),
    saveTabs: route(typia.createAssert<Args<"saveTabs">>(invalid), workspace.saveTabs)
} satisfies Routes<WorkspaceAPI>;
export function registerWorkspaceIPCs(window: BrowserWindow): void {
    const contents = window.webContents;
    register(contents, workspaceChannels, routes);
    const unsubscribe = workspace.subscribeSavedViews(views => {
        if (!contents.isDestroyed()) contents.send(savedViewsChanged, views);
    });
    contents.once("destroyed", unsubscribe);
}