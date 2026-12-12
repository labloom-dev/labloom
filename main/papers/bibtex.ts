import { fullTextURL } from "./metadata";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { bibTeXMonth, parseBibTeX, type BibTeXEntry } from "../../shared/papers/bibtex";
import { bracedName, latexText, splitBibNames } from "../../shared/papers/bibtexText";
import { authorList, normalizeDOI, type Bibliography, type PaperType } from "../../shared/papers/bibliography";
import { authorFromText, namedAuthor, type AuthorName } from "../../shared/papers/authorNames";
import { arxivNumber, extractIdentifiers } from "../../shared/papers/identifiers";
import { type PaperAcquisition, type PaperCandidate, type PaperReport } from "../../shared/papers/import";

const types: Record<string, PaperType> = {
    article: "journalArticle", inproceedings: "conferencePaper", conference: "conferencePaper", book: "book",
    incollection: "bookSection", inbook: "bookSection", phdthesis: "thesis", mastersthesis: "thesis", techreport: "report"
};

function authorFromBibTeX(value: string): AuthorName {
    const display = latexText(value).replace(/\s+/g, " ");
    if (bracedName(value)) return { display, literal: true };
    const [family, second, third] = display.split(",").map(part => part.trim());
    return second ? namedAuthor(family, third ?? second, third ? second : undefined) : authorFromText(display);
}

function importedEntry(entry: BibTeXEntry, name: string): PaperCandidate {
    const value = (field: string): string => latexText(entry.fields[field] ?? "", field === "doi" || field === "url");
    const authors = splitBibNames(entry.fields.author ?? "").map(authorFromBibTeX);
    const url = value("url");
    const arxivDOI = value("archiveprefix").toLowerCase() === "arxiv" ? extractIdentifiers(value("eprint"))[0] : undefined;
    const arxiv = arxivDOI && arxivNumber(arxivDOI);
    const year = value("year"), month = bibTeXMonth(value("month")), day = value("day");
    const date = year && month ? year + "-" + month + (/^(?:0?[1-9]|[12]\d|3[01])$/.test(day) ? "-" + day.padStart(2, "0") : "") : year;
    const fields: Bibliography = {
        title: value("title"), paper_authors: authorList(authors.map(author => author.display)), paper_venue: value("journal") || value("booktitle"),
        paper_type: arxiv ? "preprint" : types[entry.type] ?? (url && ["misc", "online"].includes(entry.type) ? "webpage" : "document"),
        paper_volume: value("volume"), paper_issue: value("number"), paper_year: date, paper_pages: value("pages"),
        paper_publisher: value("publisher") || value("school") || value("institution"), paper_doi: normalizeDOI(value("doi")) || arxivDOI,
        paper_url: url, paper_abstract: value("abstract"), paper_keywords: value("keywords")
    };
    const raw: Record<string, string> = { key: entry.key, entry: entry.raw };
    const pdfURL = fullTextURL(arxivDOI);
    if (pdfURL) raw.pdfURL = pdfURL;
    return {
        name, fields: Object.fromEntries(Object.entries(fields).filter(([, text]) => text)),
        source: { kind: "bibtex", raw },
        authorNames: authors,
        fullTextURL: fullTextURL(fields.paper_doi, raw)
    };
}

export function bibTeXCandidates(source: string, file: string): PaperAcquisition {
    const { entries, problems } = parseBibTeX(source);
    const name = (key: string): string => key ? file + " (" + key + ")" : file;
    const reports: PaperReport[] = problems.map(problem => ({
        name: name(problem.key), reason: "bibtexSyntax", line: problem.line
    }));
    const candidates = entries.map(entry => {
        const label = name(entry.key);
        if (Object.hasOwn(entry.fields, "file")) reports.push({ name: label, reason: "bibtexFile" });
        return importedEntry(entry, label);
    });
    return { candidates, reports };
}

export async function readBibTeX(path: string, signal: AbortSignal): Promise<PaperAcquisition> {
    const source = await readFile(path, { encoding: "utf8", signal });
    signal.throwIfAborted();
    return bibTeXCandidates(source, basename(path));
}