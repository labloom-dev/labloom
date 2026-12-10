import { currentAuthors, type AuthorName } from "./authorNames";
import { eastAsian, type Bibliography, type BibliographyField, type PaperType } from "./bibliography";
import { monthMacros } from "./bibtex";
import { arxivNumber } from "./identifiers";
import { type PaperBibliography } from "./import";

const exportTypes: Record<PaperType, string> = {
    journalArticle: "article", conferencePaper: "inproceedings", preprint: "misc", book: "book", bookSection: "incollection",
    thesis: "phdthesis", report: "techreport", webpage: "misc", document: "unpublished"
};
const required: Partial<Record<PaperType, BibliographyField[]>> = {
    journalArticle: ["paper_authors", "title", "paper_venue", "paper_year"],
    conferencePaper: ["paper_authors", "title", "paper_venue", "paper_year"],
    book: ["paper_authors", "title", "paper_publisher", "paper_year"],
    bookSection: ["paper_authors", "title", "paper_venue", "paper_publisher", "paper_year"],
    thesis: ["paper_authors", "title", "paper_publisher", "paper_year"],
    report: ["paper_authors", "title", "paper_publisher", "paper_year"],
    webpage: ["title", "paper_url"]
};
const stopWords = new Set("a an the some from on in to of do with der die das ein eine einer eines einem einen un une la le l' les el las los al uno una unos unas de des del d'".split(" "));
const escapes: Record<string, string> = {
    "&": "\\&", "%": "\\%", "$": "\\$", "#": "\\#", "_": "\\_", "{": "\\{", "}": "\\}",
    "~": "\\textasciitilde{}", "^": "\\textasciicircum{}", "\\": "\\textbackslash{}"
};
function escape(value: string): string {
    return value.replace(/[&%$#_{}~^\\]/g, character => escapes[character]);
}
function titleCase(value: string): string {
    let cursor = 0, result = "";
    for (const word of value.matchAll(/\p{L}[\p{L}\p{N}\p{M}]*/gu)) {
        const [term] = word;
        result += escape(value.slice(cursor, word.index));
        const protectedTerm = /\p{Lu}/u.test(term) && (word.index > 0 || /\p{Lu}/u.test(term.slice(1)));
        result += protectedTerm ? "{" + escape(term) + "}" : escape(term);
        cursor = word.index + term.length;
    }
    return result + escape(value.slice(cursor));
}
function authorName(author: AuthorName): string {
    if (author.literal || eastAsian(author.display)) return "{" + escape(author.display) + "}";
    return [author.family, author.suffix, author.given].filter((name): name is string => !!name).map(escape).join(", ");
}
function citationKey(fields: Bibliography, author: AuthorName | undefined): string {
    const surname = (author?.family || author?.display || "noauthor").toLowerCase().replace(/\s+/g, "_");
    const title = fields.title?.toLowerCase().replace(/<[^>]*>/g, "").split(/\s+/)
        .find(word => !stopWords.has(word.replace(/[^\p{L}']/gu, ""))) ?? "notitle";
    const year = fields.paper_year?.match(/^\d+/)?.[0] ?? "nodate";
    return [surname, title, year].join("_").normalize("NFKD").replace(/[^\da-z_-]/g, "");
}

type Warning = { name: string; fields: BibliographyField[] };
export function exportBibTeX(papers: PaperBibliography[]): { text: string; warnings: Warning[] } {
    const keys = new Set<string>(), nextSuffix = new Map<string, number>();
    const warnings: Warning[] = [];
    const entries = papers.map(({ fields, authorNames }) => {
        const authors = currentAuthors(fields.paper_authors ?? "", authorNames);
        const base = citationKey(fields, authors[0]);
        let key = base;
        if (keys.has(key)) {
            let count = nextSuffix.get(base) ?? 1;
            while (keys.has(base + "-" + count)) count++;
            key = base + "-" + count;
            nextSuffix.set(base, count + 1);
        }
        keys.add(key);
        const type = fields.paper_type as PaperType | undefined, arxiv = arxivNumber(fields.paper_doi ?? "");
        const missing = (type && required[type] || []).filter(field => !fields[field]);
        if (missing.length) warnings.push({ name: fields.title || key, fields: missing });
        const values: [string, string | undefined][] = [
            [type === "journalArticle" ? "journal" : "booktitle", fields.paper_venue],
            ["volume", fields.paper_volume], ["number", fields.paper_issue], ["pages", fields.paper_pages],
            [type === "thesis" ? "school" : type === "report" ? "institution" : "publisher", fields.paper_publisher],
            ["doi", fields.paper_doi], ["url", fields.paper_url], ["abstract", fields.paper_abstract], ["keywords", fields.paper_keywords]
        ];
        const lines: string[] = [];
        if (fields.title) lines.push("  title = {" + titleCase(fields.title) + "}");
        if (authors.length) lines.push("  author = {" + authors.map(authorName).join(" and ") + "}");
        for (const [field, value] of values) if (value) {
            const content = field === "url" || field === "doi" ? value : escape(field === "pages" ? value.replaceAll("–", "--") : value);
            lines.push("  " + field + " = {" + content + "}");
        }
        const date = fields.paper_year;
        if (date) {
            const parts = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(date);
            const month = parts?.[2] ? monthMacros[Number(parts[2]) - 1] : undefined;
            lines.push("  year = {" + escape(parts?.[1] ?? date) + "}");
            if (month) lines.push("  month = " + month);
            if (parts?.[3] && month) lines.push("  day = {" + Number(parts[3]) + "}");
        }
        if (type === "preprint" && arxiv) lines.push("  eprint = {" + escape(arxiv) + "}", "  archiveprefix = {arXiv}");
        return "@" + (type && exportTypes[type] || "misc") + "{" + key + ",\n" + lines.join(",\n") + "\n}";
    });
    return { text: entries.join("\n\n"), warnings };
}