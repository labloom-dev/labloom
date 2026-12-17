import { type AuthorName } from "../../../shared/papers/authorNames";
import { type Bibliography, type BibliographyField } from "../../../shared/papers/bibliography";
import { type BibliographyPatch, type ImportChoice, type PaperBibliography, type PaperCandidate, type PaperMatch, type PaperReport, type PaperTarget } from "../../../shared/papers/import";
import { type TranslationKey } from "../../../shared/i18n";

export type FieldChange = { field: BibliographyField; value: string; authorNames?: AuthorName[] };
export type PaperComparison = {
    target: PaperTarget;
    inputIndex?: number;
    name?: string;
    expected: Bibliography;
    changes: FieldChange[];
    files: { id: string; name: string }[];
};

class Progress {
    completed = $state(0);
    name = $state("");
    readonly controller = new AbortController();

    constructor(readonly title: TranslationKey, readonly total: number | undefined, readonly cancellable: boolean) {}
}

export type PatchSelection = BibliographyPatch & { inputIndex?: number };
export type ImportPlacement = { parentId?: string; independent?: boolean };
type PaperDialog = { kind: "placement"; parentId: string; resolve: (value: ImportPlacement | null) => void } | { kind: "identifier"; resolve: (value: string[] | null) => void } | { kind: "progress"; progress: Progress } | {
    kind: "duplicates"; candidates: PaperCandidate[]; matches: PaperMatch[][]; resolve: (value: ImportChoice[] | null) => void;
} | {
    kind: "compare"; comparisons: PaperComparison[]; refresh: boolean; resolve: (value: PatchSelection[] | null) => void;
} | {
    kind: "references"; papers: PaperBibliography[]; preserveOrder: boolean; resolve: () => void;
} | {
    kind: "report"; title: TranslationKey; reports: PaperReport[]; retry?: boolean; resolve: (retry: boolean) => void;
};
class PaperDialogs {
    current = $state.raw<PaperDialog | null>(null);
}
export const paperDialogs = new PaperDialogs();

export function enterIdentifiers(): Promise<string[] | null> {
    return new Promise(resolve => paperDialogs.current = { kind: "identifier", resolve });
}

export function choosePlacement(parentId: string): Promise<ImportPlacement | null> {
    return new Promise(resolve => paperDialogs.current = { kind: "placement", parentId, resolve });
}

export function progress(title: TranslationKey, total?: number, cancellable = true): Progress {
    const state = new Progress(title, total, cancellable);
    paperDialogs.current = { kind: "progress", progress: state };
    return state;
}

export function finishProgress(state: Progress): void {
    if (paperDialogs.current?.kind === "progress" && paperDialogs.current.progress === state) paperDialogs.current = null;
}

export function chooseDuplicates(candidates: PaperCandidate[], matches: PaperMatch[][]): Promise<ImportChoice[] | null> {
    return new Promise(resolve => paperDialogs.current = { kind: "duplicates", candidates, matches, resolve });
}

export function comparePapers(comparisons: PaperComparison[], refresh = false): Promise<PatchSelection[] | null> {
    return new Promise(resolve => paperDialogs.current = { kind: "compare", comparisons, refresh, resolve });
}

export function showReferencePreview(papers: PaperBibliography[], preserveOrder: boolean): Promise<void> {
    return new Promise(resolve => paperDialogs.current = { kind: "references", papers, preserveOrder, resolve });
}

export function showPaperReport(reports: PaperReport[], title: TranslationKey = "bibliography.results", retry = false): Promise<boolean> {
    if (!reports.length) return Promise.resolve(false);
    return new Promise(resolve => paperDialogs.current = { kind: "report", title, reports, retry, resolve });
}