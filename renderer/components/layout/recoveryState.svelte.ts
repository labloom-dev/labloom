import { type WorkspaceRecovery } from "../../../shared/workspace/recovery";

export const recoveryState = $state({ current: null as WorkspaceRecovery | null });