import { app, BrowserWindow, Menu, type MenuItemConstructorOptions } from "electron";
import { nativeCommand } from "../../shared/app/ipc";
import { hostPlatform } from "../../shared/app/hostPlatform";
import { zoomTarget } from "../../shared/content/commands";
import { resolveKeybindings } from "../../shared/content/keybindings";
import { nativeMenu, type NativeMenuItem } from "../../shared/content/nativeMenu";
import { createI18n, type Translate } from "../../shared/i18n";
import * as settings from "../settings/store";
import * as session from "../session";
import { sameWorkspacePath } from "../storage/workspace";
import { onRecovery, recoveryNotice } from "../workspace/recovery";

let refreshMenu: (() => void) | undefined;

export function refreshApplicationMenu(): void {
    refreshMenu?.();
}

function menuItem(item: NativeMenuItem): MenuItemConstructorOptions {
    const { command, submenu, ...options } = item;
    const zoom = settings.get().settings.appearance.zoom;
    const enabled = command === "zoomIn" || command === "zoomOut" || command === "resetZoom" ? zoomTarget(command, zoom) !== zoom
        : command === "closeWorkspace" ? session.ready()
            : command === "backupWorkspace" ? !recoveryNotice()
                : command !== "openRecentWorkspace" || session.ready() && settings.get().settings.recentWorkspaces.some(item => !sameWorkspacePath(item.path, session.getPath()));
    return {
        ...options, enabled, submenu: submenu?.map(menuItem),
        click: command ? (_item, window) => {
            const contents = (window instanceof BrowserWindow ? window : BrowserWindow.getFocusedWindow())?.webContents;
            if (contents && !contents.isDestroyed()) contents.send(nativeCommand, command);
        } : undefined
    };
}
export function initializeMenu(): void {
    if (hostPlatform !== "mac") {
        Menu.setApplicationMenu(null);
        return;
    }
    const i18n = createI18n("zh-CN");
    let previous = "";
    function update(snapshot: ReturnType<typeof settings.get>): void {
        const { appearance, keybindings } = snapshot.settings;
        const user = keybindings.mac;
        const signature = JSON.stringify([appearance.language, appearance.zoom, user, snapshot.settings.recentWorkspaces, session.ready(), !!recoveryNotice()]);
        if (previous === signature) return;
        previous = signature;
        const t: Translate = (key, options) => i18n.t(key, { ...options, lng: appearance.language });
        Menu.setApplicationMenu(Menu.buildFromTemplate(nativeMenu(hostPlatform, resolveKeybindings(hostPlatform, user), app.name, t).map(menuItem)));
    }
    refreshMenu = () => update(settings.get());
    refreshApplicationMenu();
    const unsubscribe = settings.subscribe(update);
    const stopRecovery = onRecovery(() => update(settings.get()));
    app.once("will-quit", () => {
        refreshMenu = undefined;
        unsubscribe();
    });
    app.once("will-quit", stopRecovery);
}