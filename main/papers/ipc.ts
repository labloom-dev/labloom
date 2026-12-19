import { app, dialog, shell, type BrowserWindow } from "electron";
import typia from "typia";
import { papersChannels, type PapersAPI } from "../../shared/papers/ipc";
import { invalid, register, route, type Routes } from "../ipc";
import * as papers from "../knowledge/papers";
import * as bibliography from "../knowledge/bibliography";
import { exportBibTeX } from "../../shared/papers/bibtexExport";
import { exportScope, saveBibliographyFile } from "./export";
import { localPDFCandidate } from "./pdf";
import { readBibTeX } from "./readBibTeX";
import { t } from "../ui/i18n";
import { fetchPaperMetadata, paperUserAgent } from "./metadata";
import * as workspace from "../workspaceState";
import { attachmentProgress } from "../../shared/attachments/ipc";
import { download } from "../attachments/service";
import { LabloomError } from "../../shared/failure";

type Args<Key extends keyof typeof papersChannels> = Parameters<PapersAPI[Key]>;

function inWorkspace(generation: number): boolean {
    return workspace.ready() && workspace.requireWorkspace().generation === generation;
}

export function registerPapersIPCs(window: BrowserWindow): void {
    const pending = new Map<string, AbortController>();
    async function acquire<T>(key: string, load: (signal: AbortSignal, session: workspace.WorkspaceState) => Promise<T>): Promise<T> {
        const session = workspace.requireWorkspace(), controller = new AbortController();
        if (pending.has(key)) throw new LabloomError({ kind: "invalid-argument" });
        pending.set(key, controller);
        try {
            const value = await load(AbortSignal.any([controller.signal, session.controller.signal]), session);
            if (!workspace.isCurrent(session)) throw new LabloomError({ kind: "workspace-not-ready" });
            return value;
        }
        catch (error) {
            if (controller.signal.aborted) throw new LabloomError({ kind: "paper-import-cancelled" });
            if (!workspace.isCurrent(session)) throw new LabloomError({ kind: "workspace-not-ready" });
            throw error;
        }
        finally {
            pending.delete(key);
        }
    }
    window.webContents.once("destroyed", () => {
        for (const controller of pending.values()) controller.abort();
    });
    const routes = {
        exportBibTeX: route(typia.createAssert<Args<"exportBibTeX">>(invalid), async scope => {
            const session = workspace.requireWorkspace(), papers = exportScope(scope);
            if (!papers.length) throw new LabloomError({ kind: "paper-export-empty" });
            const destination = await dialog.showSaveDialog(window, { defaultPath: t("bibliography.exportedItems") + ".bib",
                filters: [{ name: t("bibliography.bibtex"), extensions: ["bib"] }] });
            if (destination.canceled || !destination.filePath) return [];
            if (!workspace.isCurrent(session)) throw new LabloomError({ kind: "workspace-not-ready" });
            const result = exportBibTeX(papers);
            await saveBibliographyFile(destination.filePath, result.text);
            return result.warnings.map(warning => ({ ...warning, reason: "missingFields" as const }));
        }),
        referencePapers: route(typia.createAssert<Args<"referencePapers">>(invalid), exportScope),
        saveReferences: route(typia.createAssert<Args<"saveReferences">>(invalid), async text => {
            const destination = await dialog.showSaveDialog(window, { defaultPath: t("bibliography.references") + ".txt",
                filters: [{ name: t("bibliography.textFile"), extensions: ["txt"] }] });
            if (destination.canceled || !destination.filePath) return false;
            await saveBibliographyFile(destination.filePath, text);
            return true;
        }),
        chooseBibTeX: route(typia.createAssert<Args<"chooseBibTeX">>(invalid), async () => {
            const selected = await dialog.showOpenDialog(window, { properties: ["openFile", "multiSelections"],
                filters: [{ name: t("bibliography.bibtex"), extensions: ["bib"] }] });
            return selected.canceled ? [] : selected.filePaths;
        }),
        recognizePDF: route(typia.createAssert<Args<"recognizePDF">>(invalid), (id, key) => acquire(key, (signal, session) => {
            const [file] = papers.files([id]);
            if (!file || file.mediaType !== "application/pdf") throw new LabloomError({ kind: "attachment-pdf-required" });
            return localPDFCandidate(file, app.getVersion(), session.fetchAttachment, signal);
        })),
        readBibTeX: route(typia.createAssert<Args<"readBibTeX">>(invalid), (path, key) =>
            acquire(key, signal => readBibTeX(path, signal))),
        metadata: route(typia.createAssert<Args<"metadata">>(invalid), (doi, key) =>
            acquire(key, (signal, session) => fetchPaperMetadata(doi, app.getVersion(), session.fetchAttachment, signal))),
        cancelAcquisition: route(typia.createAssert<Args<"cancelAcquisition">>(invalid), key => pending.get(key)?.abort()),
        duplicates: route(typia.createAssert<Args<"duplicates">>(invalid), bibliography.findDuplicates),
        bibliographies: route(typia.createAssert<Args<"bibliographies">>(invalid), ids => bibliography.bibliographies(ids)),
        writeBibliographies: route(typia.createAssert<Args<"writeBibliographies">>(invalid), bibliography.writeBibliographies),
        pdfDownload: route(typia.createAssert<Args<"pdfDownload">>(invalid), papers.pdfDownload),
        findPDF: route(typia.createAssert<Args<"findPDF">>(invalid), (pageId, generation, key) => {
            if (!inWorkspace(generation)) throw new LabloomError({ kind: "workspace-not-ready" });
            return acquire(key, (signal, session) => papers.findPDF(pageId, app?.getVersion() ?? "0.0.0", session.fetchAttachment, signal));
        }),
        downloadPDF: route(typia.createAssert<Args<"downloadPDF">>(invalid), (url, generation, key?: string) => {
            if (!inWorkspace(generation)) return null;
            const id = key ?? crypto.randomUUID();
            let last = -Infinity;
            return acquire(id, signal => download(url, {
                expectedType: "application/pdf", userAgent: app ? paperUserAgent(app.getVersion()) : undefined, signal,
                progress(bytes, total) {
                    const now = performance.now();
                    if (!key || now - last < 80 && bytes !== total || window.webContents.isDestroyed()) return;
                    last = now;
                    window.webContents.send(attachmentProgress, { id, bytes, total });
                }
            }));
        }),
        importPrepared: route(typia.createAssert<Args<"importPrepared">>(invalid), papers.importPrepared),
        attachImported: route(typia.createAssert<Args<"attachImported">>(invalid), papers.attachImported),
        attachFile: route(typia.createAssert<Args<"attachFile">>(invalid), (pageId, attributeId, fileId, source, generation?: number) => {
            if (generation === undefined || inWorkspace(generation)) papers.attachFile(pageId, attributeId, fileId, source);
        }),
        files: route(typia.createAssert<Args<"files">>(invalid), papers.files),
        openFile: route(typia.createAssert<Args<"openFile">>(invalid), async id => {
            const error = await shell.openPath(papers.externalPath(id));
            if (error) throw new LabloomError({ kind: "attachment-open-failed", diagnostic: error });
        }),
        resources: route(typia.createAssert<Args<"resources">>(invalid), papers.resources),
        annotationPaper: route(typia.createAssert<Args<"annotationPaper">>(invalid), papers.annotationPaper),
        readFile: route(typia.createAssert<Args<"readFile">>(invalid), papers.read),
        unlockPDF: route(typia.createAssert<Args<"unlockPDF">>(invalid), papers.unlockPDF),
        changeAnnotation: route(typia.createAssert<Args<"changeAnnotation">>(invalid), papers.changeAnnotation),
        moveAnnotation: route(typia.createAssert<Args<"moveAnnotation">>(invalid), papers.moveAnnotation),
        position: route(typia.createAssert<Args<"position">>(invalid), papers.position),
        deleteAnnotation: route(typia.createAssert<Args<"deleteAnnotation">>(invalid), papers.deleteAnnotation),
        prepareAnnotation: route(typia.createAssert<Args<"prepareAnnotation">>(invalid), papers.prepareAnnotation),
        annotate: route(typia.createAssert<Args<"annotate">>(invalid), papers.annotate)
    } satisfies Routes<PapersAPI>;
    const contents = window.webContents;
    register(contents, papersChannels, routes);
}