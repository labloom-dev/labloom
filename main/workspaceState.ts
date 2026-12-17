import { diagnostic, LabloomError, sqliteFaultCode, toFailureInfo, type FailureInfo } from "../shared/failure";
import { defaultDateReminderTime } from "../shared/content/timers";
import { type OpenWorkspace } from "./storage/workspace";
import { fetchFeed, type FeedRequest, type FeedResult } from "./feed/parser";

export type SessionOptions = {
    clock?: () => number;
    timeZone?: () => string;
    dateReminderTime?: () => string;
    loadFeed?: (request: FeedRequest) => Promise<FeedResult>;
    fetchAttachment?: typeof fetch;
};
export type WorkspaceState = OpenWorkspace & {
    generation: number;
    controller: AbortController;
    clock: () => number;
    timeZone: () => string;
    dateReminderTime: () => string;
    loadFeed: (request: FeedRequest) => Promise<FeedResult>;
    fetchAttachment: typeof fetch;
};
let current: WorkspaceState | undefined;
let generation = 0;
type DetectedFault = { workspace: WorkspaceState; error: FailureInfo; code: string; detail: string; time: number };
let armed = false, fault: DetectedFault | undefined, deferred: { error: unknown } | undefined;
let needsWriteGuard = false, probing = false;
let onFault: ((fault: DetectedFault) => void) | undefined;

export function initialize(workspace: OpenWorkspace, options: SessionOptions): void {
    current = {
        ...workspace, generation: ++generation, controller: new AbortController(),
        clock: options.clock ?? Date.now, timeZone: options.timeZone ?? (() => "system"),
        dateReminderTime: options.dateReminderTime ?? (() => defaultDateReminderTime),
        loadFeed: options.loadFeed ?? fetchFeed, fetchAttachment: options.fetchAttachment ?? fetch
    };
}
export function armFaultProtection(): void {
    armed = true;
}
export function watchFaults(listener: (fault: DetectedFault) => void): void {
    onFault = listener;
}
export function activeWorkspace(): WorkspaceState | undefined {
    return current;
}
export function activeFault(): DetectedFault | undefined {
    return fault;
}
export function requireWritableWorkspace(): WorkspaceState {
    const session = requireWorkspace();
    if (fault) throw new LabloomError({ kind: "workspace-saving-stopped" });
    return session;
}
export function guardSQLiteWrite(database: OpenWorkspace["database"]): void {
    if (needsWriteGuard && !probing && fault?.workspace.database === database) requireWritableWorkspace();
}
export function observeDatabaseFailure(session: WorkspaceState | undefined, cause: unknown): unknown {
    if (!armed || !session || session.database !== current?.database) return cause;
    const code = sqliteFaultCode(cause);
    if (!code) return cause;
    if (fault) return code.startsWith("SQLITE_READONLY") ? new LabloomError({ kind: "workspace-saving-stopped" }, { cause }) : cause;
    if (session.database.inTransaction) {
        if (!deferred) {
            const pending = deferred = { error: cause };
            queueMicrotask(() => {
                if (deferred === pending && current === session) observeDatabaseFailure(session, cause);
            });
        }
        return cause;
    }
    const first = deferred?.error ?? cause;
    deferred = undefined;
    const error = toFailureInfo(first);
    const workspace = current = { ...session, generation: ++generation, controller: new AbortController() };
    fault = {
        workspace, time: Date.now(), code: sqliteFaultCode(first) ?? code, detail: diagnostic(first),
        error: error.kind === "workspace-corrupt" ? { ...error, kind: "workspace-corrupt-live" } : error
    };
    try {
        session.database.pragma("query_only = ON");
    }
    catch (error) {
        needsWriteGuard = true;
        console.error("Could not set query_only on the workspace connection", error);
    }
    session.controller.abort(new LabloomError({ kind: "workspace-saving-stopped" }));
    try {
        onFault?.(fault);
    }
    catch (error) {
        console.error("Could not start workspace recovery", error);
    }
    return cause;
}
export function probeWorkspaceWrite(session: WorkspaceState): void {
    if (fault?.workspace !== session || current !== session) throw new LabloomError({ kind: "workspace-not-ready" });
    const database = session.database;
    probing = true;
    try {
        database.pragma("query_only = OFF");
        database.exec("BEGIN IMMEDIATE");
        try {
            const pageSize = Number(database.pragma("page_size", { simple: true }));
            database.prepare("UPDATE workspace_meta SET settings=json_set(settings, '$.labloom_write_probe', hex(zeroblob(?)))").run(2 * pageSize);
        }
        finally {
            if (database.inTransaction) database.exec("ROLLBACK");
        }
        fault = deferred = undefined;
        needsWriteGuard = false;
    }
    catch (error) {
        try {
            database.pragma("query_only = ON");
        }
        catch {
            needsWriteGuard = true;
        }
        throw error;
    }
    finally {
        probing = false;
    }
}
export function requireWorkspace(): WorkspaceState {
    if (!current) throw new LabloomError({ kind: "workspace-not-ready" });
    return current;
}
export function isCurrent(workspace: WorkspaceState): boolean {
    return current === workspace && !workspace.controller.signal.aborted;
}
export function release(): void {
    current?.controller.abort();
    current = undefined;
    armed = false;
    needsWriteGuard = probing = false;
    fault = deferred = undefined;
}
export function ready(): boolean {
    return current !== undefined;
}
export function database(): OpenWorkspace["db"] {
    return requireWorkspace().db;
}
export function native(): OpenWorkspace["database"] {
    return requireWorkspace().database;
}
export function root(): string {
    return requireWorkspace().info.path;
}
export function clock(): number {
    return requireWorkspace().clock();
}
export function seconds(): number {
    return Math.floor(clock() / 1000);
}
export function timeZone(): string {
    return requireWorkspace().timeZone();
}
export function dateReminderTime(): string {
    return requireWorkspace().dateReminderTime();
}