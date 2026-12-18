import { basename, dirname } from "node:path";
import { LabloomError, toFailureInfo } from "../../shared/failure";
import { childWorkspacePath } from "../storage/workspace";
import { app, dialog, type BrowserWindow } from "electron";
import { type RecentWorkspaceRef, type StartupState, type WorkspaceAction } from "../../shared/types/startup";
import * as startup from "../startup/startup";
import { t } from "./i18n";
import { refreshApplicationMenu } from "./menu";
import * as lifecycle from "../lifecycle";
import { retireRendererDocument } from "../ipc";
import { createBackup } from "../workspace/createBackup";
import { continueRestore, startTransfer, transferRunning, waitForBackup, restoring } from "../workspace/transfers";
import { inspectBackup, looksLikeBackup, prepareBackup, type BackupParser } from "../workspace/restoreBackup";
import { formatWorkspaceTime } from "../workspace/formatTime";
import { copyRecovery, waitForRecovery } from "../workspace/recovery";
import { activeFault } from "../workspaceState";
import { type RecoveryReport } from "../../shared/workspace/recovery";

export async function selectPDF(window: BrowserWindow): Promise<string[]> {
    const result = await dialog.showOpenDialog(window, { properties: ["openFile", "multiSelections"], filters: [{ name: t("dialog.pdfFilter"), extensions: ["pdf"] }] });
    return result.canceled ? [] : result.filePaths;
}
export function retryWorkspace(): StartupState {
    if (!lifecycle.canSwitch()) return startup.state;
    startup.beginWorkspaceOperation();
    return startup.retry();
}

function reloadWorkspace(window: BrowserWindow): Promise<void> {
    const contents = window.webContents;
    if (contents.isDestroyed()) return Promise.resolve();
    return new Promise(resolve => {
        function finish(): void {
            contents.removeListener("did-finish-load", finish);
            contents.removeListener("did-fail-load", failed);
            contents.removeListener("destroyed", finish);
            resolve();
        }
        function failed(_event: unknown, _code: number, _description: string, _url: string, mainFrame: boolean): void {
            if (mainFrame) finish();
        }
        contents.once("did-finish-load", finish);
        contents.on("did-fail-load", failed);
        contents.once("destroyed", finish);
        contents.reload();
    });
}

function withSavedWorkspace(
    window: BrowserWindow, action: "switch" | "close",
    run: (hooks: Parameters<typeof startup.change>[2]) => Promise<StartupState>
): Promise<StartupState> {
    let save: ReturnType<typeof lifecycle.requestSave> | undefined;
    return run({
        save: async () => {
            const backup = waitForBackup(window, action);
            if (backup && !await backup) return true;
            save = lifecycle.requestSave(action);
            if (await save.result) return true;
            await waitForRecovery();
            return false;
        },
        isolate: () => retireRendererDocument(window.webContents),
        reload: () => {
            refreshApplicationMenu();
            return reloadWorkspace(window);
        }
    }).finally(() => save?.release());
}

function changeWorkspace(window: BrowserWindow, path: string, action: WorkspaceAction, expectedId?: string): Promise<StartupState> {
    return withSavedWorkspace(window, "switch", hooks => startup.change(path, action, hooks, expectedId));
}

export function createLocation(): string {
    const recent = startup.state.recentWorkspaces[0];
    return recent ? dirname(recent.path) : app.getPath("documents");
}

export async function browseCreateLocation(window: BrowserWindow, parent: string): Promise<string | null> {
    if (startup.state.status === "ready" || !lifecycle.canSwitch()) return null;
    return lifecycle.runSwitch(async () => {
        const result = await dialog.showOpenDialog(window, {
            title: t("startup.createLocation"), defaultPath: parent || createLocation(),
            properties: ["openDirectory"]
        });
        return result.canceled ? null : result.filePaths[0] ?? null;
    });
}

export function previewCreateWorkspace(parent: string, name: string): string | null {
    return childWorkspacePath(parent, name);
}

export async function createWorkspace(parent: string, name: string): Promise<StartupState> {
    if (startup.state.status === "ready") throw new LabloomError({ kind: "workspace-create-active" });
    if (!lifecycle.canSwitch()) return startup.state;
    return lifecycle.runSwitch(async () => {
        const result = await startup.create(parent, name);
        refreshApplicationMenu();
        return result;
    });
}

export async function closeWorkspace(window: BrowserWindow): Promise<StartupState> {
    if (startup.state.status !== "ready") return startup.state;
    const restore = restoring();
    if (restore) await (lifecycle.waitForSwitch() ?? restore);
    if (window.isDestroyed() || !lifecycle.canSwitch()) return startup.state;
    return lifecycle.runSwitch(() => withSavedWorkspace(window, "close", startup.returnToStartup));
}

export async function chooseWorkspace(window: BrowserWindow, action: WorkspaceAction, parser: BackupParser): Promise<StartupState> {
    if (action === "create") throw new LabloomError({ kind: "workspace-create-active" });
    if (!lifecycle.canSwitch() || startup.state.status === "needs-workspace" && !startup.state.canChoose) return startup.state;
    startup.beginWorkspaceOperation();
    return lifecycle.runSwitch(async () => {
        const result = await dialog.showOpenDialog(window, {
            title: t("startup.openTitle"),
            buttonLabel: t("startup.open"),
            defaultPath: startup.state.recentWorkspaces[0]?.path,
            properties: ["openDirectory", "createDirectory"]
        });
        if (result.canceled || !result.filePaths[0] || window.isDestroyed()) return startup.state;
        if (await looksLikeBackup(result.filePaths[0])) return restoreBackup(window, result.filePaths[0], parser);
        return changeWorkspace(window, result.filePaths[0], action);
    });
}

export async function openRecent(window: BrowserWindow, ref: RecentWorkspaceRef): Promise<StartupState> {
    if (!lifecycle.canSwitch()) return startup.state;
    startup.beginWorkspaceOperation();
    const item = startup.recent(ref);
    if (!item) return startup.state;
    return lifecycle.runSwitch(() => changeWorkspace(window, item.path, "open", item.id));
}

export function removeRecent(ref: RecentWorkspaceRef): Promise<StartupState> {
    return lifecycle.canSwitch() ? startup.removeRecent(ref) : Promise.resolve(startup.state);
}

export async function backupWorkspace(window: BrowserWindow): Promise<void> {
    if (startup.state.status !== "ready" || !lifecycle.canSwitch() || transferRunning() || activeFault()) return;
    startup.beginWorkspaceOperation();
    const queued = await lifecycle.runSwitch(async () => {
        const save = lifecycle.requestSave("backup");
        const blocked = await save.result.finally(() => save.release());
        if (blocked) return;
        const result = await dialog.showOpenDialog(window, {
            title: t("backup.chooseLocation"), properties: ["openDirectory", "createDirectory"]
        });
        if (result.canceled || !result.filePaths[0] || window.isDestroyed()) return;
        return { done: startTransfer(window, "backup", basename(result.filePaths[0]), (signal, report, writing) =>
            createBackup(result.filePaths[0], { appVersion: app.getVersion(), signal, report, writing })) };
    });
    await queued?.done;
}

async function restoreBackup(window: BrowserWindow, path: string, parser: BackupParser): Promise<StartupState> {
    const backup = waitForBackup(window, "switch");
    if (backup && !await backup) return startup.state;
    await startTransfer(window, "restore", basename(path), async (signal, report, writing) => {
        report({ stage: "verify" });
        const source = await inspectBackup(path, parser, signal);
        const current = startup.state.status === "ready" ? startup.state.workspace : undefined;
        while (await continueRestore(signal, "choosing")) {
            const target = await dialog.showOpenDialog(window, { title: t("backup.chooseRestoreLocation"), properties: ["openDirectory", "createDirectory"] });
            if (target.canceled || !target.filePaths[0] || !await continueRestore(signal, "preparing")) return;
            try {
                const ready = await prepareBackup(source, target.filePaths[0], { signal, report, writing, currentPath: current?.path });
                if (!await continueRestore(signal, "preparing")) return ready.path;
                const { manifest } = source;
                const date = formatWorkspaceTime(Date.parse(manifest.createdAt));
                const lines = [t("backup.created", { date }), t("backup.counts", ready), ready.path];
                if (current) lines.push(t("backup.switchFrom", { name: current.name, path: current.path }));
                const answer = await dialog.showMessageBox(window, {
                    type: "question", message: manifest.workspace.name, detail: lines.join("\n"),
                    buttons: [t("dialog.cancel"), t("startup.open")], defaultId: 1, cancelId: 0, signal
                }).catch(error => {
                    if (signal.aborted) return { response: 0 };
                    throw error;
                });
                if (answer.response !== 1 || !await continueRestore(signal, "switching")) return ready.path;
                const state = await changeWorkspace(window, ready.path, "open", manifest.workspace.id);
                if (state.status === "ready" && state.workspace.path === ready.path) return;
                return ready.path;
            }
            catch (error) {
                if (toFailureInfo(error).kind !== "workspace-folder-not-empty") throw error;
                if (!await continueRestore(signal, "choosing")) return;
                const answer = await dialog.showMessageBox(window, {
                    type: "warning", message: t("failure.workspace-folder-not-empty"),
                    buttons: [t("dialog.cancel"), t("backup.chooseAnother")], defaultId: 1, cancelId: 0
                });
                if (answer.response !== 1) return;
            }
        }
        return undefined;
    });
    return startup.state;
}

export async function openBackup(window: BrowserWindow, parser: BackupParser): Promise<StartupState> {
    if (!lifecycle.canSwitch() || startup.state.status === "needs-workspace" && !startup.state.canChoose) return startup.state;
    startup.beginWorkspaceOperation();
    return lifecycle.runSwitch(async () => {
        const source = await dialog.showOpenDialog(window, { title: t("command.openBackup"), properties: ["openDirectory"] });
        if (source.canceled || !source.filePaths[0] || window.isDestroyed()) return startup.state;
        return restoreBackup(window, source.filePaths[0], parser);
    });
}

export async function chooseRecoveryLocation(window: BrowserWindow): Promise<RecoveryReport | null> {
    if (!activeFault()) return null;
    const result = await dialog.showOpenDialog(window, { title: t("recovery.copy"), properties: ["openDirectory", "createDirectory"] });
    return result.canceled || !result.filePaths[0] ? null : copyRecovery(result.filePaths[0]);
}