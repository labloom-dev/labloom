import { type FailureInfo } from "../failure";
import { type AttributeValue } from "../types/attributes";
import { type AuthorName } from "./authorNames";
import { type Bibliography, type BibliographyField } from "./bibliography";

export type SourceIdentity = { kind: "doi" | "feed"; id: string };
export type PaperCandidate = {
    name: string;
    fields: Bibliography;
    source: {
        kind: "doi" | "pdf" | "bibtex" | "feed";
        raw: AttributeValue;
        identity?: SourceIdentity;
    };
    fileIds?: string[];
    fullTextURL?: string;
    authorNames?: AuthorName[];
};

export type PaperTarget = { kind: "paper"; id: string } | { kind: "candidate"; index: number };
export type DuplicateReason = "source" | "doi" | "title";
export type PaperMatch = { target: PaperTarget; title: string; reasons: DuplicateReason[] };
export type DuplicateCheck = { generation: number; matches: PaperMatch[][] };

export type ImportChoice = { action: "create"; candidate: PaperCandidate } | { action: "use"; target: PaperTarget } | { action: "skip" };
export type BibliographyPatch = {
    target: PaperTarget;
    expected: Bibliography;
    fields: Bibliography;
    fileIds?: string[];
    authorNames?: AuthorName[];
};
export type PaperImport = {
    generation: number;
    choices: ImportChoice[];
    patches: BibliographyPatch[];
    parentId?: string;
    independent?: boolean;
};
export type PaperImportResult = { pageIds: string[]; targets?: (string | null)[]; created: { index: number; pageId: string; hasPDF: boolean }[] };
export type PaperBibliography = { id: string; fields: Bibliography; fileIds: string[]; authorNames?: AuthorName[] };
export type PaperReport = {
    name: string;
    reason: "created" | "reused" | "supplemented" | "attached" | "skipped" | "dependencyFailed" | "failed" | "unprocessed" | "unidentified" | "bibtexFile" | "bibtexSyntax" | "missingFields";
    error?: FailureInfo;
    pageId?: string;
    fileId?: string;
    line?: number;
    fields?: BibliographyField[];
    warnings?: PaperReport[];
};
export type PaperExportScope = { kind: "papers"; ids: string[] } | { kind: "references"; pageId: string };
export type PaperAcquisition = { candidates: PaperCandidate[]; reports: PaperReport[] };

export function targetKey(target: PaperTarget): string {
    return target.kind === "paper" ? target.id : String(target.index);
}