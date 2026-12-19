import { definitions } from "../../shared/settings/definitions";
import { fullTextURL } from "../papers/metadata";
import { findPaperPDF } from "../papers/findPDF";
import { omit } from "../../shared/utils/omit";
import { type HistorySource } from "../../shared/history/ipc";
import { paperPageURLs } from "../../shared/papers/identifiers";
import { type PDFDownload } from "../../shared/papers/ipc";
import { eq, sql } from "drizzle-orm";
import { accessSync, constants, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type PDFDocumentLoadingTask, type PDFDocumentProxy, type TextContent, type TextItem } from "pdfjs-dist/types/src/display/api";
import { record, validUUID } from "../../shared/attrs/values";
import { rectangleWithinPage } from "../../shared/content/anchors";
import { annotationColors, type AnnotationColor } from "../../shared/content/annotations";
import { charactersFromTextContent, extractText, PDF_EXTRACTOR_VERSION, type PdfCharacter } from "../../shared/content/pdfText";
import { diagnostic, LabloomError, toFailureInfo } from "../../shared/failure";
import { type AttributeValue } from "../../shared/types/attributes";
import { type CommitResult, type PageRecord } from "../../shared/types/content";
import { type AnnotationInput, type AnnotationMode, type AnnotationPosition, type AnnotationPaper, type Attachment, type PaperAnnotation, type PaperResources, type ReadingPosition } from "../../shared/types/papers";
import { attachmentPath } from "../storage/files";
import { attachments } from "../storage/tables";
import { t } from "../ui/i18n";
import * as workspace from "../workspaceState";
import * as attributes from "./attributes";
import * as commit from "./commit";
import { EditChanges } from "./changes";
import * as edits from "./edits";
import * as data from "./records";

const loadingTasks = new Set<PDFDocumentLoadingTask>();
const documents = new Map<string, Promise<PDFDocumentProxy>>();
type PageText = { bounds: number[]; characters: PdfCharacter[] };
const extracted = new Map<string, PageText | Promise<PageText>>();
export function release(): void {
    for (const task of loadingTasks) void task.destroy().catch(() => { });
    loadingTasks.clear();
    for (const document of documents.values()) void document.then(value => value.loadingTask.destroy()).catch(() => { });
    documents.clear();
    extracted.clear();
}
async function pageText(fileId: string, pageNumber: number): Promise<PageText> {
    const session = workspace.requireWorkspace();
    // Check the managed file size even when the parsed document/page is already cached.
    requirePDF(fileId);
    const data = read(fileId), key = `${fileId}:${pageNumber}`;
    let document = documents.get(fileId);
    if (!document) {
        document = loadPDF(data);
        documents.set(fileId, document);
        void document.catch(() => {
            if (workspace.isCurrent(session)) documents.delete(fileId);
        });
    }
    let result = extracted.get(key);
    if (!result) {
        result = (async () => {
            const loaded = await document;
            if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > loaded.numPages) throw new LabloomError({ kind: "pdf-page-range" });
            const page = await loaded.getPage(pageNumber), content = await page.getTextContent();
            return { bounds: page.view, characters: charactersFromTextContent(content) };
        })();
        extracted.set(key, result);
        const request = result;
        void request.then(text => {
            if (extracted.get(key) === request) extracted.set(key, text);
        }, () => {
            if (extracted.get(key) === request) extracted.delete(key);
        });
    }
    return result;
}

async function loadPDF(data: Uint8Array, password?: string, signal?: AbortSignal): Promise<PDFDocumentProxy> {
    const session = workspace.requireWorkspace();
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    if (!workspace.isCurrent(session)) throw new LabloomError({ kind: "workspace-not-ready" });
    const require = createRequire(join(process.cwd(), "package.json"));
    // import.meta.resolve is available in the app; bundled CJS tests use their project directory.
    const packageFile = typeof import.meta.resolve === "function" ? fileURLToPath(import.meta.resolve("pdfjs-dist/package.json")) : require.resolve("pdfjs-dist/package.json");
    const assets = dirname(packageFile);
    signal?.throwIfAborted();
    const task = getDocument({
        data, password, disableFontFace: true, useSystemFonts: false,
        cMapUrl: `${assets}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${assets}/standard_fonts/`,
        wasmUrl: `${assets}/wasm/`
    });
    loadingTasks.add(task);
    const abort = (): void => {
        void task.destroy().catch(() => {});
    };
    signal?.addEventListener("abort", abort, { once: true });
    try {
        return await task.promise;
    }
    catch (error) {
        await task.destroy();
        throw new LabloomError(toFailureInfo(error), { cause: error });
    }
    finally {
        signal?.removeEventListener("abort", abort);
        loadingTasks.delete(task);
    }
}

function adjacentText(previous: TextItem, item: TextItem): boolean {
    if (previous.hasEOL || previous.dir !== "ltr" || item.dir !== "ltr") return false;
    const [, rise1, , scale1, x1, y1] = previous.transform, [, rise2, , scale2, x2, y2] = item.transform;
    const size = Math.min(Math.abs(scale1), Math.abs(scale2));
    const gap = x2 - x1 - previous.width;
    return size > 0 && !rise1 && !rise2 && Math.abs(y2 - y1) <= size * 0.15 && gap >= -size * 0.15 && gap <= size * 0.12;
}

function identifierText(content: TextContent, links: readonly { url?: string; rect?: number[] }[]): string {
    let text = "", previous: TextItem | undefined;
    for (const item of content.items) {
        if (!("str" in item)) continue;
        // PDF.js can split adjacent glyphs when the font or baseline changes.
        if (previous && !adjacentText(previous, item)) text += previous.hasEOL ? "\n" : " ";
        text += item.str;
        previous = item;
    }
    let characters: PdfCharacter[] | undefined;
    for (const { url, rect } of links) {
        const target = url?.match(/^https?:\/\/(?:dx\.)?doi\.org\/(10\.\d{4,}[^\s?#]+)(?:[?#]|$)/i)?.[1];
        if (!rect || !target || !/[_-]/.test(target)) continue;
        const [x, y, right, top] = rect;
        const printed = extractText(characters ??= charactersFromTextContent(content), [{ x, y, width: right - x, height: top - y }]).trim();
        const visible = printed.match(/^(https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,}[^\r\n]+)$/i);
        // Some publishers draw a separator with a rule instead of a text glyph.
        // The link can fill it in when the rest of the printed identifier agrees.
        if (!visible || !/\s/.test(visible[2])) continue;
        const comparable = (value: string): string => value.toLowerCase().replace(/[\s_-]/g, "");
        if (comparable(visible[2]) === comparable(target)) text = text.replace(printed, () => (visible[1] ?? "") + target);
    }
    return text;
}

export async function inspectPDF(fileId: string, signal: AbortSignal): Promise<{
    info: AttributeValue; xmp: string; text: string;
}> {
    requirePDF(fileId);
    const document = await loadPDF(read(fileId), undefined, signal);
    try {
        const metadata = await document.getMetadata();
        const info = JSON.parse(JSON.stringify(metadata.info ?? {})) as AttributeValue;
        const xmp = metadata.metadata?.getRaw() ?? "";
        const text = [typeof info === "object" && info ? Object.values(info).flatMap(value =>
            typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).filter(part => typeof part === "string") : []).join("\n") : "", xmp];
        for (let number = 1; number <= Math.min(2, document.numPages); number++) {
            signal.throwIfAborted();
            const page = await document.getPage(number);
            const [content, links] = await Promise.all([page.getTextContent(), page.getAnnotations()]);
            text.push(identifierText(content, links));
        }
        signal.throwIfAborted();
        return { info, xmp, text: text.join("\n") };
    }
    finally {
        await document.loadingTask.destroy();
    }
}

export async function unlockPDF(fileId: string, password: string): Promise<void> {
    workspace.requireWorkspace();
    if (typeof password !== "string") throw new LabloomError({ kind: "pdf-invalid-password" });
    requirePDF(fileId);
    const session = workspace.requireWorkspace();
    const document = await loadPDF(read(fileId), password).catch(error => {
        if (workspace.isCurrent(session)) throw error;
        return null;
    });
    if (!document) return;
    const existing = await documents.get(fileId)?.catch(() => null);
    if (existing) {
        await document.loadingTask.destroy();
        return;
    }
    if (!workspace.isCurrent(session)) {
        await document.loadingTask.destroy();
        return;
    }
    documents.set(fileId, Promise.resolve(document));
    for (const key of extracted.keys()) if (key.startsWith(fileId + ":")) extracted.delete(key);
}

function paper(id: string, writable = false): PageRecord {
    const page = data.get(id);
    if (page.kind !== "paper") throw new LabloomError({ kind: "paper-unavailable" });
    if (writable && page.attributes.deleted) throw new LabloomError({ kind: "page-recycled-readonly" });
    return page;
}

export function createReference(paper: { title: string; authors: string; url: string | null; abstract: string; published: string | null; origin: Record<string, string | null> }): string {
    workspace.requireWorkspace();
    return edits.createPage("paper", paper.title, {
        paper_authors: paper.authors, paper_url: paper.url ?? "", paper_abstract: paper.abstract, paper_year: paper.published ?? "", source_snapshot: paper.origin
    }).id;
}

export function state(id: string): "saved" | "recycled" | "missing" {
    workspace.requireWorkspace();
    if (!data.statement("SELECT 1 FROM pages WHERE id=? AND kind='paper'").get(id)) return "missing";
    return data.flags(id).deleted ? "recycled" : "saved";
}

export function files(ids?: string[]): Attachment[] {
    workspace.requireWorkspace();
    if (ids !== undefined && (!Array.isArray(ids) || ids.some(id => !validUUID(id)))) throw new LabloomError({ kind: "attachment-invalid-list" });
    if (ids && !ids.length) return [];
    const rows = workspace.database().select().from(attachments).where(ids ? sql`${attachments.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))` : undefined).all();
    const byId = new Map(rows.map(file => [file.id, file]));
    const localFiles = ids ? ids.map(id => byId.get(id)).filter(file => file !== undefined) : rows;
    return localFiles.map(file => omit(file, "storedName"));
}

function paperFiles(pageId: string): Attachment[] {
    return files(paper(pageId).attributes.paper_files as string[]);
}

function requirePDF(id: string): void {
    if (files([id])[0]?.mediaType !== "application/pdf") throw new LabloomError({ kind: "attachment-pdf-required" });
}

function pdfSource(pageId: string): { url: string | null; pages: string[] } | null {
    if (hasPDF(pageId)) return null;
    const { paper_doi, paper_url, source_snapshot } = paper(pageId).attributes;
    const url = fullTextURL(paper_doi, record(source_snapshot) ? source_snapshot.raw : undefined) ?? null;
    return { url, pages: paperPageURLs(paper_doi, paper_url) };
}

export function pdfDownload(pageId: string): PDFDownload | null {
    const source = pdfSource(pageId);
    return source && { url: source.url, canFind: !!source.pages.length, generation: workspace.requireWorkspace().generation };
}

export async function findPDF(pageId: string, version: string, fetcher: typeof fetch, signal: AbortSignal): Promise<string | null> {
    signal.throwIfAborted();
    const source = pdfSource(pageId);
    return source ? source.url ?? findPaperPDF(source.pages, version, fetcher, signal) : null;
}

export function hasPDF(pageId: string): boolean {
    workspace.requireWorkspace();
    return Boolean(data.statement(`SELECT 1 FROM page_attrs p JOIN pages ON pages.id=p.page_id
        JOIN json_each(p.value) f JOIN attachments a ON a.id=f.value
        WHERE p.page_id=? AND p.attr_id='paper_files' AND pages.kind='paper' AND a.media_type='application/pdf' LIMIT 1`).get(pageId));
}

function append(pageId: string, attributeId: string, files: Attachment[], source?: HistorySource): void {
    const definition = attributes.definition(attributeId), page = data.get(pageId);
    if (definition.type !== "file" && definition.type !== "files") throw new LabloomError({ kind: "attribute-file-required" });
    if (definition.type === "file" && files.length !== 1) throw new LabloomError({ kind: "attribute-single-file" });
    const current = page.attributes[attributeId];
    const value = definition.type === "file" ? files[0].id : [...new Set([...(Array.isArray(current) ? current as string[] : []), ...files.map(file => file.id)])];
    const result = edits.commitEdit({ pageId, batch: 0, blocks: [], attributes: { [attributeId]: value } }, source ?? false);
    if (result.status !== "saved") throw new LabloomError({ kind: "attachment-write-failed" });
    if (!source) commit.invalidate(["page:" + pageId]);
}

export function attachFile(pageId: string, attributeId: string, fileId: string, source: HistorySource): void {
    data.writable(pageId);
    if (source.kind === "page" && source.id !== pageId) data.writable(source.id);
    const file = files([fileId])[0];
    if (!file) throw new LabloomError({ kind: "attachment-unavailable" });
    const value = data.get(pageId).attributes[attributeId];
    if (value === fileId || Array.isArray(value) && value.includes(fileId)) return;
    append(pageId, attributeId, [file], source);
}

function requiredFiles(ids: string[]): Attachment[] {
    const found = files(ids);
    if (found.length !== ids.length) throw new LabloomError({ kind: "attachment-missing" });
    return found;
}

export function attachImported(ids: string[], pageId: string, attributeId: string, source?: HistorySource): Attachment[] {
    workspace.requireWorkspace();
    if (!Array.isArray(ids) || !ids.length) throw new LabloomError({ kind: "attachment-selection-required" });
    return commit.run({ history: false }, () => {
        const localFiles = requiredFiles(ids);
        append(pageId, attributeId, localFiles, source);
        return localFiles;
    });
}

export function importPrepared(ids: string[], source?: HistorySource, pageId?: string, initial: Record<string, AttributeValue> = {}): string[] {
    workspace.requireWorkspace();
    if (!ids.length) return [];
    if (pageId) {
        paper(pageId, true);
        attachImported(ids, pageId, "paper_files", source);
        return ids.map(() => pageId);
    }
    const files = requiredFiles(ids);
    if (files.some(file => file.mediaType !== "application/pdf")) throw new LabloomError({ kind: "import-pdf-only" });
    edits.validateInitial(initial);
    return files.map(file => edits.createPage("paper", basename(file.originalName, extname(file.originalName)), {
        ...initial, paper_files: [file.id], source_snapshot: { originalName: file.originalName }
    }, undefined, source).id);
}

export function read(id: string): Uint8Array {
    workspace.requireWorkspace();
    if (!validUUID(id)) throw new LabloomError({ kind: "attachment-invalid-id" });
    const file = workspace.database().select().from(attachments).where(eq(attachments.id, id)).get();
    if (!file) throw new LabloomError({ kind: "attachment-unavailable" });
    const path = attachmentPath(workspace.root(), file.storedName);
    let data: Buffer;
    try {
        data = readFileSync(path);
    }
    catch (error) {
        throw new LabloomError({ kind: "attachment-read-failed", diagnostic: diagnostic(error) }, { cause: error });
    }
    if (data.length !== file.size) throw new LabloomError({ kind: "attachment-size-changed" });
    return new Uint8Array(data);
}

export function externalPath(id: string): string {
    workspace.requireWorkspace();
    read(id);
    const file = workspace.database().select().from(attachments).where(eq(attachments.id, id)).get()!;
    return attachmentPath(workspace.root(), file.storedName);
}

function annotationDetails(a: Record<string, AttributeValue>): Pick<PaperAnnotation, "pageNumber" | "rectangles" | "quote" | "color"> {
    const localPosition = a.annotation_position;
    if (!record(localPosition) || !Number.isInteger(localPosition.page) || !Array.isArray(localPosition.rects) || typeof a.annotation_color !== "string" || !Object.hasOwn(annotationColors, a.annotation_color)) throw new LabloomError({ kind: "annotation-invalid-position" });
    return {
        pageNumber: Number(localPosition.page), rectangles: localPosition.rects as PaperAnnotation["rectangles"],
        quote: String(a.annotation_quote), color: a.annotation_color as AnnotationColor
    };
}

function annotationData(id: string, title: string, a: Record<string, AttributeValue>, excerpt: string): PaperAnnotation {
    if (typeof a.annotation_file !== "string") throw new LabloomError({ kind: "annotation-invalid-position" });
    return {
        ...annotationDetails(a), id, title, fileId: a.annotation_file, context: String(a.annotation_context),
        extractorVersion: String(a.annotation_extractor), excerpt, hasText: !!excerpt.trim()
    };
}

async function getAnnotation(id: string): Promise<PaperAnnotation> {
    const session = workspace.requireWorkspace(), page = data.get(id);
    if (page.attributes.deleted) throw new LabloomError({ kind: "page-deleted" });
    if (page.kind !== "annotation") throw new LabloomError({ kind: "annotation-invalid-position" });
    const annotation = annotationData(id, page.title, page.attributes, page.excerpt);
    if (annotation.extractorVersion === PDF_EXTRACTOR_VERSION || annotationOwner(id, annotation.fileId)?.attached === 0) return annotation;
    const extracted = await pageText(annotation.fileId, annotation.pageNumber).catch(error => {
        if (workspace.isCurrent(session)) throw error;
        return null;
    });
    if (!extracted || !workspace.isCurrent(session)) return annotation;
    const { characters } = extracted;
    if (!workspace.isCurrent(session)) return annotation;
    const quote = extractText(characters, annotation.rectangles);
    // The page may have changed while PDF extraction was awaiting a worker.
    const current = data.get(id), next = annotationData(id, current.title, current.attributes, current.excerpt);
    if (current.attributes.deleted) throw new LabloomError({ kind: "page-deleted" });
    if (next.fileId !== annotation.fileId || JSON.stringify(next.rectangles) !== JSON.stringify(annotation.rectangles) || next.pageNumber !== annotation.pageNumber) return getAnnotation(id);
    if (annotationOwner(id, next.fileId)?.attached === 0) return next;
    edits.cacheAttributes(id, { annotation_quote: quote, annotation_context: quote, annotation_extractor: PDF_EXTRACTOR_VERSION });
    return { ...next, quote, context: quote, extractorVersion: PDF_EXTRACTOR_VERSION };
}

function annotationOwner(id: string, fileId: string | null): { id: string; title: string; recycled: number; attached: number } | undefined {
    return data.statement(`SELECT p.id,knowledge_text(b.type,b.content) AS title,d.value AS recycled,
        EXISTS(SELECT 1 FROM page_attrs f, json_each(f.value) j
            WHERE f.page_id=p.id AND f.attr_id='paper_files' AND j.value=?) AS attached
        FROM link_refs l CROSS JOIN pages p ON p.id=l.source_id AND p.kind='paper'
        JOIN blocks b ON b.id=p.title_block_id JOIN page_attrs d ON d.page_id=p.id AND d.attr_id='deleted'
        WHERE l.target_kind='page' AND l.target_id=? AND l.source_kind='page' AND l.source_field='paper_annotations'`).get(fileId, id) as ReturnType<typeof annotationOwner>;
}

function readablePDF(file: typeof attachments.$inferSelect | undefined): boolean {
    if (!file || file.mediaType !== "application/pdf") return false;
    try {
        const path = attachmentPath(workspace.root(), file.storedName), stat = statSync(path);
        if (!stat.isFile() || stat.size !== file.size) return false;
        accessSync(path, constants.R_OK);
        return true;
    }
    catch {
        return false;
    }
}

function annotationFile(values: Record<string, AttributeValue>): string | null {
    const { annotation_file: file, annotation_position: position } = values;
    if (typeof file === "string") return file;
    if (file === null && record(position) && position.attachmentRemoved === true) return null;
    throw new LabloomError({ kind: "annotation-invalid-position" });
}

export function annotationPaper(id: string): AnnotationPaper {
    if (data.header(id).kind !== "annotation") throw new LabloomError({ kind: "annotation-unavailable" });
    const values = data.valuesFor([id]).get(id)!, fileId = annotationFile(values);
    const annotation = annotationDetails(values), owner = annotationOwner(id, fileId);
    let attachment: AnnotationPaper["attachment"] = { id: null, name: null, readable: false };
    if (fileId !== null) {
        const file = workspace.database().select().from(attachments).where(eq(attachments.id, fileId)).get();
        attachment = { id: fileId, name: file?.originalName ?? null, readable: (!owner || !!owner.attached) && readablePDF(file) };
    }
    const status = !values.deleted ? "active" : values.recycle_reason === "unreachable" ? "unreachable" : "manual";
    return {
        paper: owner ? { id: owner.id, title: owner.title, recycled: !!owner.recycled } : null,
        attachment,
        annotation: { pageNumber: annotation.pageNumber, excerpt: annotation.quote, color: annotation.color, status }
    };
}

export async function resources(pageId: string, fileId?: string): Promise<PaperResources> {
    const session = workspace.requireWorkspace();
    const page = paper(pageId), attached = page.attributes.paper_files as string[], localFiles = files(attached);
    const available = localFiles.filter(file => file.mediaType === "application/pdf" && (!fileId || file.id === fileId)).map(file => file.id);
    const members = page.attributes.paper_annotations as string[];
    const result: PaperResources = { files: localFiles, annotations: [], removedAnnotations: [] };
    if (!members.length) return result;
    const stored = data.statement(`SELECT a.id, a.children, d.value AS deleted, f.value AS fileId, knowledge_text(b.type,b.content) AS title
        FROM json_each(?) j JOIN pages a ON a.id=j.value AND a.kind='annotation'
        JOIN blocks b ON b.id=a.title_block_id
        JOIN page_attrs d ON d.page_id=a.id AND d.attr_id='deleted'
        JOIN page_attrs f ON f.page_id=a.id AND f.attr_id='annotation_file'
        LEFT JOIN page_attrs r ON r.page_id=a.id AND r.attr_id='recycle_reason'
        WHERE (d.value=0 OR (?=1 AND r.value='unreachable'))
            AND (f.value IS NULL OR f.value NOT IN (SELECT value FROM json_each(?)) OR f.value IN (SELECT value FROM json_each(?)))
        ORDER BY j.key`).all(JSON.stringify(members), Number(!!page.attributes.deleted), JSON.stringify(attached), JSON.stringify(available)) as {
        id: string; children: string; deleted: number; fileId: string | null; title: string;
    }[];
    const values = data.valuesFor(stored.map(row => row.id));
    const excerpts = data.bodyExcerpts(stored.map(row => ({ id: row.id, children: JSON.parse(row.children) as string[] })));
    const attachedIds = new Set(attached);
    const { annotations, removedAnnotations } = result;
    for (const { id, deleted, title, fileId } of stored) {
        if (!workspace.isCurrent(session)) return result;
        const attrs = values.get(id)!, excerpt = excerpts.get(id) ?? "";
        if (fileId === null || !attachedIds.has(fileId)) {
            removedAnnotations.push({ ...annotationDetails(attrs), id, excerpt, hasText: !!excerpt.trim() });
            continue;
        }
        const entry = annotationData(id, title, attrs, excerpt);
        if (deleted || entry.extractorVersion === PDF_EXTRACTOR_VERSION) {
            annotations.push(entry);
            continue;
        }
        try {
            annotations.push(await getAnnotation(id));
        }
        catch (error) {
            if (!workspace.isCurrent(session)) return result;
            if (["pdf-password-required", "pdf-password-incorrect"].includes(toFailureInfo(error).kind)) annotations.push({ ...entry, quote: "", context: "" });
            else if (toFailureInfo(error).kind === "page-deleted" || toFailureInfo(error).kind === "page-unavailable") continue;
            else throw error;
        }
    }
    return result;
}

function checkSelection(pageId: string, value: AnnotationInput): void {
    paper(pageId, true);
    if (!record(value) || !validUUID(value.fileId) || !Number.isInteger(value.pageNumber) || value.pageNumber < 1 || !Array.isArray(value.rectangles) || !value.rectangles.length || typeof value.quote !== "string" || typeof value.context !== "string" || typeof value.extractorVersion !== "string") throw new LabloomError({ kind: "annotation-invalid-input" });
    const file = paperFiles(pageId).find(file => file.id === value.fileId);
    if (!file) throw new LabloomError({ kind: "paper-file-removed" });
    if (file.mediaType !== "application/pdf") throw new LabloomError({ kind: "attachment-pdf-required" });
}

export async function prepareAnnotation(pageId: string, input: AnnotationInput | string): Promise<boolean> {
    const session = workspace.requireWorkspace();
    try {
        if (typeof input === "string") {
            if (!(paper(pageId, true).attributes.paper_annotations as string[]).includes(input)) throw new LabloomError({ kind: "annotation-unavailable" });
            await getAnnotation(input);
        }
        else {
            checkSelection(pageId, input);
            await pageText(input.fileId, input.pageNumber);
        }
        return workspace.isCurrent(session);
    }
    catch (error) {
        if (workspace.isCurrent(session)) throw error;
        return false;
    }
}

function selectionFromCache(value: AnnotationInput, mode?: AnnotationMode): AnnotationInput {
    const text = extracted.get(value.fileId + ":" + value.pageNumber);
    if (!text || text instanceof Promise) throw new LabloomError({ kind: "annotation-invalid-input" });
    const { bounds, characters } = text;
    for (const rect of value.rectangles) if (!record(rect) || !rectangleWithinPage(rect, bounds)) throw new LabloomError({ kind: "annotation-outside-page" });
    const rectangles = value.rectangles.map(({ x, y, width, height }) => ({ x, y, width, height })), quote = extractText(characters, rectangles);
    if (mode === "text" && !quote.trim()) throw new LabloomError({ kind: "annotation-invalid-input" });
    return { fileId: value.fileId, pageNumber: value.pageNumber, rectangles, quote, context: quote, extractorVersion: PDF_EXTRACTOR_VERSION };
}

export function changeAnnotation(id: string, color: string, source: HistorySource): CommitResult {
    workspace.requireWorkspace();
    if (!Object.hasOwn(annotationColors, color)) throw new LabloomError({ kind: "annotation-invalid-color" });
    if (data.header(id).kind !== "annotation") throw new LabloomError({ kind: "annotation-unavailable" });
    return edits.commitEdit({ pageId: id, batch: 0, blocks: [], attributes: { annotation_color: color } }, source);
}

function samePosition(current: AnnotationPosition, original: AnnotationPosition): boolean {
    return current.fileId === original.fileId && current.pageNumber === original.pageNumber
        && current.rectangles.length === original.rectangles.length && current.rectangles.every((rect, i) => {
        const other = original.rectangles[i];
        return rect.x === other.x && rect.y === other.y && rect.width === other.width && rect.height === other.height;
    });
}

export function moveAnnotation(id: string, original: AnnotationPosition, input: AnnotationInput, source: HistorySource, mode: AnnotationMode): CommitResult {
    return commit.edit({ history: source, directPage: id, updateModified: false }, () => {
        if (data.writable(id).kind !== "annotation") throw new LabloomError({ kind: "annotation-unavailable" });
        const current = annotationData(id, data.title(id), data.valuesFor([id]).get(id)!, "");
        if (!samePosition(current, original)) throw new LabloomError({ kind: "annotation-position-stale" });
        const owner = annotationOwner(id, current.fileId);
        if (!owner) throw new LabloomError({ kind: "annotation-unavailable" });
        if (input.fileId !== current.fileId) throw new LabloomError({ kind: "paper-file-removed" });
        checkSelection(owner.id, input);
        const file = workspace.database().select().from(attachments).where(eq(attachments.id, current.fileId)).get();
        if (!readablePDF(file)) throw new LabloomError({ kind: "attachment-unavailable" });
        const prepared = selectionFromCache(input, mode);
        const plan = new EditChanges();
        plan.attributes(id, {
            annotation_position: { page: prepared.pageNumber, rects: prepared.rectangles },
            annotation_quote: prepared.quote, annotation_context: prepared.context, annotation_extractor: prepared.extractorVersion
        }, [], true);
        return commit.finish(plan, id, 0);
    });
}

export function deleteAnnotation(id: string, source: HistorySource, confirmation?: string): CommitResult {
    workspace.requireWorkspace();
    if (data.header(id).kind !== "annotation") throw new LabloomError({ kind: "annotation-unavailable" });
    return edits.trash([id], source, confirmation);
}

export function annotate(pageId: string, input: AnnotationInput, source: HistorySource, color = "yellow", mode?: AnnotationMode): string {
    workspace.requireWorkspace();
    if (!Object.hasOwn(annotationColors, color)) throw new LabloomError({ kind: "annotation-invalid-color" });
    return commit.run({ history: false }, () => {
        checkSelection(pageId, input);
        const prepared = selectionFromCache(input, mode);
        const localPosition = { page: prepared.pageNumber, rects: prepared.rectangles };
        const title = mode === "area" && !prepared.quote.trim() ? t("papers.areaAnnotationTitle", { page: prepared.pageNumber })
            : [...prepared.quote].slice(0, 70).join("");
        return edits.createPage("annotation", title, {
            annotation_file: prepared.fileId, annotation_position: localPosition, annotation_color: color,
            annotation_quote: prepared.quote, annotation_context: prepared.context, annotation_extractor: PDF_EXTRACTOR_VERSION
        }, pageId, source).id;
    });
}

export function position(pageId: string, fileId: string, position: ReadingPosition): void {
    workspace.requireWorkspace();
    commit.run({ history: false, updateModified: false }, context => {
        const page = paper(pageId, true);
        if (!paperFiles(pageId).some(file => file.id === fileId && file.mediaType === "application/pdf") || !record(position) || !Number.isInteger(position.page) || position.page < 1 || ![0, 90, 180, 270].includes(position.rotation) || !Number.isFinite(position.left) || !Number.isFinite(position.top) || !(typeof position.scale === "number" && position.scale > 0 && position.scale <= 10 || definitions.papers.pdfScale.valid(position.scale))) throw new LabloomError({ kind: "paper-invalid-position" });
        edits.writeAttributes(pageId, { reading_position: { ...(record(page.attributes.reading_position) ? page.attributes.reading_position : {}), [fileId]: position as unknown as AttributeValue } }, true);
        context.change({ pages: [pageId] });
    });
}
/** Reading an annotation refreshes its source-text cache through the write boundary. */
export async function get(pageId: string): Promise<PageRecord> {
    const session = workspace.requireWorkspace(), page = data.get(pageId);
    if (page.kind !== "annotation" || page.attributes.deleted || annotationFile(page.attributes) === null) return page;
    await getAnnotation(pageId);
    return workspace.isCurrent(session) ? data.get(pageId) : page;
}