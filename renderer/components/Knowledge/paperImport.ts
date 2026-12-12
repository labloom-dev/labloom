import * as preferences from "../layout/preferences.svelte";
import { SvelteMap } from "svelte/reactivity";
import { type FailureInfo } from "../../../shared/failure";
import { type HistorySource } from "../../../shared/history/ipc";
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
        return await load(token);
    }
    finally {
        signal.removeEventListener("abort", abort);
    }
}

type Input = { name: string };
export async function acquire<T extends Input>(title: TranslationKey, items: T[],
    load: (item: T, signal: AbortSignal) => Promise<PaperAcquisition>): Promise<PaperAcquisition> {
    const status = paperDialogState.progress(title, items.length), signal = status.controller.signal;
    const candidates: PaperCandidate[] = [], reports: PaperReport[] = [];
    try {
        for (const item of items) {
            if (signal.aborted) {
                reports.push({ name: item.name, reason: "unprocessed" });
                continue;
            }
            try {
                const result = await load(item, signal);
                for (const candidate of result.candidates) candidates.push(candidate);
                for (const report of result.reports) reports.push(report);
            }
            catch (error) {
                reports.push(signal.aborted
                    ? { name: item.name, reason: "unprocessed" }
                    : { name: item.name, reason: "failed", error: i18n.failure(error) });
            }
            status.completed++;
        }
    }
    finally {
        paperDialogState.finishProgress(status);
    }
    return { candidates, reports };
}

type Commit = (input: PaperImport) => Promise<PaperImportResult>;
type ConfirmedImport = PaperImportResult & { generation: number };
type ConfirmOptions = { parentId?: string; commit?: Commit; reports?: PaperReport[] };
export async function confirmImport(candidates: PaperCandidate[], source: HistorySource, {
    parentId, commit = input => window.api.papers.writeBibliographies(input, source), reports
}: ConfirmOptions = {}): Promise<ConfirmedImport | null> {
    const api = window.api.papers;
    if (!candidates.length) return null;
    while (true) {
        const { matches, generation } = await api.duplicates(candidates);
        const choices: ImportChoice[] | null = matches.some(entries => entries.length)
            ? await paperDialogState.chooseDuplicates(candidates, matches)
            : candidates.map(candidate => ({ action: "create", candidate }));
        if (!choices || choices.every(choice => choice.action === "skip")) return null;
        while (true) {
            const comparisons = await supplements(candidates, choices);
            if (!comparisons) break;
            const patches = comparisons.length ? await paperDialogState.comparePapers(comparisons) : [];
            try {
                const result = await write(() => commit({ generation, choices, patches, parentId }));
                return { ...result, generation };
            }
            catch (error) {
                const failure = i18n.failure(error);
                if (failure.kind === "paper-preview-changed") continue;
                if (!reports) throw error;
                for (const [index, choice] of choices.entries()) {
                    if (choice.action !== "skip") reports.push({ name: candidates[index].name, reason: "failed", error: failure });
                }
                return null;
            }
        }
    }
}

export async function finishImport(acquired: PaperAcquisition, result: ConfirmedImport | null, source: HistorySource,
    select: (ids: string[], single: boolean) => Promise<void>): Promise<void> {
    const { candidates, reports } = acquired;
    if (result) {
        if (preferences.values.papers.downloadPDF) void downloadFullTexts(result, candidates, source);
        if (result.pageIds.length) await select(result.pageIds, result.pageIds.length === 1 && !reports.some(report =>
            report.reason === "failed" || report.reason === "unprocessed" || report.reason === "bibtexSyntax"));
    }
    await paperDialogState.showPaperReport(reports);
}

async function downloadFullTexts({ created, generation }: ConfirmedImport, candidates: PaperCandidate[], source: HistorySource): Promise<void> {
    for (const { index, pageId, hasPDF } of created) {
        if (!preferences.values.papers.downloadPDF) break;
        const url = candidates[index].fullTextURL;
        if (!hasPDF && url && !await fetchFullText(pageId, { url, generation }, source)) return;
    }
}

type Download = { url: string; generation: number };
type Transfer = Download & ({ state: "downloading" } | { state: "failed"; error: FailureInfo });
export const paperTransfers = new SvelteMap<string, Transfer>();
// A closed workspace ends the rest of the batch as well.
export async function fetchFullText(pageId: string, { url, generation }: Download, source: HistorySource): Promise<boolean> {
    const previous = paperTransfers.get(pageId);
    if (previous && previous.generation > generation) return false;
    if (previous?.generation === generation && previous.state === "downloading") return true;

    const api = window.api;
    const pending = { url, generation, state: "downloading" } as const;
    paperTransfers.set(pageId, pending);
    let fileId: string | null = null;
    try {
        const id = await api.papers.downloadPDF(url, generation);
        if (!id) return false;
        fileId = id;
        await write(() => api.papers.attachFile(pageId, "paper_files", id, source, generation));
    }
    catch (problem) {
        const error = i18n.failure(problem);
        if (error.kind === "workspace-not-ready") return false;
        if (paperTransfers.get(pageId) === pending) {
            paperTransfers.set(pageId, { url, generation, state: "failed", error });
        }
    }
    finally {
        if (paperTransfers.get(pageId) === pending) paperTransfers.delete(pageId);
        if (fileId) await api.attachments.releaseHandoffs([fileId]).catch(() => {});
    }
    return true;
}