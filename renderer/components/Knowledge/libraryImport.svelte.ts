import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { type OperationHandle } from "../../../shared/operations";
import * as operations from "../layout/operations.svelte";
import { LabloomError } from "../../../shared/failure";
import { type HistorySource } from "../../../shared/history/ipc";
import { type PaperAcquisition, type PaperCandidate, type PaperReport } from "../../../shared/papers/import";
import * as i18n from "../../i18n.svelte";
import { openDestination, openPage } from "../layout/navigation";
import { supplements } from "./paperComparison";
import * as paperDialogState from "./paperDialogState.svelte";
import { acquire, acquireMetadata, confirmImport, duplicateChoices, finishImport, paperTask, watchTransfer } from "./paperImport";
import { write } from "./pageSessions";

export const importedPages = new SvelteMap<string, string[]>();
type Select = (ids: string[]) => Promise<void>;
type ImportOptions = { pageId?: string; paths?: string[]; select?: Select };
type PDFJob = { operation: OperationHandle; path: string; name: string; fileId?: string; candidate?: PaperCandidate; warnings: PaperReport[]; result?: PaperReport };

function fileName(path: string): string {
    return path.split(/[\\/]/).at(-1) ?? path;
}

function placement(source: HistorySource, select?: Select): Promise<paperDialogState.ImportPlacement | null> {
    return source.kind === "page" && !select ? paperDialogState.choosePlacement(source.id) : Promise.resolve({});
}

async function selectImported(pages: string[], single: boolean, select?: Select): Promise<void> {
    if (select) await select(pages);
    else if (!single) importedPages.set(openDestination("papers").id, pages);
    if (single) openPage(pages[0]);
}

function record(job: PDFJob, reason: PaperReport["reason"], pageId?: string, fileId?: string): void {
    job.result = { name: job.name, reason, pageId, fileId };
    if (reason === "dependencyFailed") job.operation.fail({ kind: "paper-unavailable" });
    else if (reason === "skipped" || reason === "unprocessed") {
        if (job.fileId) job.operation.cancel();
        else job.operation.skip();
    }
    else job.operation.complete(pageId);
}

function failJob(job: PDFJob, error: unknown): void {
    if (job.operation.signal.aborted) return;
    const failure = i18n.failure(error);
    job.operation.fail(failure);
    job.result = { name: job.name, reason: "failed", error: failure };
}

async function stage(job: PDFJob): Promise<string> {
    const { operation } = job;
    operation.start();
    const stop = watchTransfer(operation, key => window.api.attachments.cancelTransfer(key));
    try {
        const { files, failures } = await window.api.attachments.stagePaths([job.path], true, false, operation.id);
        if (!files.length) throw new LabloomError(failures[0]?.error ?? { kind: "attachment-missing" });
        job.fileId = files[0].id;
        operation.signal.throwIfAborted();
        return job.fileId;
    }
    finally {
        stop();
    }
}

function writePDF<T>(job: PDFJob, action: () => Promise<T>): Promise<T> {
    return write(() => {
        job.operation.signal.throwIfAborted();
        job.operation.writing();
        return action();
    });
}

async function runPDFJobs(jobs: PDFJob[], source: HistorySource, location: paperDialogState.ImportPlacement, pageId?: string): Promise<void> {
    const api = window.api;
    try {
        if (pageId) {
            await saveAttachments(jobs, source, pageId);
            return;
        }
        const reading = paperDialogState.progress("bibliography.readingPDF", jobs.length);
        try {
            for (const job of jobs) {
                if (reading.controller.signal.aborted) break;
                if (job.operation.signal.aborted) {
                    reading.completed++;
                    continue;
                }
                reading.name = job.name;
                const cancel = (): void => job.operation.cancel();
                reading.controller.signal.addEventListener("abort", cancel);
                try {
                    const fileId = await stage(job);
                    const result = await acquireMetadata(job.operation.signal, key => api.papers.recognizePDF(fileId, key));
                    job.candidate = result.candidates[0];
                    job.warnings = result.reports;
                }
                catch (error) {
                    failJob(job, error);
                }
                finally {
                    reading.controller.signal.removeEventListener("abort", cancel);
                }
                reading.completed++;
            }
        }
        finally {
            paperDialogState.finishProgress(reading);
        }
        if (!reading.controller.signal.aborted) await savePapers(jobs, source, location);
    }
    finally {
        const files = jobs.flatMap(job => job.fileId ? [job.fileId] : []);
        for (const job of jobs) if (!job.result) record(job, "unprocessed");
        if (files.length) await api.attachments.releaseHandoffs(files, true);
    }
}

async function saveAttachments(jobs: PDFJob[], source: HistorySource, pageId: string): Promise<void> {
    const saving = paperDialogState.progress("bibliography.savingPDF", jobs.length);
    try {
        for (const job of jobs) {
            if (saving.controller.signal.aborted) break;
            if (job.operation.signal.aborted) {
                saving.completed++;
                continue;
            }
            saving.name = job.name;
            const cancel = (): void => job.operation.cancel();
            saving.controller.signal.addEventListener("abort", cancel);
            try {
                const fileId = await stage(job);
                await writePDF(job, () => window.api.papers.importPrepared([fileId], source, pageId));
                record(job, "attached", pageId, fileId);
            }
            catch (error) {
                failJob(job, error);
            }
            finally {
                saving.controller.signal.removeEventListener("abort", cancel);
            }
            saving.completed++;
        }
    }
    finally {
        paperDialogState.finishProgress(saving);
    }
}

async function savePapers(jobs: PDFJob[], source: HistorySource, location: paperDialogState.ImportPlacement): Promise<void> {
    const available = jobs.flatMap(job => job.candidate && !job.operation.signal.aborted ? [{ job, candidate: job.candidate }] : []);
    if (!available.length) return;
    const candidates = available.map(item => item.candidate);
    const plan = await duplicateChoices(candidates);
    if (!plan) return;
    const { choices, generation } = plan;
    const comparisons = await supplements(candidates, choices, true);
    if (!comparisons) return;
    const patches = comparisons.length ? await paperDialogState.comparePapers(comparisons) : [];
    if (!patches) return;

    const saving = paperDialogState.progress("bibliography.savingPDF", jobs.length);
    const committed = new SvelteMap<number, string>();
    const linked = new SvelteSet<string>();
    const changed = new SvelteMap<string, PaperCandidate["fields"]>();
    const patchesByIndex = new SvelteMap(patches.map(patch => [patch.inputIndex, patch]));
    saving.completed = jobs.length - available.length;
    try {
        for (const [index, { job }] of available.entries()) {
            if (saving.controller.signal.aborted) break;
            saving.name = job.name;
            const choice = choices[index];
            if (job.operation.signal.aborted) record(job, "unprocessed");
            else if (choice.action === "skip") record(job, "skipped");
            else {
                const targetId = choice.action === "use" ? (choice.target.kind === "paper" ? choice.target.id : committed.get(choice.target.index)) : undefined;
                if (choice.action === "use" && !targetId) record(job, "dependencyFailed");
                else {
                    const patch = patchesByIndex.get(index);
                    const target = targetId ? { kind: "paper" as const, id: targetId } : undefined;
                    const update = patch && target ? [{
                        target, expected: { ...patch.expected, ...changed.get(target.id) }, fields: patch.fields,
                        fileIds: patch.fileIds, authorNames: patch.authorNames
                    }] : [];
                    try {
                        const { pageIds: [pageId] } = await writePDF(job, () => window.api.papers.writeBibliographies({
                            generation, ...location, parentId: targetId && linked.has(targetId) ? undefined : location.parentId, choices: [target ? { action: "use", target } : choice], patches: update
                        }, source));
                        committed.set(index, pageId);
                        linked.add(pageId);
                        if (patch) changed.set(pageId, { ...changed.get(pageId), ...patch.fields });
                        const added = patch?.fileIds?.includes(job.fileId!);
                        record(job, choice.action === "create" ? "created" : added ? "supplemented" : "reused", pageId,
                            choice.action === "create" || added ? job.fileId : undefined);
                    }
                    catch (error) {
                        failJob(job, error);
                    }
                }
            }
            saving.completed++;
        }
    }
    finally {
        paperDialogState.finishProgress(saving);
    }
}

export function importPapers(source: HistorySource, options: ImportOptions = {}): Promise<void> {
    return importPaperFiles(source, options);
}

export function importPaperFiles(source: HistorySource, { pageId, paths, select }: ImportOptions): Promise<void> {
    return paperTask(async () => {
        let pending = paths ?? await window.api.attachments.choose("pdf");
        if (!pending.length) return;
        const location = pageId ? {} : await placement(source, select);
        if (!location) return;
        while (pending.length) {
            const jobs = pending.map((path): PDFJob => ({ path, name: fileName(path), warnings: [], operation: operations.queueOperation("pdfImport", fileName(path), pageId) }));
            await runPDFJobs(jobs, source, location, pageId);
            const ids = [...new SvelteSet(jobs.flatMap(({ result }) => result?.pageId ? [result.pageId] : []))];
            const cleanSingle = jobs.length === 1 && ids.length === 1 && !jobs[0].warnings.length;
            if (!pageId && ids.length) await selectImported(ids, cleanSingle, select);
            if (cleanSingle) {
                if (pageId) openPage(pageId, { fileId: jobs[0].result?.fileId });
                return;
            }
            const reports = jobs.map(job => ({ ...job.result!, warnings: job.warnings }));
            const failed = jobs.filter(job => job.result?.reason === "failed" || job.result?.reason === "dependencyFailed");
            if (!await paperDialogState.showPaperReport(reports, "bibliography.results", failed.length > 0)) return;
            pending = failed.map(job => job.path);
        }
    });
}

export function importBibTeX(source: HistorySource, select?: Select): Promise<void> {
    return paperTask(async () => {
        const api = window.api.papers, files = await api.chooseBibTeX();
        if (!files.length) return;
        const acquired = await acquire("bibliography.readingBibTeX", files.map(path => ({ name: fileName(path), path })),
            ({ path }, signal) => acquireMetadata(signal, request => api.readBibTeX(path, request)));
        await importAcquired(acquired, source, select);
    });
}

export async function importAcquired(acquired: PaperAcquisition & { cancelled: boolean }, source: HistorySource, select?: Select,
    retry = false): Promise<boolean> {
    const location = !acquired.cancelled && acquired.candidates.length ? await placement(source, select) : null;
    if (!location) {
        for (const candidate of acquired.candidates) acquired.reports.push({ name: candidate.name, reason: "unprocessed" });
    }
    const reportCount = acquired.reports.length;
    const result = location ? await confirmImport(acquired.candidates, source, { ...location, reports: acquired.reports }) : null;
    if (location && !result && reportCount === acquired.reports.length) {
        for (const candidate of acquired.candidates) acquired.reports.push({ name: candidate.name, reason: "unprocessed" });
    }
    return finishImport(acquired, result, source, (pages, single) => selectImported(pages, single, select),
        retry && acquired.reports.some(report => report.reason === "failed"));
}