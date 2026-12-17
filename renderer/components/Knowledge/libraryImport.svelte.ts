import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { LabloomError } from "../../../shared/failure";
import { type HistorySource } from "../../../shared/history/ipc";
import { type PaperAcquisition, type PaperCandidate, type PaperReport } from "../../../shared/papers/import";
import * as i18n from "../../i18n.svelte";
import { openDestination, openPage } from "../layout/navigation";
import { supplements } from "./paperComparison";
import * as paperDialogState from "./paperDialogState.svelte";
import { acquire, acquireMetadata, confirmImport, duplicateChoices, finishImport, paperTask } from "./paperImport";
import { write } from "./pageSessions";

export const importedPages = new SvelteMap<string, string[]>();
type Select = (ids: string[]) => Promise<void>;
type ImportOptions = { pageId?: string; paths?: string[]; select?: Select };
type PDFJob = { path: string; name: string; fileId?: string; candidate?: PaperCandidate; warnings: PaperReport[]; result?: PaperReport };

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
}

async function stage(job: PDFJob): Promise<string> {
    const { files, failures } = await window.api.attachments.stagePaths([job.path], true);
    if (!files.length) throw new LabloomError(failures[0]?.error ?? { kind: "attachment-missing" });
    return job.fileId = files[0].id;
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
                reading.name = job.name;
                try {
                    const fileId = await stage(job);
                    const result = await acquireMetadata(reading.controller.signal, key => api.papers.recognizePDF(fileId, key));
                    job.candidate = result.candidates[0];
                    job.warnings = result.reports;
                }
                catch (error) {
                    if (!reading.controller.signal.aborted) job.result = { name: job.name, reason: "failed", error: i18n.failure(error) };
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
        if (files.length) await api.attachments.releaseHandoffs(files, true);
        for (const job of jobs) if (!job.result) record(job, "unprocessed");
    }
}

async function saveAttachments(jobs: PDFJob[], source: HistorySource, pageId: string): Promise<void> {
    const saving = paperDialogState.progress("bibliography.savingPDF", jobs.length);
    try {
        for (const job of jobs) {
            if (saving.controller.signal.aborted) break;
            saving.name = job.name;
            try {
                const fileId = await stage(job);
                await write(() => window.api.papers.importPrepared([fileId], source, pageId));
                record(job, "attached", pageId, fileId);
            }
            catch (error) {
                job.result = { name: job.name, reason: "failed", error: i18n.failure(error) };
            }
            saving.completed++;
        }
    }
    finally {
        paperDialogState.finishProgress(saving);
    }
}

async function savePapers(jobs: PDFJob[], source: HistorySource, location: paperDialogState.ImportPlacement): Promise<void> {
    const available = jobs.flatMap(job => job.candidate ? [{ job, candidate: job.candidate }] : []);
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
            if (choice.action === "skip") record(job, "skipped");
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
                        const { pageIds: [pageId] } = await write(() => window.api.papers.writeBibliographies({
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
                        job.result = { name: job.name, reason: "failed", error: i18n.failure(error) };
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
            const jobs = pending.map(path => ({ path, name: fileName(path), warnings: [] } as PDFJob));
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