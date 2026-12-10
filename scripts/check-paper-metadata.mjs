// Run with node --import tsx scripts/check-paper-metadata.mjs [DOI or arXiv ID ...].
import { readFileSync } from "node:fs";
import { fetchPaperMetadata } from "../main/papers/metadata.ts";
import { extractIdentifiers } from "../shared/papers/identifiers.ts";
import { toFailureInfo } from "../shared/failure.ts";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const defaults = [
    ["10.1371/journal.pone.0000308", "journalArticle"],
    ["10.1145/3377811.3380330", "conferencePaper"],
    ["10.1007/978-3-030-74536-3_1", "bookSection"],
    ["arXiv:2309.06180v1", "preprint"],
    ["10.1038/labloom-nonexistent-record", "paper-metadata-missing"],
    ["10.1000/182", "paper-metadata-unsupported"]
];
const examples = process.argv.length > 2 ? process.argv.slice(2).map(value => [value]) : defaults;
for (const [value, expected] of examples) {
    const [doi] = extractIdentifiers(value);
    if (!doi) {
        console.error(value, "unrecognized identifier");
        process.exitCode = 1;
        continue;
    }
    try {
        const result = await fetchPaperMetadata(doi, version);
        const { fields } = result;
        console.log(doi, fields.paper_type ?? "", fields.title ?? "", fields.paper_year ?? "", result.fullTextURL ?? "");
        if (expected && fields.paper_type !== expected) process.exitCode = 1;
    }
    catch (error) {
        const failure = toFailureInfo(error);
        console.log(doi, failure.kind, failure.diagnostic ?? "");
        if (failure.kind !== expected) process.exitCode = 1;
    }
}