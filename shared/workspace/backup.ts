import { type FailureInfo } from "../failure";
import { type Workspace } from "../types/startup";

export type FileDigest = { size: number; sha256: string };
export type BackupAttachment = FileDigest & { name: string };
export type WorkspaceBackup = {
    type: "labloom-workspace-backup";
    formatVersion: 1;
    databaseVersion: number;
    appVersion: string;
    workspace: Omit<Workspace, "path">;
    createdAt: string;
    timeZone: string;
    database: FileDigest;
    attachments: BackupAttachment[];
    linkedPapers: number;
};
export type AttachmentProblem = { name: string; pages: { id: string; title: string }[] };
export type TransferProgress = { stage: "snapshot" | "verify" | "cleanup" } | { stage: "copy"; bytes: number; total: number };
export type WorkspaceTransfer = {
    kind: "backup" | "restore";
} & (
    | { progress: TransferProgress }
    | { path: string }
    | { error: FailureInfo }
);
export const workspaceTransfer = "startup:workspace-transfer";