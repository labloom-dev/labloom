import { type FailureInfo } from "../failure";

export type Workspace = {
    id: string;
    name: string;
    path: string;
};

export type WorkspaceAction = "create" | "open";
export type RecentWorkspace = Workspace & { openedAt: number };
export type RecentWorkspaceRef = { index: number; openedAt: number };

export type StartupState = {
    recentWorkspaces: readonly RecentWorkspace[];
    error?: FailureInfo;
    attemptedPath?: string;
} & (
    | { status: "ready"; workspace: Workspace }
    | {
        status: "needs-workspace";
        canChoose: boolean;
        creationFailed?: boolean;
        initializedWorkspace?: Workspace;
        fallback?: { path: string; error: FailureInfo };
        notice?: { kind: "config-backup"; path: string };
    }
);