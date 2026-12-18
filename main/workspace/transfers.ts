import { dialog, shell, type BrowserWindow } from "electron";
import { LabloomError, toFailureInfo } from "../../shared/failure";
import { workspaceTransfer, type TransferProgress, type WorkspaceTransfer } from "../../shared/workspace/backup";
import { t } from "../ui/i18n";
import { type OperationHandle } from "../../shared/operations";
import { queueOperation } from "../operations";

type RestorePhase = "preparing" | "choosing" | "switching";
type Transfer = {
    kind: WorkspaceTransfer["kind"];
    operation: OperationHandle;
    writing: boolean;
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
    active?.operation.cancel();
}
export function stopBackup(): Promise<void> | undefined {
    if (active?.kind !== "backup") return;
    active.operation.cancel();
    return active.done;
}

export function startTransfer(window: BrowserWindow, kind: Transfer["kind"], name: string,
    action: (signal: AbortSignal, report: (progress: TransferProgress) => void, writing: () => void) => Promise<string | undefined>): Promise<void> {
    if (active) return Promise.resolve();
    const operation = queueOperation(kind === "backup" ? "backup" : "openBackup", name);
    let lastStage: TransferProgress["stage"] | undefined, lastSent = 0;
    const publish = (result: WorkspaceTransfer | null): void => {
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send(workspaceTransfer, result);
    };
    location = undefined;
    const report = (progress: TransferProgress): void => {
        operation.stage(progress.stage);
        if (progress.stage === "copy") operation.progress(progress.bytes, progress.total);
        const now = Date.now();
        if (progress.stage === lastStage && progress.stage === "copy" && progress.bytes !== progress.total && now - lastSent < 80) return;
        lastStage = progress.stage;
        lastSent = now;
        publish({ kind, progress });
    };
    const done = Promise.resolve().then(() => {
        operation.start();
        return action(operation.signal, report, () => {
            operation.signal.throwIfAborted();
            transfer.writing = true;
            operation.writing();
        });
    }).then(path => {
        if (path || transfer.writing) operation.complete();
        else operation.cancel();
        if (path) location = { window, path };
        publish(path ? { kind, path } : null);
    }).catch(error => {
        const failure = toFailureInfo(error);
        transfer.cleanupFailed = failure.kind === "backup-cleanup-failed";
        if (operation.signal.aborted && !transfer.cleanupFailed) operation.cancel();
        else operation.fail(failure);
        publish({ kind, error: operation.signal.aborted && !transfer.cleanupFailed ? { kind: "backup-cancelled" } : failure });
    }).finally(() => {
        active = undefined;
    });
    const transfer: Transfer = { kind, operation, done, writing: false, restorePhase: kind === "restore" ? "preparing" : undefined };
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
        backup.operation.cancel();
        await backup.done;
        return action !== "close" || !backup.cleanupFailed;
    });
}

export function restoring(): Promise<void> | undefined {
    return active?.kind === "restore" ? active.done : undefined;
}

export async function continueRestore(signal: AbortSignal, phase: RestorePhase): Promise<boolean> {
    const restore = active;
    if (restore?.operation.signal !== signal) return false;
    if (restore.quitDecision) await restore.quitDecision;
    if (signal.aborted) return false;
    restore.restorePhase = phase;
    return true;
}

export function waitForRestore(window: BrowserWindow | undefined): Promise<boolean> | undefined {
    const restore = active?.restorePhase === "preparing" && !active.writing ? active : undefined;
    if (!restore || !window || window.isDestroyed()) return;
    const decision = restore.quitDecision ??= Promise.resolve().then(() => dialog.showMessageBox(window, {
        type: "warning", message: t("backup.preparing"),
        buttons: [t("backup.keepPreparing"), t("backup.cancelPreparationAndQuit")], defaultId: 0, cancelId: 0
    })).then(({ response }) => {
        if (response !== 1) return false;
        restore.operation.cancel();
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