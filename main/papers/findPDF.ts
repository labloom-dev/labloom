import { downloadTimeoutMs } from "../attachments/download";
import { decodeHTMLEntities, paperUserAgent, safeLink } from "./metadata";

// Skip markup in comments and elements whose content cannot declare a document-level PDF.
const tags = /<!--[\s\S]*?(?:-->|$)|<(script|style|title|textarea|template)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>(?:[\s\S]*?<\/\1\s*>|[\s\S]*$)|<(\/?[a-z][a-z0-9:-]*)(?=[\s/>])((?:[^"'<>]|"[^"]*"|'[^']*')*)>/gi;
const attributes = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

function address(value: string | undefined, base: string): string | undefined {
    if (!value?.trim()) return;
    try {
        return safeLink(new URL(value, base).href);
    }
    catch {
        return;
    }
}

export function pdfFromHTML(html: string, pageURL: string): string | null {
    let alternate: string | undefined;
    for (const [, , tag, raw] of html.matchAll(tags)) {
        const name = tag?.toLowerCase();
        if (name === "/head") break;
        if (name !== "meta" && name !== "link") continue;
        const attrs = new Map<string, string>();
        for (const [, key, doubleQuoted, singleQuoted, unquoted] of raw.matchAll(attributes)) {
            const lower = key.toLowerCase();
            if (!attrs.has(lower)) attrs.set(lower, decodeHTMLEntities(doubleQuoted ?? singleQuoted ?? unquoted ?? ""));
        }
        if (name === "meta" && attrs.get("name")?.trim().toLowerCase() === "citation_pdf_url") {
            const url = address(attrs.get("content"), pageURL);
            if (url) return url;
        }
        if (name === "link" && !alternate && attrs.get("type")?.trim().toLowerCase() === "application/pdf"
            && attrs.get("rel")?.toLowerCase().split(/\s+/).includes("alternate")) {
            alternate = address(attrs.get("href"), pageURL);
        }
    }
    return alternate ?? null;
}

async function readHead(body: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<string> {
    const reader = body.getReader(), decoder = new TextDecoder();
    const cancel = (): void => {
        void reader.cancel().catch(() => {});
    };
    signal.addEventListener("abort", cancel, { once: true });
    try {
        let html = "", remainder = "";
        while (true) {
            signal.throwIfAborted();
            const { done, value } = await reader.read();
            if (done) return html + decoder.decode();
            const chunk = decoder.decode(value, { stream: true }), probe = remainder + chunk;
            html += chunk;
            if (/<\/head\s*>/i.test(probe)) {
                for (const match of html.matchAll(tags)) {
                    if (match[2]?.toLowerCase() === "/head") return html.slice(0, match.index);
                }
            }
            const start = probe.lastIndexOf("<"), fragment = start < 0 ? "" : probe.slice(start);
            remainder = "</head".startsWith(fragment.toLowerCase()) || /^<\/head\s*$/i.test(fragment) ? fragment : "";
        }
    }
    finally {
        signal.removeEventListener("abort", cancel);
        cancel();
        reader.releaseLock();
    }
}

export async function findPaperPDF(pages: string[], version: string, fetcher: typeof fetch, signal: AbortSignal): Promise<string | null> {
    for (const page of pages) {
        signal.throwIfAborted();
        const request = AbortSignal.any([signal, AbortSignal.timeout(downloadTimeoutMs)]);
        try {
            const response = await fetcher(page, {
                signal: request, credentials: "omit", redirect: "follow",
                headers: { Accept: "text/html, application/xhtml+xml, application/pdf", "User-Agent": paperUserAgent(version) }
            });
            const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
            const finalURL = safeLink(response.url || page);
            if (response.ok && finalURL && response.body && (type === "text/html" || type === "application/xhtml+xml")) {
                const html = await readHead(response.body, request);
                request.throwIfAborted();
                const url = pdfFromHTML(html, finalURL);
                if (url) return url;
            }
            else {
                void response.body?.cancel().catch(() => {});
                request.throwIfAborted();
                if (response.ok && type === "application/pdf" && finalURL) return finalURL;
            }
        }
        catch {
            signal.throwIfAborted();
        }
    }
    signal.throwIfAborted();
    return null;
}