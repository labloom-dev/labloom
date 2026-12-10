import { type HistorySource } from "../../../shared/history/ipc";
import { type PaperCandidate } from "../../../shared/papers/import";
import * as libraryImport from "./libraryImport.svelte";
import * as paperDialogState from "./paperDialogState.svelte";
import { acquire, acquireMetadata, paperTask } from "./paperImport";

export function lookupMetadata(doi: string, signal: AbortSignal): Promise<PaperCandidate> {
    return acquireMetadata(signal, request => window.api.papers.metadata(doi, request));
}

export function importIdentifiers(source: HistorySource, select?: (ids: string[]) => Promise<void>): Promise<void> {
    return paperTask(async () => {
        const identifiers = await paperDialogState.enterIdentifiers();
        if (!identifiers?.length) return;
        const items = identifiers.map(doi => ({ name: doi }));
        const acquired = await acquire("command.addByIdentifier", items,
            async ({ name }, signal) => ({ candidates: [await lookupMetadata(name, signal)], reports: [] }));
        await libraryImport.importAcquired(acquired, source, select);
    });
}