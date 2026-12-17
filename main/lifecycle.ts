import { app, dialog, type BrowserWindow, type WebContents } from "electron";
import { randomUUID } from "node:crypto";
import { beforeQuit as beforeQuitChannel, saveReleased } from "../shared/app/ipc";
import { type SaveAction } from "../shared/workspace/unsaved";
import * as settings from "./settings/store";
import * as session from "./session";
import { t } from "./ui/i18n";
import { waitForBackup, waitForRestore } from "./workspace/transfers";
import { waitForRecovery } from "./workspace/recovery";

type Runtime = {
    app: Pick<typeof app, "on" | "removeListener" | "quit" | "relaunch">;
    dialog: Pick<typeof dialog, "showMessageBox">;
    platform: NodeJS.Platform;
};
type SaveRequest = { result: Promise<boolean>; release(): void };
type Pending = SaveRequest & { id: string; prompt(): boolean; reply(block: boolean): void; finish(block: boolean): void };
type Binding = {
    window: BrowserWindow;
    started: boolean;
    allowClose: boolean;
    pending: Pending | null;
};
let runtime: Runtime;
let binding: Binding | null = null;
let allowQuit = false, quitRequested = false;
let operation: Promise<void> | null = null;
let closeAfterSwitch = false;
let switchDone: Promise<void> | undefined;
let previousApp: Runtime["app"] | undefined;
export function initialize(options: Partial<Runtime> = {}): void {
    previousApp?.removeListener("before-quit", beforeQuit);
    binding?.pending?.release();
    binding = null;
    allowQuit = quitRequested = false;
    operation = null;
    closeAfterSwitch = false;
    switchDone = undefined;
    runtime = { app, dialog, platform: process.platform, ...options };
    previousApp = runtime.app;
    runtime.app.on("before-quit", beforeQuit);
}
function beforeQuit(event: { preventDefault(): void }): void {
    if (allowQuit) return;
    event.preventDefault();
    quitRequested = true;
    attempt();
}
function reveal(current: Binding | null): void {
    if (!current || current.window.isDestroyed()) return;
    if (current.window.isMinimized()) current.window.restore();
    current.window.show();
    current.window.focus();
    if (!current.window.webContents.isDestroyed()) current.window.webContents.focus();
}
export function requestSave(action: SaveAction): SaveRequest {
    const current = binding;
    const skip = (blocked: boolean): SaveRequest => ({ result: Promise.resolve(blocked), release: () => {} });
    if (!current || !current.started || !session.ready()) return skip(false);
    if (current.pending) return current.pending;
    const window = current.window, contents = window.webContents;
    if (contents.isDestroyed() || contents.isLoadingMainFrame()) return skip(true);
    const id = randomUUID();
    let resolve!: (blocked: boolean) => void;
    const result = new Promise<boolean>(finish => resolve = finish);
    let settled = false, timedOut = false;
    let nativePrompt: AbortController | undefined;
    const pending: Pending = {
        id, result,
        prompt() {
            if (settled || timedOut) return false;
            clearTimeout(timer);
            return true;
        },
        reply(block) {
            if (!timedOut) pending.finish(block);
        },
        finish(block) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (block) pending.release();
            resolve(block);
        },
        release() {
            if (current.pending !== pending) return;
            current.pending = null;
            clearTimeout(timer);
            nativePrompt?.abort();
            if (!settled) {
                settled = true;
                resolve(true);
            }
            if (!contents.isDestroyed()) {
                try {
                    contents.send(saveReleased, id);
                }
                catch (error) {
                    console.error(error);
                }
            }
        }
    };
    const timer = setTimeout(() => {
        timedOut = true;
        if (window.isDestroyed()) {
            pending.finish(true);
            return;
        }
        nativePrompt = new AbortController();
        void runtime.dialog.showMessageBox(window, {
            type: "warning", message: t("dialog.closeTimeout"),
            detail: action === "backup" ? t("unsaved.backupBlocked") : t("dialog.closeTimeoutDetail"),
            buttons: action === "backup" ? [t("dialog.stay")] : [t("dialog.stay"), t(action === "quit" ? "dialog.closeAnyway" : `unsaved.discard.${action}`)],
            defaultId: 0, cancelId: 0, signal: nativePrompt.signal
        }).then(({ response }) => pending.finish(response !== 1), error => {
            console.error(error);
            pending.finish(true);
        });
    }, 15000);
    current.pending = pending;
    try {
        contents.send(beforeQuitChannel, id, action);
    }
    catch (error) {
        console.error(error);
        pending.finish(true);
    }
    return pending;
}
export function restartApplication(): void {
    attempt("restart");
}
function attempt(action: "quit" | "restart" = "quit"): void {
    if (operation) return;
    const current = binding;
    const restore = action === "quit" ? waitForRestore(current?.window) : undefined;
    if (switchDone && !restore) {
        if (action === "quit") closeAfterSwitch = true;
        return;
    }
    if (restore) closeAfterSwitch = false;
    const transfer = restore ?? waitForBackup(current?.window, "quit");
    let save: SaveRequest | undefined;
    let closing = false;
    const check = (): Promise<boolean> => (save = requestSave(action)).result;
    const saved = transfer ? transfer.then(proceed => proceed ? check() : true) : check();
    operation = saved.then(async blocked => {
        if (blocked) {
            reveal(current);
            return;
        }
        if (current && !current.window.isDestroyed()) current.window.hide();
        await waitForRecovery();
        try {
            const saved = await settings.flush(settings.get().settingsRevision);
            if (!saved.success) console.error("Could not save settings before exit", saved.error);
        }
        catch (error) {
            console.error("Could not save settings before exit", error);
        }
        try {
            const quitting = action === "restart" || quitRequested || runtime.platform !== "darwin";
            if (quitting) {
                session.close();
                allowQuit = true;
                if (action === "restart") runtime.app.relaunch();
                runtime.app.quit();
                closing = true;
            }
            else if (current && !current.window.isDestroyed()) {
                current.allowClose = true;
                current.window.close();
                closing = true;
            }
        }
        catch (error) {
            allowQuit = false;
            if (current) current.allowClose = false;
            reveal(current);
            console.error("Could not prepare application exit", error);
        }
    }).catch(error => {
        reveal(current);
        console.error(error);
    }).finally(() => {
        if (!closing) save?.release();
        operation = null;
        quitRequested = false;
    });
}
export function canSwitch(): boolean {
    return !switchDone && !operation;
}

export function waitForSwitch(): Promise<void> | undefined {
    return switchDone;
}

export async function runSwitch<T>(action: () => Promise<T>): Promise<T> {
    const completion = Promise.withResolvers<void>();
    switchDone = completion.promise;
    try {
        return await action();
    }
    finally {
        switchDone = undefined;
        completion.resolve();
        if (closeAfterSwitch) {
            closeAfterSwitch = false;
            attempt();
        }
    }
}

export function editorStarted(contents: WebContents): void {
    if (binding?.window.webContents === contents) binding.started = true;
}
export function saveResult(contents: WebContents, id: string, blocked: boolean): void {
    if (binding?.window.webContents === contents && binding.pending?.id === id) binding.pending.reply(blocked);
}
export function savePrompt(contents: WebContents, id: string): boolean {
    return binding?.window.webContents === contents && binding.pending?.id === id && binding.pending.prompt();
}
export function registerWindowLifecycle(window: BrowserWindow): void {
    const current: Binding = { window, started: false, allowClose: false, pending: null };
    binding = current;
    const contents = window.webContents;
    contents.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
        if (mainFrame && !inPlace) {
            current.started = false;
            current.pending?.release();
        }
    });
    contents.on("render-process-gone", () => current.pending?.release());
    contents.once("destroyed", () => current.pending?.release());
    contents.on("will-prevent-unload", event => {
        if (current.allowClose || allowQuit) event.preventDefault();
    });
    window.on("close", event => {
        if (current.allowClose || allowQuit) return;
        event.preventDefault();
        attempt();
    });
    window.once("closed", () => {
        current.pending?.release();
        if (binding === current) binding = null;
    });
}