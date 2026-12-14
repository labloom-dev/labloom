import { extname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { LabloomError, type FailureInfo } from "../../shared/failure";
import { type Workspace } from "../../shared/types/startup";

export type AttachmentRow = { id: string; name: string; size: number };
export type AttachmentUse = { fileId: string; id: string; title: string };
export type SnapshotDescription = {
    attachments: AttachmentRow[];
    pages: number;
    linkedPapers: number;
    databaseVersion: number;
};
type CheckResult = { list: SnapshotDescription; verify: SnapshotDescription & { workspace: Workspace }; uses: AttachmentUse[]; integrity: null };
export type CheckKind = keyof CheckResult;
export type CheckOptions = { filename: string; root?: string; expectedId?: string; fileIds?: string[] };

export function checkWorkspace<K extends CheckKind>(kind: K, options: CheckOptions, signal?: AbortSignal): Promise<CheckResult[K]> {
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(join(__dirname, "workspaceCheck" + extname(__filename)), { workerData: { ...options, kind } });
        const abort = (): void => {
            void worker.terminate().then(() => reject(signal?.reason), reject);
        };
        signal?.addEventListener("abort", abort, { once: true });
        worker.once("error", error => {
            signal?.removeEventListener("abort", abort);
            reject(error);
        });
        worker.once("exit", code => {
            signal?.removeEventListener("abort", abort);
            if (!signal?.aborted) reject(new LabloomError({ kind: "backup-integrity", diagnostic: "Workspace check exited without a result (" + code + ")." }));
        });
        worker.once("message", (reply: { value: CheckResult[K] } | { error: FailureInfo }) => {
            signal?.removeEventListener("abort", abort);
            if (signal?.aborted) return;
            if ("error" in reply) reject(new LabloomError(reply.error));
            else resolve(reply.value);
        });
    });
}