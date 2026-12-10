import { type AttributeValue } from "../types/attributes";

export const paperTypes = ["journalArticle", "conferencePaper", "preprint", "book", "bookSection", "thesis", "report", "webpage", "document"] as const;
export type PaperType = typeof paperTypes[number];

export const bibliographyFields = [
    "paper_type", "title", "paper_authors", "paper_venue", "paper_volume", "paper_issue", "paper_pages",
    "paper_year", "paper_publisher", "paper_doi", "paper_url", "paper_abstract", "paper_keywords"
] as const;
export type BibliographyField = typeof bibliographyFields[number];
export type Bibliography = Partial<Record<BibliographyField, string>>;

export function bibliographyOf(title: string, attributes: Record<string, AttributeValue>): Bibliography {
    const fields: Bibliography = { title };
    for (const field of bibliographyFields) {
        if (field !== "title" && typeof attributes[field] === "string") fields[field] = attributes[field];
    }
    return fields;
}

export function authorList(value: string): string[];
export function authorList(value: readonly string[]): string;
export function authorList(value: string | readonly string[]): string[] | string {
    if (typeof value === "string") return value.split("; ").map(name => name.trim()).filter(Boolean);
    return value.map(name => name.trim()).filter(Boolean).join("; ");
}

export function eastAsian(value: string): boolean {
    return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(value);
}

export function personalName(family: string, given: string): string {
    family = family.trim();
    given = given.trim();
    return eastAsian(family + given) ? family + given : [given, family].filter(Boolean).join(" ");
}

export function normalizeDOI(value: string): string {
    const doi = value.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)+/i, "").trim().toLowerCase();
    return doi.startsWith("10.48550/arxiv.") ? doi.replace(/v\d+$/, "") : doi;
}

export function normalizeTitle(value: string): string {
    return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}