import { app, BrowserWindow, net, powerMonitor, session as browserSession } from "electron";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import * as logging from "./logging";
import { developmentDataPath } from "./storage/app";
import * as startup from "./startup/startup";
import * as session from "./session";
import * as settingsEffects from "./settings/effects";
import * as lifecycle from "./lifecycle";
import { hostPlatform } from "../shared/app/hostPlatform";
import { initializeMenu } from "./ui/menu";
import * as windows from "./ui/window";
import * as scheduler from "./knowledge/scheduler";
import * as workspace from "./workspaceState";
import * as reminders from "./ui/reminders";
import { openReminderPage } from "../shared/timers/ipc";
import { registerAttachmentProtocol } from "./attachments/protocol";
import { initializeRecovery } from "./workspace/recovery";

// Set both paths before ready, so development also isolates Chromium state.
const dataPath = app.isPackaged
    ? app.getPath("userData")
    : developmentDataPath(app.getAppPath(), process.env["LABLOOM_PROFILE"]);
app.setPath("userData", dataPath);
if (!app.requestSingleInstanceLock()) app.exit(0);
else {
    registerAttachmentProtocol();
    const sessionPath = join(dataPath, "chromium");
    mkdirSync(sessionPath, { recursive: true });
    app.setPath("sessionData", sessionPath);
    const applicationLog = logging.createLog(join(dataPath, "logs"), "application");
    const restoreConsole = logging.captureConsole(applicationLog);
    applicationLog?.record("Environment", { version: app.getVersion(), platform: process.platform, arch: process.arch, versions: process.versions, dataPath });
    process.on("uncaughtExceptionMonitor", error => applicationLog?.record("Uncaught exception", error));
    process.once("exit", code => {
        restoreConsole();
        applicationLog?.close(`exit ${code}`);
    });
    startup.initialize(dataPath);
    initializeRecovery(dataPath, app.getVersion(), process.getSystemVersion());
    settingsEffects.initialize();
    lifecycle.initialize();
    session.configureNetwork((input, init) => net.fetch(input instanceof URL ? input.toString() : input, init));
    reminders.initialize(pageId => {
        const origin = workspace.requireWorkspace();
        const contents = windows.show(applicationLog).webContents;
        const send = (): void => {
            if (workspace.isCurrent(origin) && !contents.isDestroyed()) contents.send(openReminderPage, pageId);
        };
        if (contents.isLoadingMainFrame()) contents.once("did-finish-load", send);
        else send();
    });

    app.whenReady().then(() => {
        app.setAppUserModelId("dev.labloom.app");
        powerMonitor.on("resume", scheduler.resume);
        startup.restore();
        settingsEffects.initializeSpelling(browserSession.defaultSession);
        initializeMenu();
        windows.createWindow(applicationLog);
    });


    app.on("second-instance", () => {
        void app.whenReady().then(() => windows.show(applicationLog));
    });

    // If there are no open windows, create a new one on activation.
    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) windows.createWindow(applicationLog);
    });

    // Close the app when all windows are closed, except on macOS. There, it's common for applications and their menu bar to stay active until the user quits explicitly with Cmd + Q.
    app.on("window-all-closed", () => {
        if (hostPlatform !== "mac") app.quit();
    });
}