import { type WorkspaceAction, type Workspace } from "../shared/types/startup";
import * as settings from "./settings/store";
import * as workspaceSettings from "./workspaceSettings";
import { checkNewWorkspace, createWorkspace, openWorkspace, closeWorkspace, sameWorkspacePath, workspaceDirectory, type OpenWorkspace } from "./storage/workspace";
import { LabloomError } from "../shared/failure";
import { observeSQLite } from "./storage/observeSQLite";
import { upgradeDatabase } from "./storage/migrations/runner";
import { fetchFeed } from "./feed/parser";
import * as state from "./workspaceState";
import * as records from "./knowledge/records";
import * as query from "./knowledge/query";
import * as history from "./knowledge/historyState";
import * as attachments from "./attachments/service";
import * as papers from "./knowledge/papers";
import * as feed from "./feed/service";
import * as timers from "./knowledge/timers";
import * as commit from "./knowledge/commit";
import { reset as resetOperations } from "./operations";
import * as scheduler from "./knowledge/scheduler";
export { type SessionOptions } from "./workspaceState";
export { database as getDatabase, native as getNative, root as getPath, ready } from "./workspaceState";
let network: typeof fetch = fetch;

export function configureNetwork(value: typeof fetch): void {
    network = value;
}
export function getInfo(): Workspace {
    return state.requireWorkspace().info;
}
export type PreparedWorkspace = { action: "create"; path: string } | { action: "open"; workspace: OpenWorkspace };

export function prepare(path: string, action: WorkspaceAction, expectedId?: string): PreparedWorkspace {
    if (action === "open") return { action, workspace: openWorkspace(path, expectedId, { deferUpgrade: true }) };
    const root = workspaceDirectory(path);
    checkNewWorkspace(root);
    return { action, path: root };
}

export function materialize(target: PreparedWorkspace): OpenWorkspace {
    if (target.action === "create") return createWorkspace(target.path);
    try {
        upgradeDatabase(target.workspace.database);
        return target.workspace;
    }
    catch (error) {
        closeWorkspace(target.workspace, true);
        throw error;
    }
}

export function activate(workspace: OpenWorkspace, options: state.SessionOptions = {}): OpenWorkspace {
    if (state.ready()) throw new LabloomError({ kind: "workspace-in-use" });
    try {
        state.initialize(workspace, {
            clock: Date.now, timeZone: () => settings.saved().appearance.timeZone,
            dateReminderTime: () => settings.saved().appearance.dateReminderTime,
            loadFeed: request => fetchFeed(request, network), fetchAttachment: network, ...options
        });
        const observed = state.requireWorkspace();
        observeSQLite(workspace.database, error => state.observeDatabaseFailure(observed, error), () => state.guardSQLiteWrite(workspace.database));
        attachments.recoverDownloads();
        records.initialize();
        workspaceSettings.initialize();
        commit.run({ history: false, cleanup: true }, context => {
            const blocks = context.cleanup();
            context.change({ blocks, purged: [] });
        });
        timers.recalculateAll();
        scheduler.start();
        state.armFaultProtection();
        return workspace;
    }
    catch (error) {
        try {
            close();
        }
        finally {
            closeWorkspace(workspace, true);
        }
        throw error;
    }
}
export function open(path: string, action: WorkspaceAction, options: state.SessionOptions = {}, expectedId?: string): OpenWorkspace {
    if (state.ready() && sameWorkspacePath(workspaceDirectory(path), getInfo().path)) close();
    const workspace = materialize(prepare(path, action, expectedId));
    try {
        close();
    }
    catch (error) {
        closeWorkspace(workspace, true);
        throw error;
    }
    return activate(workspace, options);
}
export function close(): void {
    const workspace = state.ready() ? state.requireWorkspace() : undefined;
    scheduler.stop();
    state.release();
    resetOperations();
    feed.release();
    papers.release();
    attachments.release();
    commit.release();
    history.release();
    workspaceSettings.release();
    query.release();
    records.release();
    if (workspace) closeWorkspace(workspace);
}