import { dialog, shell, type BrowserWindow } from "electron";
import { LabloomError, toFailureInfo } from "../../shared/failure";
import { workspaceTransfer, type TransferProgress, type WorkspaceTransfer } from "../../shared/workspace/backup";
import { t } from "../ui/i18n";

type RestorePhase = "preparing" | "choosing" | "switching";
type Transfer = {
    kind: WorkspaceTransfer["kind"];
    controller: AbortController;
    done: Promise<void>;
    restorePhase?: RestorePhase;
    quitDecision?: Promise<boolean>;
    cleanupFailed?: boolean;
};
let active: Transfer | undefined;
let location: { window: BrowserWindow; path: string } | undefined;

export function transferRunning(): boolean {
    return active !== undefined;
}

export function cancelTransfer(): void {
    active?.controller.abort();
}
export function stopBackup(): Promise<void> | undefined {
    if (active?.kind !== "backup") return;
    active.controller.abort();
    return active.done;
}

export function startTransfer(window: BrowserWindow, kind: Transfer["kind"], action: (signal: AbortSignal, report: (progress: TransferProgress) => void) => Promise<string | undefined>): Promise<void> {
    if (active) return Promise.resolve();
    const controller = new AbortController();
    let lastStage: TransferProgress["stage"] | undefined, lastSent = 0;
    const publish = (result: WorkspaceTransfer | null): void => {
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send(workspaceTransfer, result);
    };
    location = undefined;
    const report = (progress: TransferProgress): void => {
        const now = Date.now();
        if (progress.stage === lastStage && progress.stage === "copy" && progress.bytes !== progress.total && now - lastSent < 80) return;
        lastStage = progress.stage;
        lastSent = now;
        publish({ kind, progress });
    };
    const done = Promise.resolve().then(() => action(controller.signal, report)).then(path => {
        if (path) location = { window, path };
        publish(path ? { kind, path } : null);
    }).catch(error => {
        const failure = toFailureInfo(error);
        transfer.cleanupFailed = failure.kind === "backup-cleanup-failed";
        publish({ kind, error: controller.signal.aborted && failure.kind !== "backup-cleanup-failed" ? { kind: "backup-cancelled" } : failure });
    }).finally(() => {
        active = undefined;
    });
    const transfer: Transfer = { kind, controller, done, restorePhase: kind === "restore" ? "preparing" : undefined };
    active = transfer;
    return done;
}

export async function showTransferFolder(window: BrowserWindow): Promise<void> {
    if (location?.window !== window) return;
    const error = await shell.openPath(location.path);
    if (error) throw new LabloomError({ kind: "workspace-open-folder-failed", diagnostic: error });
}

export function waitForBackup(window: BrowserWindow | undefined, action: "quit" | "switch" | "close"): Promise<boolean> | undefined {
    const backup = active?.kind === "backup" ? active : undefined;
    if (!backup) return;
    if (!window || window.isDestroyed()) return Promise.resolve(false);
    return dialog.showMessageBox(window, {
        type: "warning", message: t("backup.running"),
        buttons: [t("backup.continue"), t(`backup.cancelFor.${action}`)], defaultId: 0, cancelId: 0
    }).then(async ({ response }) => {
        if (response !== 1) return false;
        backup.controller.abort();
        await backup.done;
        return action !== "close" || !backup.cleanupFailed;
    });
}

export function restoring(): Promise<void> | undefined {
    return active?.kind === "restore" ? active.done : undefined;
}

export async function continueRestore(signal: AbortSignal, phase: RestorePhase): Promise<boolean> {
    const restore = active;
    if (restore?.controller.signal !== signal) return false;
    if (restore.quitDecision) await restore.quitDecision;
    if (signal.aborted) return false;
    restore.restorePhase = phase;
    return true;
}

export function waitForRestore(window: BrowserWindow | undefined): Promise<boolean> | undefined {
    const restore = active?.restorePhase === "preparing" ? active : undefined;
    if (!restore || !window || window.isDestroyed()) return;
    const decision = restore.quitDecision ??= Promise.resolve().then(() => dialog.showMessageBox(window, {
        type: "warning", message: t("backup.preparing"),
        buttons: [t("backup.keepPreparing"), t("backup.cancelPreparationAndQuit")], defaultId: 0, cancelId: 0
    })).then(({ response }) => {
        if (response !== 1) return false;
        restore.controller.abort();
        return true;
    }, error => {
        console.error("Could not ask about quitting during backup preparation", error);
        return false;
    });
    return decision.then(async quit => {
        if (!quit) return false;
        await restore.done;
        return !restore.cleanupFailed;
    }).finally(() => {
        if (restore.quitDecision === decision) restore.quitDecision = undefined;
    });
}