import { type RecentWorkspaceRef, type WorkspaceAction, type StartupState } from "../types/startup";
import { type Channels } from "../ipc/contract";
import { type WorkspaceTransfer } from "../workspace/backup";
import { type RecoveryReport, type WorkspaceRecovery } from "../workspace/recovery";
import { type UnsavedContent } from "../workspace/unsaved";
export { workspaceTransfer } from "../workspace/backup";
export { workspaceRecovery } from "../workspace/recovery";

export type StartupAPI = {
    getState(): Promise<StartupState>;
    retry(): Promise<StartupState>;
    chooseWorkspace(action: WorkspaceAction): Promise<StartupState>;
    createLocation(): Promise<string>;
    browseCreateLocation(parent: string): Promise<string | null>;
    previewCreateWorkspace(parent: string, name: string): Promise<string | null>;
    createWorkspace(parent: string, name: string): Promise<StartupState>;
    closeWorkspace(): Promise<StartupState>;
    openRecent(item: RecentWorkspaceRef): Promise<StartupState>;
    removeRecent(item: RecentWorkspaceRef): Promise<StartupState>;
    openBackup(): Promise<StartupState>;
    backup(): Promise<void>;
    cancelTransfer(): Promise<void>;
    showTransferFolder(): Promise<void>;
    onTransfer(listener: (value: WorkspaceTransfer | null) => void): () => void;
    getRecovery(): Promise<WorkspaceRecovery | null>;
    submitRecovery(id: string, content: UnsavedContent): Promise<void>;
    copyRecovery(): Promise<RecoveryReport | null>;
    recheckRecovery(): Promise<void>;
    restart(): Promise<void>;
    onRecovery(listener: (value: WorkspaceRecovery | null) => void): () => void;
};

export const startupChannels = {
    getState: "startup:get-state",
    retry: "startup:retry",
    chooseWorkspace: "startup:choose-workspace",
    createLocation: "startup:create-location",
    browseCreateLocation: "startup:browse-create-location",
    previewCreateWorkspace: "startup:preview-create-workspace",
    createWorkspace: "startup:create-workspace",
    closeWorkspace: "startup:close-workspace",
    openRecent: "startup:open-recent",
    removeRecent: "startup:remove-recent",
    openBackup: "startup:open-backup",
    backup: "startup:backup",
    cancelTransfer: "startup:cancel-transfer",
    showTransferFolder: "startup:show-transfer-folder",
    getRecovery: "startup:get-recovery",
    submitRecovery: "startup:submit-recovery",
    copyRecovery: "startup:copy-recovery",
    recheckRecovery: "startup:recheck-recovery",
    restart: "startup:restart"
} as const satisfies Channels<StartupAPI>;