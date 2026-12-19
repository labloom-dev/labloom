import { type PaperAcquisition, type PaperBibliography, type PaperCandidate, type PaperExportScope, type PaperReport, type PaperImport, type PaperImportResult, type DuplicateCheck } from "./import";
import { type HistorySource } from "../history/ipc";
import { type CommitResult } from "../types/content";
import { type AttributeValue } from "../types/attributes";
import { type AnnotationInput, type AnnotationMode, type AnnotationPosition, type AnnotationPaper, type Attachment, type PaperResources, type ReadingPosition } from "../types/papers";
import { type Channels } from "../ipc/contract";
import { type tags } from "typia";

type SelectedAnnotation = Omit<AnnotationInput, "rectangles"> & { rectangles: AnnotationInput["rectangles"] & tags.MinItems<1> };

export type PDFDownload = { url: string | null; canFind: boolean; generation: number };

export type PapersAPI = {
    duplicates(candidates: PaperCandidate[]): Promise<DuplicateCheck>;
    bibliographies(ids: string[]): Promise<PaperBibliography[]>;
    writeBibliographies(input: PaperImport, source: HistorySource): Promise<PaperImportResult>;
    exportBibTeX(scope: PaperExportScope): Promise<PaperReport[]>;
    referencePapers(scope: PaperExportScope): Promise<PaperBibliography[]>;
    saveReferences(text: string): Promise<boolean>;
    chooseBibTeX(): Promise<string[]>;
    recognizePDF(id: string, request: string): Promise<PaperAcquisition>;
    readBibTeX(path: string, request: string): Promise<PaperAcquisition>;
    metadata(doi: string, request: string): Promise<PaperCandidate>;
    cancelAcquisition(request: string): Promise<void>;
    pdfDownload(pageId: string): Promise<PDFDownload | null>;
    findPDF(pageId: string, generation: number, request: string): Promise<string | null>;
    downloadPDF(url: string, generation: number, request?: string): Promise<string | null>;
    importPrepared(ids: string[], source: HistorySource, pageId?: string, initial?: Record<string, AttributeValue>): Promise<string[]>;
    attachImported(ids: string[], pageId: string, attributeId: string, source: HistorySource): Promise<Attachment[]>;
    attachFile(pageId: string, attributeId: string, fileId: string, source: HistorySource, generation?: number): Promise<void>;
    files(ids?: string[]): Promise<Attachment[]>;
    openFile(fileId: string): Promise<void>;
    resources(pageId: string, fileId?: string): Promise<PaperResources>;
    annotationPaper(id: string): Promise<AnnotationPaper>;
    readFile(fileId: string): Promise<Uint8Array>;
    unlockPDF(fileId: string, password: string): Promise<void>;
    changeAnnotation(id: string, color: string, source: HistorySource): Promise<CommitResult>;
    moveAnnotation(id: string, original: AnnotationPosition, anchor: SelectedAnnotation, source: HistorySource, mode: AnnotationMode): Promise<CommitResult>;
    position(pageId: string, fileId: string, value: ReadingPosition): Promise<void>;
    deleteAnnotation(id: string, source: HistorySource, confirmation?: string): Promise<CommitResult>;
    prepareAnnotation(pageId: string, anchor: SelectedAnnotation | string): Promise<boolean>;
    annotate(pageId: string, anchor: SelectedAnnotation, source: HistorySource, color?: string, mode?: AnnotationMode): Promise<string>;
};

export const papersChannels = {
    duplicates: "papers:duplicates",
    bibliographies: "papers:bibliographies",
    writeBibliographies: "papers:write-bibliographies",
    exportBibTeX: "papers:export-bibtex",
    referencePapers: "papers:reference-papers",
    saveReferences: "papers:save-references",
    chooseBibTeX: "papers:choose-bibtex",
    recognizePDF: "papers:recognize-pdf",
    readBibTeX: "papers:read-bibtex",
    metadata: "papers:metadata",
    cancelAcquisition: "papers:cancel-acquisition",
    pdfDownload: "papers:pdf-download",
    findPDF: "papers:find-pdf",
    downloadPDF: "papers:download-pdf",
    importPrepared: "papers:import-prepared",
    attachImported: "papers:attach-imported",
    attachFile: "papers:attach-file",
    files: "papers:files",
    openFile: "papers:open-file",
    resources: "papers:resources",
    annotationPaper: "papers:annotation-paper",
    readFile: "papers:read-file",
    unlockPDF: "papers:unlock-pdf",
    changeAnnotation: "papers:change-annotation",
    moveAnnotation: "papers:move-annotation",
    position: "papers:position",
    deleteAnnotation: "papers:delete-annotation",
    prepareAnnotation: "papers:prepare-annotation",
    annotate: "papers:annotate"
} as const satisfies Channels<PapersAPI>;