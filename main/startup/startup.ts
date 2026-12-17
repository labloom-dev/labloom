import { LabloomError, failureText, toFailureInfo, type FailureInfo } from "../../shared/failure";
import { type RecentWorkspaceRef, type StartupState, type Workspace, type WorkspaceAction } from "../../shared/types/startup";
import * as settings from "../settings/store";
import { setLocale, t } from "../ui/i18n";
import * as session from "../session";
import { initializeChildWorkspace, closeWorkspace, sameWorkspacePath, workspaceDirectory, type OpenWorkspace } from "../storage/workspace";
import { omit } from "../../shared/utils/omit";

const initial: StartupState = { status: "needs-workspace", recentWorkspaces: [], canChoose: false };
export let state: StartupState = initial;
let root: string;
let settingsLoaded = false;
let notice: Extract<StartupState, { status: "needs-workspace" }>["notice"];
let lastOpenedAt = 0;
type WorkspaceTarget = { path: string; action: WorkspaceAction; expectedId?: string };
let failedTarget: WorkspaceTarget | undefined;

export function initialize(value: string): void {
    root = value;
    settingsLoaded = false;
    notice = undefined;
    state = initial;
    lastOpenedAt = 0;
    failedTarget = undefined;
}
export function restore(manual = false): StartupState {
    if (state.status === "ready") return state;
    state = initial;
    failedTarget = undefined;
    try {
        if (!settingsLoaded) {
            notice = settings.initialize(root).notice;
            settingsLoaded = true;
        }
        const recentWorkspaces = settings.get().settings.recentWorkspaces;
        setLocale(settings.get().settings.appearance.language);
        state = { status: "needs-workspace", canChoose: true, recentWorkspaces, notice };
        const last = recentWorkspaces[0];
        if (last && (manual || settings.get().settings.startup.openLastWorkspace)) {
            return choose(last.path, "open", last.id);
        }
    }
    catch (error) {
        if (state.status === "needs-workspace") {
            console.error("Workspace restore failed", error);
            fail(error);
        }
    }
    return state;
}
export function retry(): StartupState {
    const target = failedTarget;
    const initialized = state.status === "needs-workspace" ? state.initializedWorkspace : undefined;
    const next = target ? choose(target.path, target.action, target.expectedId) : restore(true);
    if (initialized && next.status === "needs-workspace") state = { ...next, initializedWorkspace: initialized };
    return state;
}

export function beginWorkspaceOperation(): void {
    if (state.status === "ready" && state.error) clearAttempt();
}

export function readState(): StartupState {
    const snapshot = state;
    beginWorkspaceOperation();
    return snapshot;
}

function clearAttempt(): void {
    failedTarget = undefined;
    state = state.status === "ready" ? omit(state, "error", "attemptedPath") : omit(state, "error", "attemptedPath", "fallback", "creationFailed", "initializedWorkspace");
}

export function choose(path: string, action: WorkspaceAction, expectedId?: string): StartupState {
    if (state.status === "ready" || !state.canChoose) return state;
    clearAttempt();
    try {
        remember(session.activate(session.materialize(session.prepare(path, action, expectedId))).info);
    }
    catch (error) {
        fail(error, { path, action, expectedId });
    }
    return state;
}

function configFailure(error: FailureInfo): void {
    const language = settings.get().settings.appearance.language;
    state = { ...state, error: { kind: "workspace-recents-not-saved", diagnostic: error.diagnostic || failureText(t, error, language) } };
}

function remember(workspace: Workspace): void {
    const previous = settings.get().settings.recentWorkspaces;
    lastOpenedAt = Math.max(Date.now(), lastOpenedAt + 1, (previous[0]?.openedAt ?? 0) + 1);
    const recentWorkspaces = [{ ...workspace, openedAt: lastOpenedAt }, ...previous.filter(item => !sameWorkspacePath(item.path, workspace.path))];
    const result = settings.update({ recentWorkspaces });
    state = { status: "ready", workspace, recentWorkspaces: result.snapshot.settings.recentWorkspaces };
    if (!result.success) configFailure(result.error);
}

export function recent(ref: RecentWorkspaceRef): Workspace | undefined {
    const item = settings.get().settings.recentWorkspaces[ref.index];
    return item?.openedAt === ref.openedAt ? item : undefined;
}

export async function removeRecent(ref: RecentWorkspaceRef): Promise<StartupState> {
    beginWorkspaceOperation();
    const item = recent(ref);
    if (!item || state.status === "ready" && sameWorkspacePath(state.workspace.path, item.path)) return state;
    const result = settings.update({ recentWorkspaces: settings.get().settings.recentWorkspaces.filter((_, index) => index !== ref.index) });
    state = { ...state, recentWorkspaces: result.snapshot.settings.recentWorkspaces };
    if (!result.success) configFailure(result.error);
    else {
        if (failedTarget?.action === "open" && sameWorkspacePath(item.path, failedTarget.path)
            && (!failedTarget.expectedId || item.id === failedTarget.expectedId)) clearAttempt();
        await flushRecents();
    }
    return state;
}

async function flushRecents(): Promise<void> {
    const result = await settings.flush(settings.get().settingsRevision);
    if (!result.success) configFailure(result.error);
}

function fail(error: unknown, target?: WorkspaceTarget): void {
    console.error("Workspace selection failed", error);
    failedTarget = target;
    state = { ...state, attemptedPath: target?.path, error: toFailureInfo(error) };
}

type ChangeHooks = { save: () => Promise<boolean>; isolate: () => void; reload: () => Promise<void> };

export async function change(path: string, action: WorkspaceAction, hooks: ChangeHooks, expectedId?: string): Promise<StartupState> {
    if (state.status === "needs-workspace" && !state.canChoose) return state;
    if (action === "create" && session.ready()) throw new LabloomError({ kind: "workspace-create-active" });
    clearAttempt();
    const origin = session.ready() ? session.getInfo() : null;
    const previous = state;
    let target: OpenWorkspace | undefined, replacing = false, activated = false;
    let completed = false;
    try {
        const actualPath = workspaceDirectory(path);
        if (origin && sameWorkspacePath(origin.path, actualPath)) return previous;
        const prepared = session.prepare(actualPath, action, expectedId);
        if (prepared.action === "open") target = prepared.workspace;
        if (origin && await hooks.save()) return previous;
        target = session.materialize(prepared);
        if (origin) {
            hooks.isolate();
            replacing = true;
            session.close();
        }
        const opening = target;
        target = undefined;
        session.activate(opening);
        activated = true;
        remember(opening.info);
        completed = true;
    }
    catch (error) {
        if (replacing && origin && !activated) {
            try {
                session.activate(session.materialize(session.prepare(origin.path, "open", origin.id)));
                state = previous;
            }
            catch (fallback) {
                state = {
                    status: "needs-workspace", canChoose: true, recentWorkspaces: previous.recentWorkspaces, notice,
                    fallback: { path: origin.path, error: toFailureInfo(fallback) }
                };
            }
        }
        fail(error, { path, action, expectedId });
    }
    finally {
        if (target) closeWorkspace(target, true);
    }
    if (completed) await flushRecents();
    if (replacing) await hooks.reload();
    return state;
}

export async function create(parent: string, name: string): Promise<StartupState> {
    if (state.status === "ready" || session.ready()) throw new LabloomError({ kind: "workspace-create-active" });
    if (!state.canChoose) return state;
    clearAttempt();
    let workspace: Workspace;
    try {
        workspace = initializeChildWorkspace(parent, name);
    }
    catch (error) {
        fail(error);
        state = { ...state, creationFailed: true };
        return state;
    }
    const next = choose(workspace.path, "open", workspace.id);
    if (next.status === "needs-workspace") state = { ...next, initializedWorkspace: workspace };
    else await flushRecents();
    return state;
}

export async function returnToStartup(hooks: ChangeHooks): Promise<StartupState> {
    if (state.status !== "ready" || await hooks.save()) return state;
    hooks.isolate();
    try {
        session.close();
    }
    finally {
        state = { status: "needs-workspace", canChoose: true, recentWorkspaces: settings.get().settings.recentWorkspaces, notice };
        failedTarget = undefined;
        await hooks.reload();
    }
    return state;
}

export function close(): void {
    session.close();
    state = initial;
    failedTarget = undefined;
}