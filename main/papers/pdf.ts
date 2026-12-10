import { basename, extname } from "node:path";
import { toFailureInfo } from "../../shared/failure";
import { extractIdentifiers } from "../../shared/papers/identifiers";
import { type PaperAcquisition, type PaperCandidate } from "../../shared/papers/import";
import { type Attachment } from "../../shared/types/papers";
import { inspectPDF } from "../knowledge/papers";
import { fetchPaperMetadata } from "./metadata";

export async function localPDFCandidate(file: Attachment, version: string, fetcher: typeof fetch, signal: AbortSignal): Promise<PaperAcquisition> {
    const { id, originalName } = file;
    const name = basename(originalName, extname(originalName));
    const fallback: PaperCandidate = { name: originalName, fields: { title: name }, fileIds: [id],
        source: { kind: "pdf", raw: { originalName } } };
    try {
        const pdf = await inspectPDF(id, signal);
        const doi = extractIdentifiers(pdf.text)[0];
        fallback.source.raw = { originalName, info: pdf.info, xmp: pdf.xmp };
        if (!doi) return { candidates: [fallback], reports: [{ name: originalName, reason: "unidentified" }] };
        const metadata = await fetchPaperMetadata(doi, version, fetcher, signal);
        fallback.fields = { title: name, ...metadata.fields };
        fallback.authorNames = metadata.authorNames;
        fallback.source.raw = { ...fallback.source.raw, doi, metadata: metadata.source.raw };
        return { candidates: [fallback], reports: [] };
    }
    catch (error) {
        signal.throwIfAborted();
        return { candidates: [fallback], reports: [{ name: originalName, reason: "unidentified", error: toFailureInfo(error) }] };
    }
}