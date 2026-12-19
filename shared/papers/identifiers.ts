import { normalizeDOI } from "./bibliography";
import { httpURL } from "../utils/url";

const arxivPrefix = "10.48550/arxiv.";

export function arxivNumber(doi: string): string | undefined {
    return doi.startsWith(arxivPrefix) ? doi.slice(arxivPrefix.length) : undefined;
}

export function paperPageURLs(doi: unknown, address: unknown): string[] {
    const urls = new Set<string>();
    if (typeof address === "string") {
        try {
            urls.add(httpURL(address));
        }
        catch {
            // Ignore invalid addresses and schemes.
        }
    }
    if (typeof doi === "string") {
        const id = normalizeDOI(doi);
        if (/^10\.\d{4,}(?:\.\d+)*\/\S+$/u.test(id)) {
            urls.add("https://doi.org/" + id.split("/").map(encodeURIComponent).join("/"));
        }
    }
    return [...urls];
}

function trimDOI(value: string): string {
    let result = value.replace(/[.,;:!?'’”]+$/, "");
    for (const [opening, closing] of [["(", ")"], ["[", "]"], ["{", "}"]]) {
        let balance = 0;
        for (const char of result) balance += Number(char === opening) - Number(char === closing);
        while (balance < 0 && result.endsWith(closing)) {
            result = result.slice(0, -1);
            balance++;
        }
    }
    return result;
}

// DOI alternatives precede arXiv numbers so a DOI suffix is never matched a second time.
const identifiers = /\b(?:(10\.\d{4,}(?:\.\d+)*\/[^\s<>"?#]+)|(?:arxiv\s*:\s*|arxiv\.org\/(?:abs|pdf)\/)?((?:\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z][a-z-]*(?:\.[a-z-]+)?\/\d{7}))(?:v\d+)?(?:\.pdf)?(?![\w/]|\.\d))/giu;

export function extractIdentifiers(text: string): string[] {
    const result = new Set<string>();
    for (const [, doi, arxiv] of text.matchAll(identifiers)) {
        if (!doi) {
            result.add(arxivPrefix + arxiv.toLowerCase());
            continue;
        }
        let decoded = trimDOI(doi);
        try {
            decoded = decodeURIComponent(decoded);
        }
        catch {
            // A raw DOI can itself contain a percent sign.
        }
        result.add(normalizeDOI(decoded));
    }
    return [...result];
}