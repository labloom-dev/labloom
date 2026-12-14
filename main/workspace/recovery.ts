import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, mkdir, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { LabloomError, toFailureInfo } from "../../shared/failure";
import { type MaterialKind, type RecoveryMaterial, type RecoveryReport, type WorkspaceRecovery } from "../../shared/workspace/recovery";
import { type UnsavedContent } from "../../shared/workspace/unsaved";
import * as scheduler from "../knowledge/scheduler";
import { checkWorkspace } from "../storage/checkWorkspace";
import * as state from "../workspaceState";
import { stopBackup } from "./transfers";
import { writeUnsavedCopy } from "./unsaved";
import { formatWorkspaceTime } from "./formatTime";

type Fault = NonNullable<ReturnType<typeof state.activeFault>>;
type Recovery = {
    fault: Fault;
    notice: WorkspaceRecovery;
    auto: Promise<RecoveryReport>;
    copy?: Promise<RecoveryReport>;
    checking?: Promise<void>;
    content?: UnsavedContent;
    deliver: (content: UnsavedContent | undefined) => void;
};
let root = "";
let appVersion = "", systemVersion = "";
let recovery: Recovery | undefined;
const listeners = new Set<(notice: WorkspaceRecovery | null) => void>();

export function initializeRecovery(dataPath: string, version: string, osVersion: string): void {
    root = join(dataPath, "recovery");
    appVersion = version;
    systemVersion = osVersion;
    recovery = undefined;
    state.watchFaults(begin);
}

function current(): Recovery | undefined {
    return recovery?.fault === state.activeFault() ? recovery : undefined;
}

export function recoveryNotice(): WorkspaceRecovery | null {
    return current()?.notice ?? null;
}

export function onRecovery(listener: (notice: WorkspaceRecovery | null) => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function publish(): void {
    const notice = recoveryNotice();
    for (const listener of listeners) listener(notice);
}

function reportFor(path: string): RecoveryReport {
    return { path, materials: { diagnosis: { status: "waiting" }, draft: { status: "waiting" }, database: { status: "waiting" } } };
}

function directoryName(time: number, id: string): string {
    return "recovery-" + formatWorkspaceTime(time).replaceAll(":", "-") + "-" + id;
}

function begin(fault: Fault): void {
    scheduler.stop();
    const backup = stopBackup();
    const id = randomUUID(), path = join(root, directoryName(fault.time, id));
    const draft = Promise.withResolvers<UnsavedContent | undefined>();
    const timer = setTimeout(() => draft.resolve(undefined), 5000);
    timer.unref();
    const notice: WorkspaceRecovery = { id, reason: fault.error, report: reportFor(path), attachments: join(fault.workspace.info.path, "attachments") };
    const auto = Promise.resolve().then(() => writeMaterials(run, notice.report, draft.promise, backup, true));
    const run: Recovery = {
        fault, notice, auto, deliver(content) {
            clearTimeout(timer);
            draft.resolve(content);
        }
    };
    recovery = run;
    publish();
}

export function submitUnsaved(id: string, content: UnsavedContent): void {
    const run = current();
    if (!run || run.notice.id !== id) return;
    run.content = content;
    run.deliver(content);
}

function failed(error: unknown, paths?: string[]): RecoveryMaterial {
    return { status: "failed", error: toFailureInfo(error), paths };
}

async function saveDatabase(run: Recovery, path: string): Promise<RecoveryMaterial> {
    const database = run.fault.workspace.database;
    const destination = join(path, "database-verified.sqlite");
    try {
        if (!database.open) throw new LabloomError({ kind: "workspace-not-ready" });
        await database.backup(destination);
        await checkWorkspace("integrity", { filename: destination });
        return { status: "saved", paths: [destination], verified: true };
    }
    catch {
        await unlink(destination).catch(() => {});
    }
    const source = join(run.fault.workspace.info.path, "workspace.sqlite");
    const paths: string[] = [];
    let problem: unknown;
    for (const suffix of ["", "-journal", "-wal", "-shm"]) {
        const target = join(path, basename(source) + suffix);
        try {
            await copyFile(source + suffix, target, constants.COPYFILE_EXCL);
            paths.push(target);
        }
        catch (error) {
            if (!suffix || (error as NodeJS.ErrnoException).code !== "ENOENT") problem ??= error;
        }
    }
    return problem ? { ...failed(problem, paths), verified: false } : { status: "saved", paths, verified: false };
}

async function writeMaterials(run: Recovery, report: RecoveryReport, draft: Promise<UnsavedContent | undefined>, backup: Promise<void> | undefined, automatic: boolean): Promise<RecoveryReport> {
    const path = report.path;
    function set(key: MaterialKind, material: RecoveryMaterial): void {
        report.materials[key] = material;
        if (automatic && current() === run) publish();
    }
    try {
        if (automatic) await mkdir(root, { recursive: true });
        await mkdir(path);
    }
    catch (error) {
        for (const item of ["diagnosis", "draft", "database"] as const) set(item, failed(error));
        return report;
    }
    const { workspace, time, code, detail } = run.fault;
    const diagnosis = join(path, "diagnosis.json");
    try {
        await writeFile(diagnosis, JSON.stringify({
            time: new Date(time).toISOString(), code, error: detail, workspace: { id: workspace.info.id, path: workspace.info.path },
            appVersion, system: { platform: process.platform, version: systemVersion }, attachments: run.notice.attachments
        }, null, 2), { encoding: "utf8", flag: "wx" });
        set("diagnosis", { status: "saved", paths: [diagnosis] });
    }
    catch (error) {
        set("diagnosis", failed(error));
    }
    try {
        const content = await draft;
        if (!content) throw new LabloomError({ kind: "recovery-input-unavailable" });
        const files = await writeUnsavedCopy(path, content);
        set("draft", { status: "saved", paths: [files.text, files.json] });
    }
    catch (error) {
        set("draft", failed(error));
    }
    try {
        await backup;
        const previous = run.notice.report.materials.database;
        let copied = false;
        if (!automatic && previous.verified && previous.paths?.length === 1) {
            const target = join(path, basename(previous.paths[0]));
            copied = await copyFile(previous.paths[0], target, constants.COPYFILE_EXCL).then(() => true, () => false);
            if (copied) set("database", { status: "saved", paths: [target], verified: true });
        }
        if (!copied) set("database", await saveDatabase(run, path));
    }
    catch (error) {
        set("database", failed(error));
    }
    return report;
}

export async function copyRecovery(location: string): Promise<RecoveryReport> {
    const run = current();
    if (!run) throw new LabloomError({ kind: "workspace-not-ready" });
    if (run.copy) return run.copy;
    const path = join(location, directoryName(run.fault.time, randomUUID()));
    run.copy = run.auto.then(() => writeMaterials(run, reportFor(path), Promise.resolve(run.content), undefined, false));
    try {
        return await run.copy;
    }
    finally {
        run.copy = undefined;
    }
}

export async function waitForRecovery(): Promise<void> {
    const run = current();
    if (run) await Promise.allSettled([run.auto, run.copy, run.checking]);
}

export async function recheckRecovery(): Promise<void> {
    const run = current();
    if (!run) throw new LabloomError({ kind: "workspace-not-ready" });
    if (run.checking) return run.checking;
    run.checking = run.auto.then(async () => {
        await checkWorkspace("integrity", { filename: join(run.fault.workspace.info.path, "workspace.sqlite") });
        state.probeWorkspaceWrite(run.fault.workspace);
        recovery = undefined;
        scheduler.start();
        publish();
    });
    try {
        await run.checking;
    }
    finally {
        run.checking = undefined;
    }
}