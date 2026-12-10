import { SvelteMap } from "svelte/reactivity";
import { type HistorySource } from "../../../shared/history/ipc";
import { type PaperAcquisition } from "../../../shared/papers/import";
import * as i18n from "../../i18n.svelte";
import { openDestination, openPage } from "../layout/navigation";
import * as feedback from "./feedback.svelte";
import { acquire, acquireMetadata, confirmImport, finishImport, paperTask } from "./paperImport";
import { write } from "./pageSessions";

export const importedPages = new SvelteMap<string, string[]>();
type ImportOptions = { pageId?: string; paths?: string[]; select?: (ids: string[]) => Promise<void> };

async function attachFiles(source: HistorySource, pageId: string, paths?: string[]): Promise<void> {
    const api = window.api, selected = paths ?? await api.attachments.choose("pdf");
    if (!selected.length) return;
    const { files, failures } = await api.attachments.stagePaths(selected, !paths);
    const ids = files.map(file => file.id);
    if (ids.length) {
        try {
            await write(() => api.papers.importPrepared(ids, source, pageId));
        }
        catch (error) {
            failures.push(...files.map(file => ({ name: file.originalName, error: i18n.failure(error) })));
        }
        finally {
            await api.attachments.releaseHandoffs(ids);
        }
    }
    if (failures.length) feedback.knowledgeState.error = { kind: "import-failed", diagnostic: failures.map(f => f.name + i18n.t("dialog.join") + i18n.message(f.error)).join("\n") };
}

export async function importPaperFiles(source: HistorySource, options: ImportOptions): Promise<void> {
    if (options.pageId) {
        await attachFiles(source, options.pageId, options.paths);
        return;
    }
    await paperTask(async () => {
        const api = window.api, paths = options.paths ?? await api.attachments.choose("pdf");
        if (!paths.length) return;
        const handoffs: string[] = [];
        try {
            const acquired = await acquire("bibliography.importingPDF", paths.map(path => ({ name: fileName(path), path })), async ({ path }, signal) => {
                const { files, failures } = await api.attachments.stagePaths([path], true);
                for (const file of files) handoffs.push(file.id);
                const result = files[0] ? await acquireMetadata(signal, request => api.papers.recognizePDF(files[0].id, request))
                    : { candidates: [], reports: [] };
                result.reports.push(...failures.map(({ name, error }) => ({ name, error, reason: "failed" as const })));
                return result;
            });
            await importAcquired(acquired, source, options.select);
        }
        finally {
            if (handoffs.length) await api.attachments.releaseHandoffs(handoffs);
        }
    });
}

export function importPapers(source: HistorySource, options: ImportOptions = {}): Promise<void> {
    return importPaperFiles(source, options);
}

export function importBibTeX(source: HistorySource, select?: ImportOptions["select"]): Promise<void> {
    return paperTask(async () => {
        const api = window.api.papers, files = await api.chooseBibTeX();
        if (!files.length) return;
        const acquired = await acquire("command.importBibTeX", files.map(path => ({ name: fileName(path), path })),
            ({ path }, signal) => acquireMetadata(signal, request => api.readBibTeX(path, request)));
        await importAcquired(acquired, source, select);
    });
}

function fileName(path: string): string {
    return path.split(/[\\/]/).at(-1) ?? path;
}

export async function importAcquired(acquired: PaperAcquisition, source: HistorySource, select?: ImportOptions["select"]): Promise<void> {
    const result = await confirmImport(acquired.candidates, source, {
        parentId: source.kind === "page" ? source.id : undefined, reports: acquired.reports
    });
    await finishImport(acquired, result, source, async (pages, single) => {
        if (select) await select(pages);
        else if (!single) importedPages.set(openDestination("papers").id, pages);
        if (single) openPage(pages[0]);
    });
}