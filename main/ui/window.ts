import { app, BrowserWindow, shell } from "electron";
import { join } from "node:path";
import icon from "../../resources/labloom-2x-trs.png?asset";
import { applyWindowSettings, windowScale } from "../settings/effects";
import { type LogFile } from "../logging";
import * as settings from "../settings/store";
import * as lifecycle from "../lifecycle";
import { registerIPCs } from "../register";
import { attach } from "./windowFrame";
import { hostPlatform } from "../../shared/app/hostPlatform";
import { ignoreNativeShortcut } from "../../shared/content/nativeMenu";
import { workspaceRecovery } from "../../shared/startup/ipc";
import { onRecovery } from "../workspace/recovery";

let mainWindowRef: BrowserWindow | undefined;
function openExternal(url: string): void {
    // Pages may only hand web links to the system browser, never file: or application protocols.
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(console.error);
}


export function createWindow(applicationLog: LogFile | null): void {
    const bounds = settings.get().settings.window;
    const { factor, titleHeight, minWidth, minHeight } = windowScale();
    const mainWindow = new BrowserWindow({
        ...(hostPlatform !== "mac" ? {
            titleBarOverlay: { height: titleHeight, ...(hostPlatform === "win" ? { color: "#00000000" } : {}) }
        } : {}),
        width: Math.max(minWidth, bounds.width),
        height: Math.max(minHeight, bounds.height),
        minWidth,
        minHeight,
        show: false,
        autoHideMenuBar: true,
        titleBarStyle: "hidden",
        icon,
        webPreferences: {
            zoomFactor: factor,
            preload: join(__dirname, "../preload/index.cjs"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    });
    // Account for Windows frame rounding before remembering normal window bounds.
    let width = bounds.width, height = bounds.height;
    for (let attempt = 0; attempt < 3; attempt++) {
        const actual = mainWindow.getBounds();
        if (actual.width === bounds.width && actual.height === bounds.height) break;
        width = Math.max(minWidth, width + bounds.width - actual.width);
        height = Math.max(minHeight, height + bounds.height - actual.height);
        mainWindow.setSize(width, height);
    }
    mainWindowRef = mainWindow;
    mainWindow.once("closed", () => {
        if (mainWindowRef === mainWindow) mainWindowRef = undefined;
    });
    const contents = mainWindow.webContents;
    const stopRecovery = onRecovery(value => {
        if (!contents.isDestroyed()) contents.send(workspaceRecovery, value);
    });
    mainWindow.once("closed", stopRecovery);

    contents.on("console-message", details => {
        applicationLog?.record(`renderer ${details.level} ${details.sourceId}:${details.lineNumber}`, details.message);
    });
    contents.on("render-process-gone", (_event, details) => applicationLog?.record("Renderer exited", details));
    const rememberWindow = attach(mainWindow);
    registerIPCs(mainWindow, rememberWindow);
    lifecycle.registerWindowLifecycle(mainWindow);
    if (bounds.maximized) mainWindow.maximize();

    applyWindowSettings(mainWindow);
    mainWindow.once("ready-to-show", () => mainWindow.show());

    contents.setWindowOpenHandler(({ url }) => {
        openExternal(url);
        return { action: "deny" };
    });
    contents.on("will-navigate", (event, url) => {
        if (url !== contents.getURL()) {
            event.preventDefault();
            openExternal(url);
        }
    });

    contents.on("before-input-event", (event, input) => {
        // Cocoa still registers menu equivalents when registerAccelerator is false.
        // The fixed text editing keys retain their native menu roles.
        if (hostPlatform === "mac") contents.setIgnoreMenuShortcuts(ignoreNativeShortcut(hostPlatform, input));
        if (input.type !== "keyDown" || input.isComposing) return;
        if (app.isPackaged && input.code === "KeyI" && input.control && input.shift) event.preventDefault();
    });

    // HMR support, do not remove
    if (!app.isPackaged && process.env["ELECTRON_RENDERER_URL"]) mainWindow.loadURL(process.env["ELECTRON_RENDERER_URL"]);
    else mainWindow.loadFile(join(__dirname, "../renderer/index.html"));
}


export function show(applicationLog: LogFile | null): BrowserWindow {
    if (!mainWindowRef || mainWindowRef.isDestroyed()) createWindow(applicationLog);
    const window = mainWindowRef!;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return window;
}