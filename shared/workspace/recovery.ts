import { type FailureInfo } from "../failure";

export type MaterialKind = "diagnosis" | "draft" | "database";
export type RecoveryMaterial = {
    paths?: string[];
    verified?: boolean;
} & (
    | { status: "waiting" | "saved" }
    | { status: "failed"; error: FailureInfo }
);
export type RecoveryReport = {
    path: string;
    materials: Record<MaterialKind, RecoveryMaterial>;
};
export type WorkspaceRecovery = {
    id: string;
    reason: FailureInfo;
    report: RecoveryReport;
    attachments: string;
};
export const workspaceRecovery = "startup:workspace-recovery";