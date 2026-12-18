import { type FailureInfo } from "./failure";

export type OperationKind = "backup" | "openBackup" | "attachmentImport" | "attachmentDownload" | "pdfImport" | "bibtex" | "identifier"
    | "fullText" | "bibliography" | "feed" | "packageExport" | "packageImport";
export type OperationStatus = "waiting" | "running" | "writing" | "completed" | "failed" | "cancelled" | "unprocessed";
type ProgressUnit = "bytes" | "items";
type OperationStage = "snapshot" | "copy" | "verify" | "cleanup";
export type Operation = {
    id: string;
    kind: OperationKind;
    name: string;
    pageId?: string;
    created: number;
    status: OperationStatus;
    stage?: OperationStage;
    progress?: { unit: ProgressUnit; done: number; total?: number };
    error?: FailureInfo;
};
export type OperationHandle = {
    id: string;
    signal: AbortSignal;
    start(): void;
    progress(done: number, total?: number, unit?: ProgressUnit): void;
    stage(value: OperationStage): void;
    writing(): void;
    reviewAgain(): void;
    complete(pageId?: string): void;
    fail(error: FailureInfo): void;
    cancel(): void;
    skip(): void;
    dismiss(): void;
};

export function ongoing(status: OperationStatus): boolean {
    return status === "waiting" || status === "running" || status === "writing";
}

export function createOperations(changed: (rows: Operation[]) => void): {
    queueOperation(kind: OperationKind, name: string, pageId?: string): OperationHandle;
    clearFinished(): void;
    reset(): void;
    cancel(id: string): void;
    list(): Operation[];
} {
    type Entry = { row: Operation; controller: AbortController };
    const entries = new Map<string, Entry>();
    let progressTimer: ReturnType<typeof setTimeout> | undefined;
    let scheduled = false;
    const list = (): Operation[] => structuredClone(Array.from(entries.values(), entry => entry.row).reverse().sort((a, b) =>
        Number(ongoing(b.status)) - Number(ongoing(a.status)) || b.created - a.created));
    function notify(): void {
        clearTimeout(progressTimer);
        progressTimer = undefined;
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(() => {
            scheduled = false;
            changed(list());
        });
    }
    function cancel(id: string): void {
        const entry = entries.get(id);
        if (!entry || entry.row.status !== "waiting" && entry.row.status !== "running") return;
        entry.row.status = "cancelled";
        entry.controller.abort();
        notify();
    }
    function queueOperation(kind: OperationKind, name: string, pageId?: string): OperationHandle {
        const id = crypto.randomUUID(), controller = new AbortController();
        const row: Operation = { id, kind, name, ...(pageId ? { pageId } : {}), created: Date.now(), status: "waiting" };
        entries.set(id, { row, controller });
        const active = (): boolean => entries.has(id) && ongoing(row.status);
        function finish(status: "completed" | "failed" | "unprocessed", fields: Partial<Operation> = {}): void {
            if (!active() || status === "unprocessed" && row.status !== "waiting" || status === "completed" && row.status === "waiting") return;
            Object.assign(row, fields, { status });
            notify();
        }
        notify();
        return {
            id, signal: controller.signal,
            start() {
                if (!active() || row.status !== "waiting") return;
                row.status = "running";
                notify();
            },
            progress(done, total, unit = "bytes") {
                if (!active() || row.status === "waiting" || !Number.isFinite(done) || done < 0
                    || total !== undefined && (!Number.isFinite(total) || total < done)) return;
                row.progress = { done, ...(total === undefined ? {} : { total }), unit };
                if (progressTimer === undefined) progressTimer = setTimeout(notify, 80);
            },
            stage(value) {
                if (!active() || row.status === "waiting" || row.stage === value) return;
                row.stage = value;
                if (row.progress) delete row.progress.total;
                notify();
            },
            writing() {
                if (!active() || row.status !== "running") return;
                row.status = "writing";
                notify();
            },
            reviewAgain() {
                // The commit rejected an outdated preview without writing any changes.
                if (!active() || row.status !== "writing") return;
                row.status = "running";
                notify();
            },
            complete(pageId) {
                finish("completed", pageId ? { pageId } : undefined);
            },
            fail(error) {
                finish("failed", { error });
            },
            cancel: () => cancel(id),
            skip: () => finish("unprocessed"),
            dismiss() {
                if (entries.delete(id)) notify();
            }
        };
    }
    return {
        queueOperation,
        cancel,
        list,
        clearFinished() {
            let removed = false;
            for (const [id, { row }] of entries) if (!ongoing(row.status)) {
                entries.delete(id);
                removed = true;
            }
            if (removed) notify();
        },
        reset() {
            if (!entries.size) return;
            const current = [...entries.values()];
            entries.clear();
            for (const { row, controller } of current) if (ongoing(row.status)) controller.abort();
            notify();
        }
    };
}