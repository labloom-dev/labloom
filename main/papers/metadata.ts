import { record } from "../../shared/attrs/values";
import { diagnostic, LabloomError } from "../../shared/failure";
import { authorList, normalizeDOI, type Bibliography, type PaperType } from "../../shared/papers/bibliography";
import { authorFromText, namedAuthor, type AuthorName } from "../../shared/papers/authorNames";
import { arxivNumber } from "../../shared/papers/identifiers";
import { type PaperCandidate } from "../../shared/papers/import";
import { type AttributeValue } from "../../shared/types/attributes";
import { downloadTimeoutMs } from "../attachments/download";

const types: Record<string, PaperType> = {
    "article-journal": "journalArticle", "paper-conference": "conferencePaper", proceedings: "book",
    preprint: "preprint", book: "book", chapter: "bookSection", thesis: "thesis", report: "report", webpage: "webpage",
    "posted-content": "preprint", "proceedings-article": "conferencePaper", "book-chapter": "bookSection", "journal-article": "journalArticle"
};

function word(value: unknown): string {
    if (Array.isArray(value)) value = value[0];
    return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function date(value: unknown): string {
    if (!record(value) || !Array.isArray(value["date-parts"])) return "";
    const [parts] = value["date-parts"];
    if (!Array.isArray(parts) || !Number.isInteger(parts[0])) return "";
    return parts.slice(0, 3).reduce<string[]>((result, part, index) => {
        if (result.length === index && typeof part === "number" && Number.isInteger(part) && part > 0) {
            result.push(index ? String(part).padStart(2, "0") : String(part));
        }
        return result;
    }, []).join("-");
}

function abstractText(value: string): string {
    return decodeHTMLEntities(value.replace(/<\/(?:jats:)?(?:p|div|sec|title)>/gi, "\n").replace(/<[^>]*>/g, "")).trim();
}

const entities = new Map(Object.entries({ amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
    colon: ":", sol: "/", bsol: "\\", period: ".", quest: "?", equals: "=", num: "#", percnt: "%", tab: "\t", newline: "\n" }));

export function decodeHTMLEntities(value: string): string {
    return value.replace(/&(#(?:x[\da-f]+|\d+)|[a-z]+);/gi, (match, name: string) => {
        if (!name.startsWith("#")) return entities.get(name.toLowerCase()) ?? match;
        const hex = name[1]?.toLowerCase() === "x", number = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
        return number <= 0x10ffff && !(number >= 0xd800 && number <= 0xdfff) ? String.fromCodePoint(number) : match;
    });
}

export function safeLink(value: string): string | undefined {
    try {
        const url = new URL(value);
        return /^https?:$/.test(url.protocol) && !url.username && !url.password ? value : undefined;
    }
    catch {
        return undefined;
    }
}

export function fullTextURL(doi: unknown, source?: unknown): string | undefined {
    const arxiv = arxivNumber(normalizeDOI(word(doi)));
    if (arxiv) return "https://arxiv.org/pdf/" + arxiv;
    if (!record(source)) return;
    const direct = safeLink(word(source.pdfURL));
    if (direct) return direct;
    const metadata = record(source.metadata) ? source.metadata : source;
    if (!Array.isArray(metadata.link)) return;
    for (const link of metadata.link) {
        if (!record(link) || word(link["content-type"]).toLowerCase().split(";")[0] !== "application/pdf") continue;
        const url = safeLink(word(link.URL));
        if (url) return url;
    }
    return undefined;
}

export function candidateFromCSL(doi: string, raw: { [key: string]: AttributeValue }): PaperCandidate {
    const arxiv = arxivNumber(doi), type = word(raw.type);
    const authors: AuthorName[] = !Array.isArray(raw.author) ? [] : raw.author.flatMap(author => {
        if (!record(author)) return [];
        const literal = word(author.literal), name = word(author.name);
        const family = [word(author["non-dropping-particle"]), word(author.family)].filter(Boolean).join(" ");
        const given = word(author.given);
        if (literal) return [{ display: literal, literal: true }];
        if (family || given) return [namedAuthor(family, given, word(author.suffix))];
        return name ? [authorFromText(name)] : [];
    });
    const terms = raw.keyword ?? raw.keywords ?? raw.subject;
    const keywords = Array.isArray(terms) ? terms.map(word).filter(Boolean).join(", ") : word(terms);
    const fields: Bibliography = {
        title: word(raw.title), paper_authors: authorList(authors.map(author => author.display)), paper_venue: word(raw["container-title"]),
        paper_volume: word(raw.volume), paper_issue: word(raw.issue), paper_pages: word(raw.page),
        paper_year: date(raw.issued ?? raw.published), paper_publisher: word(raw.publisher), paper_doi: arxiv ? doi : normalizeDOI(word(raw.DOI)),
        paper_url: arxiv ? "https://arxiv.org/abs/" + arxiv : safeLink(word(raw.URL)), paper_abstract: abstractText(word(raw.abstract)),
        paper_keywords: keywords, paper_type: arxiv ? "preprint" : type ? types[type] ?? "document" : undefined
    };
    return {
        name: fields.title || doi,
        fields: Object.fromEntries(Object.entries(fields).filter(([, value]) => !!value)),
        source: { kind: "doi", identity: { kind: "doi", id: doi }, raw },
        fullTextURL: fullTextURL(doi, raw), authorNames: authors
    };
}

export function paperUserAgent(version: string): string {
    return "Labloom/" + version + " (+https://labloom.dev)";
}

export async function fetchPaperMetadata(doi: string, version: string, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<PaperCandidate> {
    doi = normalizeDOI(doi);
    if (!/^10\.\d{4,}(?:\.\d+)*\/\S+$/u.test(doi)) throw new LabloomError({ kind: "paper-metadata-missing" });
    const timeout = AbortSignal.timeout(downloadTimeoutMs);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const url = "https://doi.org/" + doi.split("/").map(encodeURIComponent).join("/");
    try {
        const response = await fetcher(url, { signal: requestSignal, credentials: "omit",
            headers: { Accept: "application/vnd.citationstyles.csl+json", "User-Agent": paperUserAgent(version) } });
        const fail = response.status === 404 ? "paper-metadata-missing"
            : [204, 406, 415, 501].includes(response.status) || response.ok && !/\bjson\b/i.test(response.headers.get("content-type") ?? "")
                ? "paper-metadata-unsupported" : !response.ok ? "paper-metadata-network" : null;
        if (fail) {
            await response.body?.cancel();
            throw new LabloomError({ kind: fail, diagnostic: "HTTP " + response.status });
        }
        const raw: unknown = await response.json();
        if (!record(raw) || !["DOI", "id", "type", "title"].some(field => Object.hasOwn(raw, field)))
            throw new LabloomError({ kind: "paper-metadata-unsupported" });
        return candidateFromCSL(doi, raw as { [key: string]: AttributeValue });
    }
    catch (error) {
        if (error instanceof LabloomError) throw error;
        if (timeout.aborted) throw new LabloomError({ kind: "paper-metadata-timeout" }, { cause: error });
        signal?.throwIfAborted();
        throw new LabloomError({ kind: "paper-metadata-network", diagnostic: diagnostic(error) }, { cause: error });
    }
}