import * as preferences from "../layout/preferences.svelte";
import { SvelteMap } from "svelte/reactivity";
import { type OperationHandle } from "../../../shared/operations";
import * as operations from "../layout/operations.svelte";
import { LabloomError, type FailureInfo } from "../../../shared/failure";
import { type HistorySource } from "../../../shared/history/ipc";
import { paperPageURLs } from "../../../shared/papers/identifiers";
import { type ImportChoice, type PaperAcquisition, type PaperCandidate, type PaperImport, type PaperImportResult, type PaperReport } from "../../../shared/papers/import";
import * as i18n from "../../i18n.svelte";
import * as paperDialogState from "./paperDialogState.svelte";
import { supplements } from "./paperComparison";
import { write } from "./pageSessions";
import { type TranslationKey } from "../../../shared/i18n";

let running = false;
export async function paperTask(work: () => Promise<void>): Promise<void> {
    if (running) return;
    running = true;
    try {
        await work();
    }
    finally {
        running = false;
    }
}

export async function acquireMetadata<T>(signal: AbortSignal, load: (request: string) => Promise<T>): Promise<T> {
    signal.throwIfAborted();
    const token = crypto.randomUUID();
    const abort = (): void => {
        void window.api.papers.cancelAcquisition(token).catch(() => {});
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
        const value = await load(token);
        signal.throwIfAborted();
        return value;
    }
    finally {
        signal.removeEventListener("abort", abort);
    }
}

type Input = { name: string; id?: string };
export async function acquire<T extends Input>(title: TranslationKey, items: T[],
    load: (item: T, signal: AbortSignal, operation: OperationHandle) => Promise<PaperAcquisition>): Promise<PaperAcquisition & { cancelled: boolean }> {
    const status = paperDialogState.progress(title, items.length), signal = status.controller.signal;
    const candidates: PaperCandidate[] = [], reports: PaperReport[] = [];
    const kind = title === "command.refreshBibliography" ? "bibliography" : title === "bibliography.readingBibTeX" ? "bibtex" : "identifier";
    const jobs = items.map(item => ({ item, operation: operations.queueOperation(kind, item.name, item.id) }));
    try {
        for (const { item, operation } of jobs) {
            if (signal.aborted || operation.signal.aborted) {
                if (signal.aborted) operation.skip();
                reports.push({ name: item.name, reason: "unprocessed" });
                continue;
            }
            status.name = item.name;
            operation.start();
            const active = AbortSignal.any([signal, operation.signal]);
            try {
                const result = await load(item, active, operation);
                active.throwIfAborted();
                for (const candidate of result.candidates) candidates.push(candidate);
                for (const report of result.reports) reports.push(report);
                const bad = result.reports.find(report => report.reason === "bibtexSyntax" || report.reason === "failed");
                if (bad) operation.fail(bad.error ?? { kind: "paper-invalid-bibtex", line: bad.line });
                else if (kind !== "bibliography") operation.complete();
            }
            catch (error) {
                if (active.aborted) {
                    operation.cancel();
                    reports.push({ name: item.name, reason: "unprocessed" });
                }
                else {
                    const failure = i18n.failure(error);
                    operation.fail(failure);
                    reports.push({ name: item.name, reason: "failed", error: failure });
                }
            }
            status.completed++;
        }
    }
    finally {
        paperDialogState.finishProgress(status);
    }
    return { candidates, reports, cancelled: signal.aborted };
}

type Commit = (input: PaperImport) => Promise<PaperImportResult>;
export type ConfirmedImport = PaperImportResult & { generation: number };
type ConfirmOptions = paperDialogState.ImportPlacement & { commit?: Commit; reports?: PaperReport[] };

export async function duplicateChoices(candidates: PaperCandidate[]): Promise<{ choices: ImportChoice[]; generation: number } | null> {
    const status = paperDialogState.progress("bibliography.checkingDuplicates");
    const { signal } = status.controller;
    try {
        const { matches, generation } = await window.api.papers.duplicates(candidates);
        if (signal.aborted) return null;
        if (!matches.some(entries => entries.length)) return { generation, choices: candidates.map(candidate => ({ action: "create", candidate })) };
        const choices = await paperDialogState.chooseDuplicates(candidates, matches);
        return choices && { choices, generation };
    }
    finally {
        paperDialogState.finishProgress(status);
    }
}

export async function confirmImport(candidates: PaperCandidate[], source: HistorySource, {
    parentId, independent, commit = input => window.api.papers.writeBibliographies(input, source), reports
}: ConfirmOptions = {}): Promise<ConfirmedImport | null> {
    if (!candidates.length) return null;
    while (true) {
        const plan = await duplicateChoices(candidates);
        if (!plan) return null;
        const { generation, choices } = plan;
        while (true) {
            const comparisons = await supplements(candidates, choices);
            if (!comparisons) break;
            const patches = comparisons.length ? await paperDialogState.comparePapers(comparisons) : [];
            if (!patches) return null;
            const status = paperDialogState.progress("bibliography.savingBibliographies", undefined, false);
            try {
                const result = choices.some(choice => choice.action !== "skip")
                    ? await write(() => commit({ generation, choices, patches, parentId, independent }))
                    : { pageIds: [], created: [], targets: [] };
                if (reports) for (const [index, choice] of choices.entries()) {
                    const pageId = result.targets?.[index] ?? undefined;
                    reports.push({ name: candidates[index].name, pageId,
                        reason: choice.action === "create" ? "created" : choice.action === "use" ? "reused" : "skipped" });
                }
                return { ...result, generation };
            }
            catch (error) {
                const failure = i18n.failure(error);
                if (failure.kind === "paper-preview-changed") continue;
                if (!reports) throw error;
                for (const [index, choice] of choices.entries()) {
                    reports.push(choice.action === "skip"
                        ? { name: candidates[index].name, reason: "skipped" }
                        : { name: candidates[index].name, reason: "failed", error: failure });
                }
                return null;
            }
            finally {
                paperDialogState.finishProgress(status);
            }
        }
    }
}

export async function finishImport(acquired: PaperAcquisition, result: ConfirmedImport | null, source: HistorySource,
    select: (ids: string[], single: boolean) => Promise<void>, retry = false): Promise<boolean> {
    const { candidates, reports } = acquired;
    if (result) {
        if (preferences.values.papers.downloadPDF) void downloadFullTexts(result, candidates, source);
        if (result.pageIds.length) await select(result.pageIds, candidates.length === 1 && !reports.some(report =>
            report.reason === "failed" || report.reason === "unprocessed" || report.reason === "bibtexSyntax" || report.reason === "bibtexFile"));
    }
    return paperDialogState.showPaperReport(reports, "bibliography.results", retry);
}

async function downloadFullTexts({ created, generation }: ConfirmedImport, candidates: PaperCandidate[], source: HistorySource): Promise<void> {
    const jobs = created.flatMap(({ index, pageId, hasPDF }) => {
        if (hasPDF) return [];
        const candidate = candidates[index], url = candidate.fullTextURL ?? null;
        const lookupKey = url ? "" : paperPageURLs(candidate.fields.paper_doi, candidate.fields.paper_url).join("\n");
        if (!url && !lookupKey) return [];
        return [{ pageId, download: { url, generation, lookupKey }, operation: operations.queueOperation("fullText", candidate.fields.title || candidate.name, pageId) }];
    });
    let stopped = false;
    for (const { pageId, download, operation } of jobs) {
        if (operation.signal.aborted) continue;
        if (stopped || !preferences.values.papers.downloadPDF) operation.skip();
        else stopped = !await downloadPaper(pageId, download, source, operation, true);
    }
}

type Download = { url: string | null; generation: number; lookupKey: string };
type Transfer = Download & ({ state: "downloading" } | { state: "failed"; error: FailureInfo });
export const paperTransfers = new SvelteMap<string, Transfer>();

export function fetchFullText(pageId: string, download: Download, source: HistorySource, title?: string): Promise<boolean> {
    return downloadPaper(pageId, download, source, operations.queueOperation("fullText", title || download.url || pageId, pageId));
}

export function watchTransfer(operation: OperationHandle, cancel: (key: string) => Promise<void>): () => void {
    const stop = window.api.attachments.onTransferProgress(({ id, bytes, total }) => {
        if (id === operation.id) operation.progress(bytes, total);
    });
    const abort = (): void => {
        void cancel(operation.id).catch(() => {});
    };
    operation.signal.addEventListener("abort", abort, { once: true });
    return () => {
        operation.signal.removeEventListener("abort", abort);
        stop();
    };
}

// A closed workspace ends the rest of the batch as well.
async function downloadPaper(pageId: string, download: Download, source: HistorySource, operation: OperationHandle, skipMissing = false): Promise<boolean> {
    const { generation } = download;
    const previous = paperTransfers.get(pageId);
    if (previous && (previous.generation > generation || previous.generation === generation && previous.state === "downloading")) {
        operation.skip();
        return previous.generation === generation;
    }

    const api = window.api;
    const pending = { ...download, state: "downloading" } as const;
    paperTransfers.set(pageId, pending);
    operation.start();
    const stop = watchTransfer(operation, key => api.papers.cancelAcquisition(key));
    let fileId: string | null = null, attached = false;
    try {
        const url = download.url ?? await api.papers.findPDF(pageId, generation, operation.id);
        operation.signal.throwIfAborted();
        if (!url) {
            if (!skipMissing) throw new LabloomError({ kind: "paper-pdf-not-found" });
            operation.skip();
            return true;
        }
        const id = await api.papers.downloadPDF(url, generation, operation.id);
        if (!id) {
            operation.cancel();
            return false;
        }
        fileId = id;
        await write(() => {
            operation.signal.throwIfAborted();
            operation.writing();
            return api.papers.attachFile(pageId, "paper_files", id, source, generation);
        });
        attached = true;
        operation.complete(pageId);
    }
    catch (problem) {
        if (operation.signal.aborted) return true;
        const error = i18n.failure(problem);
        if (error.kind === "workspace-not-ready") {
            operation.cancel();
            return false;
        }
        operation.fail(error);
        if (paperTransfers.get(pageId) === pending) paperTransfers.set(pageId, { ...download, state: "failed", error });
    }
    finally {
        stop();
        if (paperTransfers.get(pageId) === pending) paperTransfers.delete(pageId);
        if (fileId) await api.attachments.releaseHandoffs([fileId], !attached).catch(() => {});
    }
    return true;
}