import { commandIcons } from "../utils/commandIcons";
import { LabloomError } from "../../../shared/failure";
import { type PaperExportScope } from "../../../shared/papers/import";
import * as i18n from "../../i18n.svelte";
import { type MenuItem } from "../base/Menu.svelte";
import * as feedback from "./feedback.svelte";
import * as paperDialogState from "./paperDialogState.svelte";
import { paperTask } from "./paperImport";
import { saveAll } from "./pageSessions";

export type PaperExportCommand = "exportBibTeX" | "generateBibliography";
const viewScopes = new Map<string, () => PaperExportScope>();
export function registerPaperScope(tabId: string, current: () => PaperExportScope): () => void {
    viewScopes.set(tabId, current);
    return () => viewScopes.delete(tabId);
}

export function viewPaperScope(tabId: string): PaperExportScope | undefined {
    return viewScopes.get(tabId)?.();
}
export function bibliographyActions(scope: () => PaperExportScope, disabled = false): MenuItem[] {
    return (["exportBibTeX", "generateBibliography"] as const).map(command => ({
        label: i18n.commandLabel(command), icon: commandIcons[command], disabled, onselect: () => exportPapers(command, scope())
    }));
}

export function exportPapers(command: PaperExportCommand, scope: PaperExportScope): void {
    void feedback.perform(() => paperTask(async () => {
        if (!await saveAll()) return;
        const api = window.api.papers;
        if (command === "exportBibTeX") {
            await paperDialogState.showPaperReport(await api.exportBibTeX(scope), "bibliography.exportResults");
            return;
        }
        const papers = await api.referencePapers(scope);
        if (!papers.length) throw new LabloomError({ kind: "paper-export-empty" });
        await paperDialogState.showReferencePreview(papers, scope.kind === "references");
    }));
}