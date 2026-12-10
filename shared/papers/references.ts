import { currentAuthors, type AuthorName } from "./authorNames";
import { eastAsian, type Bibliography, type PaperType } from "./bibliography";
import { type PaperBibliography } from "./import";

export type ReferenceStyle = "gbt7714" | "apa";
type ReferencePart = { text: string; italic?: boolean };
export type Reference = { id: string; parts: ReferencePart[] };

const textPart = (text: string): ReferencePart => ({ text });
const italicPart = (text: string): ReferencePart => ({ text, italic: true });
const finish = (value: string): string => !value || /[.!?。！？]$/.test(value) ? value : value + ".";
const join = (values: (string | undefined)[], separator: string): string => values.filter(Boolean).join(separator);

function initials(given: string | undefined, punctuation: boolean): string {
    return (given ?? "").split(/\s+/).filter(Boolean).map(word => word.split("-").map(part => {
        const letter = /^\p{L}/u.exec(part)?.[0];
        return letter ? letter.toUpperCase() + (punctuation ? "." : "") : "";
    }).filter(Boolean).join("-")).filter(Boolean).join(" ");
}
function chineseName(name: AuthorName): boolean {
    return eastAsian(name.display);
}
function gbtAuthor(name: AuthorName): string {
    if (name.literal || chineseName(name)) return name.display;
    return join([name.family?.toUpperCase(), initials(name.given, false), name.suffix], " ");
}
function apaAuthor(name: AuthorName): string {
    if (name.literal || chineseName(name)) return name.display;
    return join([name.family, initials(name.given, true), name.suffix], ", ");
}
function apaNames(names: AuthorName[]): string {
    const authors = names.map(apaAuthor);
    if (authors.length > 20) return authors.slice(0, 19).join(", ") + ", … " + authors.at(-1);
    if (authors.length === 2) return authors.join(", & ");
    if (authors.length < 2) return authors[0] ?? "";
    return authors.slice(0, -1).join(", ") + ", & " + authors.at(-1);
}

const gbtTypes: Record<PaperType, string> = {
    journalArticle: "J", conferencePaper: "C", preprint: "EB/OL", book: "M", bookSection: "M", thesis: "D", report: "R",
    webpage: "EB/OL", document: "Z"
};
function gbt(fields: Bibliography, authors: AuthorName[], number: number): ReferencePart[] {
    const type = fields.paper_type as PaperType | undefined, marker = type && gbtTypes[type];
    const chinese = eastAsian(fields.title ?? "") || !!authors[0] && chineseName(authors[0]);
    const names = authors.slice(0, 3).map(gbtAuthor);
    if (authors.length > 3) names.push(chinese ? "等" : "et al.");
    const title = (fields.title ?? "") + (marker ? "[" + marker + "]" : "");
    const year = fields.paper_year, printYear = year?.match(/^\d{4}/)?.[0] ?? year;
    const pages = fields.paper_pages?.replaceAll("–", "-");
    const volume = (fields.paper_volume ?? "") + (fields.paper_issue ? "(" + fields.paper_issue + ")" : "");
    const publication = join([fields.paper_publisher, printYear, volume], ", ");
    const venue = fields.paper_venue;
    let imprint = "", work = title;
    if (type === "journalArticle") imprint = join([venue, printYear, volume], ", ");
    else if ((type === "conferencePaper" || type === "bookSection") && venue) {
        work = join([title, venue], "//");
        imprint = publication;
    }
    else if (type === "webpage" || type === "preprint") imprint = join([venue, fields.paper_publisher, year], ", ");
    else imprint = join([venue, publication], ", ");
    if (pages) imprint = join([imprint, pages], ": ");
    const doi = fields.paper_doi && "DOI:" + fields.paper_doi;
    const reference = join([finish(names.join(", ")), finish(work), finish(imprint), fields.paper_url, doi], " ");
    return [textPart("[" + number + "]" + (reference ? " " + reference : ""))];
}

function apaDate(date: string | undefined, full: boolean): string {
    if (!date) return "";
    const parts = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(date);
    if (!parts) return date;
    const month = Number(parts[2]);
    if (!full || !(month >= 1 && month <= 12)) return parts[1];
    const monthName = new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(Date.UTC(2000, month - 1, 1));
    return parts[1] + ", " + monthName + (parts[3] ? " " + Number(parts[3]) : "");
}
function apa(fields: Bibliography, authors: AuthorName[]): ReferencePart[] {
    const type = fields.paper_type, names = apaNames(authors), parts: ReferencePart[] = [];
    const date = apaDate(fields.paper_year, type === "webpage");
    const title = fields.title ?? "", venue = fields.paper_venue ?? "", pages = fields.paper_pages ?? "";
    const publisher = fields.paper_publisher && !authors.some(author => author.literal && author.display === fields.paper_publisher)
        ? fields.paper_publisher : "";
    function add(...section: ReferencePart[]): void {
        const last = section.findLast(part => part.text);
        if (!last) return;
        if (parts.length) parts.push(textPart(" "));
        parts.push(...section.filter(part => part.text));
        if (finish(last.text) !== last.text) parts.push(textPart("."));
    }
    const containerTitle = type === "journalArticle" || type === "bookSection" || type === "conferencePaper";
    const detail = type === "preprint" ? " [Preprint]" : type === "thesis" ? " [Thesis" + (publisher ? ", " + publisher : "") + "]" : "";
    const titlePart = containerTitle ? textPart(title) : italicPart(title);
    if (names) add(textPart(names));
    else add(titlePart, textPart(title && detail));
    if (date) add(textPart("(" + date + ")"));
    if (names) add(titlePart, textPart(title && detail));
    if (type === "journalArticle") {
        const journal = [venue, fields.paper_volume].filter(Boolean).join(", ");
        const issue = fields.paper_issue ? "(" + fields.paper_issue + ")" : "";
        add(italicPart(journal), textPart(issue), textPart(pages ? (journal || issue ? ", " : "") + pages : ""));
    }
    else if (type === "bookSection" || type === "conferencePaper") {
        add(textPart(venue ? "In " : ""), italicPart(venue), textPart(pages ? (venue ? " " : "") + "(pp. " + pages + ")" : ""));
        add(textPart(publisher));
    }
    else {
        add(textPart(venue && venue !== publisher ? venue : ""));
        if (type !== "thesis") add(textPart(publisher));
    }
    const link = fields.paper_doi ? "https://doi.org/" + fields.paper_doi : fields.paper_url;
    if (link) {
        if (parts.length) parts.push(textPart(" "));
        parts.push(textPart(link));
    }
    return parts;
}

export function formatReferences(papers: PaperBibliography[], style: ReferenceStyle, preserveOrder = false): Reference[] {
    const entries = papers.map(({ id, fields, authorNames }) => ({
        id, fields, authors: currentAuthors(fields.paper_authors ?? "", authorNames)
    }));
    if (style === "apa" && !preserveOrder) {
        const compare = new Intl.Collator("en", { sensitivity: "base", numeric: true }).compare;
        entries.sort((a, b) => compare(a.authors.map(apaAuthor).join("; ") || a.fields.title || "", b.authors.map(apaAuthor).join("; ") || b.fields.title || "")
            || compare(a.fields.paper_year ?? "", b.fields.paper_year ?? "") || compare(a.fields.title ?? "", b.fields.title ?? ""));
    }
    return entries.map(({ id, fields, authors }, index) => ({
        id, parts: style === "apa" ? apa(fields, authors) : gbt(fields, authors, index + 1)
    }));
}
const htmlEscapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" };
export function referenceContents(entries: Reference[]): { text: string; html: string } {
    const text = entries.map(entry => entry.parts.map(part => part.text).join("")).join("\n");
    const html = entries.map(entry => "<p>" + entry.parts.map(part => {
        const escaped = part.text.replace(/[&<>"]/g, character => htmlEscapes[character]);
        return part.italic ? "<em>" + escaped + "</em>" : escaped;
    }).join("") + "</p>").join("\n");
    return { text, html };
}