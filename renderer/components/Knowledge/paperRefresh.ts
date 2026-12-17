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
        const metadata = new Map<string, PaperCandidate>();
        const { reports } = await acquire("command.refreshBibliography", selected.map(paper => ({
            id: paper.id, name: paper.fields.title || paper.fields.paper_doi!, doi: paper.fields.paper_doi!
        })), async ({ id, doi }, signal) => {
            metadata.set(id, await lookupMetadata(doi, signal));
            return { candidates: [], reports: [] };
        });
        const unavailable: PaperReport[] = [];
        while (metadata.size) {
            const current = await api.bibliographies([...metadata.keys()]), visible = new Map(current.map(paper => [paper.id, paper]));
            for (const [id, item] of metadata) {
                const saved = visible.get(id);
                if (saved?.fields.paper_doi === item.source.identity?.id && saved) continue;
                unavailable.push({ name: item.name, reason: "failed", error: { kind: saved ? "paper-preview-changed" : "paper-unavailable" } });
                metadata.delete(id);
            }
            const available = current.filter(paper => metadata.has(paper.id));
            if (!available.length) break;
            const patches = await paperDialogState.comparePapers(available.map(({ id, fields }) => ({
                target: { kind: "paper", id }, expected: fields, changes: differences(fields, metadata.get(id)!), files: []
            })), true);
            if (!patches?.length) break;
            try {
                await write(() => api.writeBibliographies({ generation, choices: [], patches }, source));
                break;
            }
            catch (error) {
                if (i18n.failure(error).kind !== "paper-preview-changed") throw error;
            }
        }
        await paperDialogState.showPaperReport([...reports, ...unavailable], "bibliography.refreshResults");
    });
}