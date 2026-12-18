import { type OperationHandle } from "../../../shared/operations";
import { type HistorySource } from "../../../shared/history/ipc";
import { type PaperCandidate, type PaperReport } from "../../../shared/papers/import";
import * as i18n from "../../i18n.svelte";
import { differences } from "./paperComparison";
import * as paperDialogState from "./paperDialogState.svelte";
import { lookupMetadata } from "./identifierImport";
import { acquire, paperTask } from "./paperImport";
import { write } from "./pageSessions";

export function refreshBibliography(ids: string[], source: HistorySource): Promise<void> {
    return paperTask(async () => {
        const api = window.api.papers, { generation } = await api.duplicates([]);
        const selected = (await api.bibliographies(ids)).filter(paper => !!paper.fields.paper_doi);
        if (!selected.length) return;
        const metadata = new Map<string, PaperCandidate>(), jobs = new Map<string, OperationHandle>();
        const { reports } = await acquire("command.refreshBibliography", selected.map(paper => ({
            id: paper.id, name: paper.fields.title || paper.fields.paper_doi!, doi: paper.fields.paper_doi!
        })), async ({ id, doi }, signal, operation) => {
            const paper = await lookupMetadata(doi, signal);
            signal.throwIfAborted();
            jobs.set(id, operation);
            metadata.set(id, paper);
            return { candidates: [], reports: [] };
        });
        const unavailable: PaperReport[] = [];
        try {
            while (metadata.size) {
                const current = await api.bibliographies([...metadata.keys()]), visible = new Map(current.map(paper => [paper.id, paper]));
                for (const [id, item] of metadata) {
                    const saved = visible.get(id), job = jobs.get(id)!;
                    if (!job.signal.aborted) {
                        if (saved?.fields.paper_doi === item.source.identity?.id && saved) continue;
                        const error = { kind: saved ? "paper-preview-changed" as const : "paper-unavailable" as const };
                        unavailable.push({ name: item.name, reason: "failed", error });
                        job.fail(error);
                    }
                    metadata.delete(id);
                }
                const available = current.filter(paper => metadata.has(paper.id));
                if (!available.length) break;
                const patches = await paperDialogState.comparePapers(available.map(({ id, fields }) => ({
                    target: { kind: "paper", id }, expected: fields, changes: differences(fields, metadata.get(id)!), files: []
                })), true);
                if (!patches) break;
                try {
                    await write(async () => {
                        const selected = patches.filter(({ target }) => target.kind === "paper" && !jobs.get(target.id)?.signal.aborted);
                        if (!selected.length) return;
                        for (const { target } of selected) if (target.kind === "paper") jobs.get(target.id)?.writing();
                        await api.writeBibliographies({ generation, choices: [], patches: selected }, source);
                    });
                    for (const id of metadata.keys()) jobs.get(id)!.complete(id);
                    break;
                }
                catch (error) {
                    if (i18n.failure(error).kind !== "paper-preview-changed") throw error;
                    for (const job of jobs.values()) job.reviewAgain();
                }
            }
        }
        catch (error) {
            for (const job of jobs.values()) job.fail(i18n.failure(error));
            throw error;
        }
        finally {
            for (const job of jobs.values()) job.cancel();
        }
        await paperDialogState.showPaperReport([...reports, ...unavailable], "bibliography.refreshResults");
    });
}