import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { type AddressInfo } from "node:net";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { attachmentProgress } from "../shared/attachments/ipc";
import { releaseHandoffs, stagePaths } from "../main/attachments/service";
import { importItem, preparePaperImport } from "../main/feed/service";
import { bibliographies, findDuplicates, writeBibliographies } from "../main/knowledge/bibliography";
import { bibTeXCandidates } from "../main/papers/bibtex";
import { exportScope } from "../main/papers/export";
import { pdfFromHTML } from "../main/papers/findPDF";
import { candidateFromCSL, fetchPaperMetadata } from "../main/papers/metadata";
import { readBibTeX } from "../main/papers/readBibTeX";
import { localPDFCandidate } from "../main/papers/pdf";
import { payload } from "../shared/content/blocks";
import { workspaceHistory } from "../shared/history/ipc";
import { papersChannels, type PDFDownload } from "../shared/papers/ipc";
import { authorList, normalizeDOI, normalizeTitle, personalName, type Bibliography } from "../shared/papers/bibliography";
import { parseBibTeX } from "../shared/papers/bibtex";
import { exportBibTeX } from "../shared/papers/bibtexExport";
import { extractIdentifiers } from "../shared/papers/identifiers";
import { type PaperBibliography, type PaperCandidate } from "../shared/papers/import";
import { formatReferences, referenceContents } from "../shared/papers/references";
import { hasFailure } from "./failures";
import { knownCoordinatePdf } from "./fixtures/pdf-text";
import { pageHistory } from "./support/history";
import { fixture as ipcFixture } from "./support/ipc";
import { createWorkspace, feedServices, historyServices, knowledgeServices, session } from "./support/session";

const fixtureRoot = join(process.cwd(), "tests", "fixtures", "bibliography");
const cslDOIs = {
    journal: "10.1371/journal.pone.0000308",
    conference: "10.1145/3377811.3380330",
    chapter: "10.1007/978-3-030-74536-3_1",
    arxiv: "10.48550/arxiv.2309.06180",
    arxivPDF: "10.48550/arxiv.2201.04182",
    missing: "10.1038/labloom-nonexistent-record",
    unsupported: "10.1000/182"
} as const;
function loadFixture(name: string): string {
    return readFileSync(join(fixtureRoot, name), "utf8");
}
function fixture(t: TestContext, options?: Parameters<typeof createWorkspace>[1]): ReturnType<typeof createWorkspace> & {
    knowledge: ReturnType<typeof knowledgeServices>; history: ReturnType<typeof historyServices>;
} {
    const workspace = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "bibliography-")), options);
    t.after(() => session.close());
    return { ...workspace, knowledge: knowledgeServices(), history: historyServices() };
}
function candidate(fields: Bibliography, identity?: PaperCandidate["source"]["identity"]): PaperCandidate {
    return { name: fields.title ?? "", fields, source: { kind: identity?.kind ?? "bibtex", raw: { title: fields.title ?? "" }, identity } };
}
const recorded: typeof fetch = async (address, request) => {
    assert.equal(request?.credentials, "omit");
    const headers = new Headers(request?.headers);
    assert.equal(headers.get("Accept"), "application/vnd.citationstyles.csl+json");
    assert.equal(headers.get("User-Agent"), "Labloom/0.1.0 (+https://labloom.dev)");
    const doi = decodeURIComponent(new URL(String(address)).pathname.slice(1));
    const name = Object.entries(cslDOIs).find(([, id]) => id === doi)?.[0];
    assert.ok(name, "Unexpected request " + doi);
    const data = loadFixture(name + ".json");
    if (name === "missing" || name === "unsupported") {
        const result = JSON.parse(data) as { status: number; contentType: string };
        return new Response(null, { status: result.status, headers: { "Content-Type": result.contentType } });
    }
    return new Response(data, { headers: { "Content-Type": "application/vnd.citationstyles.csl+json" } });
};

test("identifiers are recognized in order, with both arXiv formats, links and versions", () => {
    assert.deepEqual(extractIdentifiers("Intro (https://doi.org/10.1038/UPPER). arXiv:2401.01234v2; DOI:10.1038/upper " +
        "https://arxiv.org/pdf/hep-th/9901001v3.pdf then 2401.01234. https://arxiv.org/abs/2503.01612v1"), [
        "10.1038/upper", "10.48550/arxiv.2401.01234", "10.48550/arxiv.hep-th/9901001", "10.48550/arxiv.2503.01612"
    ]);
    assert.deepEqual(extractIdentifiers("before 10.1234/A(B), then https://doi.org/10.1234/a%2Fb."), ["10.1234/a(b)", "10.1234/a/b"]);
    assert.deepEqual(extractIdentifiers("(10.1234/item_id-part), then the body."), ["10.1234/item_id-part"]);
    assert.deepEqual(extractIdentifiers("978-7-03-008422-4 and 2026.12345 and 2401.012345"), []);
});
test("normalization preserves name order and unifies DOI prefixes and title punctuation", () => {
    assert.equal(normalizeDOI(" doi:  http://DX.DOI.ORG/10.5678/Name "), "10.5678/name");
    assert.equal(normalizeDOI("https://doi.org/10.48550/arXiv.hep-th/9901001v3"), "10.48550/arxiv.hep-th/9901001");
    assert.equal(normalizeTitle("Ａ Study: 海‐湾 １"), "astudy海湾1");
    assert.equal(personalName("张", "晓明"), "张晓明");
    assert.equal(personalName("Núñez", "Ana"), "Ana Núñez");
    assert.deepEqual(authorList(authorList(["Ana Núñez", "张晓明", "山田太郎"])), ["Ana Núñez", "张晓明", "山田太郎"]);
});
test("four recorded CSL responses retain source data and distinguish network and negotiation failures", async () => {
    const expected = { journal: "journalArticle", conference: "conferencePaper", chapter: "bookSection", arxiv: "preprint" };
    for (const [name, type] of Object.entries(expected) as [keyof typeof expected, string][]) {
        const item = await fetchPaperMetadata(cslDOIs[name], "0.1.0", recorded);
        assert.equal(item.fields.paper_type, type);
        assert.equal(item.fields.paper_doi, cslDOIs[name]);
        assert.ok(item.fields.title && item.fields.paper_authors);
        assert.deepEqual(item.source.raw, JSON.parse(loadFixture(name + ".json")));
        if (name === "arxiv") assert.equal(item.fullTextURL, "https://arxiv.org/pdf/2309.06180");
    }
    await assert.rejects(fetchPaperMetadata(cslDOIs.missing, "0.1.0", recorded), hasFailure("paper-metadata-missing"));
    await assert.rejects(fetchPaperMetadata(cslDOIs.unsupported, "0.1.0", recorded), hasFailure("paper-metadata-unsupported"));
    await assert.rejects(fetchPaperMetadata(cslDOIs.journal, "0.1.0", () => Promise.reject(new TypeError("Offline"))), hasFailure("paper-metadata-network"));
    const abort = new AbortController();
    abort.abort();
    await assert.rejects(fetchPaperMetadata(cslDOIs.journal, "0.1.0", async (_url, options) => {
        options?.signal?.throwIfAborted();
        throw new Error("Request should be aborted");
    }, abort.signal), { name: "AbortError" });
});
test("CSL maps literal authors, partial dates, JATS and declared PDF links without filling absent fields", () => {
    const raw = {
        title: "Article", type: "article-journal", "container-title": ["Journal"],
        author: [{ family: "山田", given: "花子" }, { literal: "Arbitrary Name" }, { family: "Lee", given: "Claire" }],
        issued: { "date-parts": [[2020, 2]] }, abstract: "<jats:p>A &amp; B.</jats:p><jats:p>&#x5317;</jats:p>",
        link: [{ "content-type": "application/pdf", URL: "https://example.org/article.pdf" }], subject: ["X", "Y"]
    };
    const item = candidateFromCSL("10.1234/x", raw);
    assert.equal(item.fields.paper_year, "2020-02");
    assert.equal(item.fields.paper_abstract, "A & B.\n北");
    assert.equal(item.fields.paper_authors, "山田花子; Arbitrary Name; Claire Lee");
    assert.equal(item.fields.paper_doi, undefined);
    assert.equal(item.fullTextURL, "https://example.org/article.pdf");
    assert.deepEqual(item.source.raw, raw);
});

const bib = loadFixture("parser.bib");
test("BibTeX handles string and month macros, concatenation and nested case protection", () => {
    const [coast] = bibTeXCandidates(bib, "parser.bib").candidates;
    assert.equal(coast.fields.paper_venue, "Coastal Research");
    assert.equal(coast.fields.paper_year, "2021-09");
    assert.match(coast.fields.title!, /Ocean Study of CO2/);
});
test("BibTeX decodes LaTeX accents, both name forms, grouped institutions and typed dashes", () => {
    const [coast] = bibTeXCandidates(bib, "parser.bib").candidates;
    assert.equal(coast.fields.paper_authors, "Ana García; Björn Berg; Sea and Shore Observatory; 张晓明");
    assert.ok(coast.authorNames?.[2].literal);
    assert.equal(coast.fields.paper_pages, "14–20");
    assert.ok(coast.fields.title?.endsWith("Café & Sand"));
});
test("BibTeX skips comments, preambles and prose and recovers at the next entry with line numbers", () => {
    const result = parseBibTeX(bib);
    assert.deepEqual(result.entries.map(entry => entry.key), ["coast", "after", "preprint", "empty"]);
    assert.deepEqual(result.problems, [{ key: "broken", line: 20 }]);
});
test("BibTeX preserves the raw entry, handles arXiv and ignores local file references", () => {
    const result = bibTeXCandidates(bib, "parser.bib"), preprint = result.candidates[2];
    assert.equal(preprint.fields.paper_doi, "10.48550/arxiv.2401.01234");
    assert.equal(preprint.fullTextURL, "https://arxiv.org/pdf/2401.01234");
    assert.deepEqual(preprint.source.raw, { key: "preprint", entry: parseBibTeX(bib).entries[2].raw, pdfURL: preprint.fullTextURL });
    assert.equal(preprint.source.identity, undefined);
    assert.deepEqual(result.reports[1], { name: "parser.bib (preprint)", reason: "bibtexFile" });
    assert.equal(parseBibTeX(loadFixture("1000.bib")).entries.length, 1000);
});
test("BibTeX retains the journal DOI and the arXiv PDF address after import", async t => {
    fixture(t);
    const { call } = ipcFixture(t);
    const entry = "@article{a, title={T}, doi={10.1103/PhysRevLett.116.061102}, eprint={1602.03837}, archivePrefix={arXiv}}";
    const [item] = bibTeXCandidates(entry, "input.bib").candidates;
    assert.equal(item.fields.paper_doi, "10.1103/physrevlett.116.061102");
    assert.equal(item.fields.paper_type, "preprint");
    assert.equal(item.fullTextURL, "https://arxiv.org/pdf/1602.03837");
    const { generation } = findDuplicates([item]);
    const { pageIds: [id] } = writeBibliographies({ generation, choices: [{ action: "create", candidate: item }], patches: [] }, workspaceHistory);
    assert.deepEqual(await call(papersChannels.pdfDownload, id), { url: item.fullTextURL, canFind: true, generation });
});
test("BibTeX export makes unique Zotero-style keys and round-trips escapes and current fields", () => {
    const fields: Bibliography = {
        paper_type: "journalArticle", title: "The GPU {Analysis} & % $ # _ ~ ^ \\",
        paper_authors: "Sharon Smith; 张华; Unnamed Collective",
        paper_venue: "Journal & Conference", paper_volume: "4", paper_issue: "2", paper_pages: "1–12",
        paper_year: "2024-03-04", paper_publisher: "Publisher", paper_doi: "10.1234/a--b",
        paper_url: "https://example.org/~path", paper_abstract: "An abstract {with} escapes.", paper_keywords: "GPU"
    };
    const authorNames = [{ display: "Sharon Smith", family: "Smith", given: "Sharon" }, { display: "张华", literal: true },
        { display: "Unnamed Collective", literal: true }];
    const paper = { id: "a", fields, fileIds: [], authorNames };
    const result = exportBibTeX([paper, { ...paper, id: "b" },
        { id: "c", fields: { paper_type: "journalArticle", title: "Missing", paper_authors: "Jane Doe", paper_year: "2020" }, fileIds: [] }]);
    assert.deepEqual(parseBibTeX(result.text).entries.map(entry => entry.key), ["smith_gpu_2024", "smith_gpu_2024-1", "doe_missing_2020"]);
    assert.ok(result.text.includes("{GPU}"));
    assert.ok(result.text.includes("{张华} and {Unnamed Collective}"));
    assert.deepEqual(bibTeXCandidates(result.text, "export.bib").candidates[0].fields, fields);
    assert.deepEqual(result.warnings, [{ name: "Missing", fields: ["paper_venue"] }]);
});
test("BibTeX export writes URLs and DOIs verbatim", () => {
    const url = "https://example.com/a_b%20c#Top~";
    const doi = "10.1002/(sici)1097-4571(199806)49:8<693::aid-asi4>3.0.co;2-0";
    const { text } = exportBibTeX([{ id: "a", fields: { paper_url: url, paper_doi: doi }, fileIds: [] }]);
    assert.ok(text.includes("  url = {" + url + "}"));
    assert.ok(text.includes("  doi = {" + doi + "}"));
});
test("GB/T and APA match fixed text and HTML snapshots with multilingual and sparse entries", () => {
    const papers = JSON.parse(loadFixture("references.json")) as PaperBibliography[];
    for (const style of ["gbt7714", "apa"] as const) {
        const contents = referenceContents(formatReferences(papers, style));
        assert.equal(contents.text, loadFixture(style + ".txt"));
        assert.equal(contents.html, loadFixture(style + ".html"));
    }
    assert.deepEqual(formatReferences(papers, "apa", true).map(paper => paper.id), papers.map(paper => paper.id));
});
test("three staged PDFs recognize publication identifiers or retain the filename", async t => {
    fixture(t);
    const paths = ["arxiv.pdf", "journal.pdf", "unidentified.pdf"].map(name => join(fixtureRoot, name));
    const { files, failures } = await stagePaths(paths, true);
    assert.equal(failures.length, 0);
    try {
        const controller = new AbortController();
        const results = await Promise.all(files.map(file => localPDFCandidate(file, "0.1.0", recorded, controller.signal)));
        assert.deepEqual(results.map(result => result.candidates[0].fields.paper_doi), [cslDOIs.arxivPDF, cslDOIs.journal, undefined]);
        assert.equal(results[2].candidates[0].fields.title, "unidentified");
        assert.equal(results[2].reports[0].reason, "unidentified");
        assert.ok(results.every(result => result.candidates[0].fileIds?.length === 1 && !result.candidates[0].source.identity));
    }
    finally {
        releaseHandoffs(files.map(file => file.id));
    }
});

test("staged PDFs recover separated DOI characters and keep the following prose outside the identifier", async t => {
    const { info } = fixture(t);
    const cases = [
        { stream: "BT /F1 14 Tf 1 0 0 1 50 700 Tm (10.1234/item) Tj -1 Ts /F1 10 Tf (_) Tj " +
            "0 Ts /F1 14 Tf (id) Tj 1 Ts /F1 10 Tf (-) Tj 0 Ts /F1 14 Tf (part, The body starts here.) Tj ET",
        doi: "10.1234/item_id-part" },
        { stream: "BT /F1 14 Tf 1 0 0 1 50 700 Tm (10.1234/layout_) Tj " +
            "1 0 0 1 180 700 Tm (Following same-line prose) Tj 0 -20 Td (- Across lines) Tj ET", doi: "10.1234/layout_" },
        { stream: "BT /F1 14 Tf 1 0 0 1 50 700 Tm (10.1234/linked id) Tj 0 -20 Td (Next line) Tj ET",
            link: { url: "https://doi.org/10.1234/linked_id", rect: [49, 696, 205, 715] }, doi: "10.1234/linked_id" },
        { stream: "BT /F1 14 Tf 1 0 0 1 50 700 Tm (10.1234/printed other) Tj ET",
            link: { url: "https://doi.org/10.1234/wrong_id", rect: [49, 696, 235, 715] }, doi: "10.1234/printed" }
    ];
    const paths = cases.map(({ stream, link }, index) => {
        const path = join(info.path, `${index}.pdf`);
        writeFileSync(path, knownCoordinatePdf(true, stream, 1, link));
        return path;
    });
    const { files, failures } = await stagePaths(paths, true);
    assert.deepEqual(failures, []);
    try {
        for (const [index, { doi }] of cases.entries()) {
            const fetcher: typeof fetch = async address => {
                assert.equal(new URL(String(address)).pathname, `/${doi}`);
                return new Response(JSON.stringify({ type: "article-journal", title: "Constructed DOI", DOI: doi }), {
                    headers: { "Content-Type": "application/vnd.citationstyles.csl+json" }
                });
            };
            const { candidates, reports } = await localPDFCandidate(files[index], "0.1.0", fetcher, new AbortController().signal);
            assert.deepEqual(reports, []);
            assert.equal(candidates[0].fields.paper_doi, doi);
        }
    }
    finally {
        releaseHandoffs(files.map(file => file.id));
    }
});

test("the paper panel reports known PDF addresses separately from lookup eligibility", async t => {
    const { knowledge } = fixture(t);
    const { call } = ipcFixture(t);
    const { generation } = findDuplicates([]);
    for (const [doi, url, expected] of [
        ["10.48550/arXiv.2401.01234v2", "", "https://arxiv.org/pdf/2401.01234"],
        ["10.1234/paper", "https://example.org/a.pdf", "https://example.org/a.pdf"],
        ["10.1234/test", "file:///bad.pdf", null]
    ]) {
        const raw = { link: [{ "content-type": "application/pdf", URL: url }] };
        const paper = knowledge.create("paper", doi, { paper_doi: doi, source_snapshot: { kind: "doi", raw } });
        assert.deepEqual(await call(papersChannels.pdfDownload, paper.id), { url: expected, canFind: true, generation });
    }
    const unavailable = knowledge.create("paper", "No PDF source");
    assert.deepEqual(await call(papersChannels.pdfDownload, unavailable.id), { url: null, canFind: false, generation });
});

test("paper HTML prefers usable citation PDF metadata over alternate links", () => {
    const base = "http://127.0.0.1/proceedings/paper/";
    const alternate = "<link href=\"../alternate.pdf\" TYPE=application/pdf rel=\"ALTERNATE\">";
    const acl = "http://127.0.0.1/2026.eacl-long.322.pdf";
    assert.equal(pdfFromHTML("<meta content=\"" + acl + "\" name=citation_pdf_url>", base), acl);
    assert.equal(pdfFromHTML("<meta NAME='citation_pdf_url' content='../paper.pdf?a=1&amp;b=2&#x26;c=3'>", base),
        "http://127.0.0.1/proceedings/paper.pdf?a=1&b=2&c=3");
    assert.equal(pdfFromHTML("<meta name=citation_pdf_url CONTENT=../unquoted.pdf?key=value>", base),
        "http://127.0.0.1/proceedings/unquoted.pdf?key=value");
    assert.equal(pdfFromHTML("<head>" + alternate + "</head>", base), "http://127.0.0.1/proceedings/alternate.pdf");
    assert.equal(pdfFromHTML(alternate + "<meta name=citation_pdf_url content=/preferred.pdf>", base), "http://127.0.0.1/preferred.pdf");
    assert.equal(pdfFromHTML("<meta name=citation_pdf_url content=javascript&colon;void(0)>" +
        "<meta name=citation_pdf_url content=https://user@example.org/private.pdf>" + alternate, base), "http://127.0.0.1/proceedings/alternate.pdf");
    assert.equal(pdfFromHTML("<head><!-- " + alternate + " --><script>const markup = \"" + alternate +
        "\"</script></head>" + alternate, base), null);
    assert.equal(pdfFromHTML("<meta name=description content='No PDF'>", base), null);
});

test("paper PDF lookup follows local landing pages, can be cancelled, and leaves attachment writes to the downloader", async t => {
    const pdf = Buffer.from(knownCoordinatePdf());
    let started!: () => void;
    const streaming = new Promise<void>(resolve => started = resolve);
    const server = createServer((request, response) => {
        switch (request.url) {
            case "/denied":
                response.writeHead(403).end();
                break;
            case "/10.1234/local":
                response.writeHead(302, { Location: "/publisher/paper/" }).end();
                break;
            case "/publisher/paper/":
                response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
                response.write("<head><meta name=citation_pdf_url content=../article.pdf></he");
                // Leave the body open to check that lookup stops at the end of the head.
                setImmediate(() => response.write("ad><body>"));
                break;
            case "/publisher/article.pdf":
                response.writeHead(200, { "Content-Type": "application/PDF; charset=binary" }).end(pdf);
                break;
            case "/empty":
                response.writeHead(200, { "Content-Type": "text/html" }).end("<html>No PDF</html>");
                break;
            case "/dropped":
                request.socket.destroy();
                break;
            case "/streaming":
                response.writeHead(200, { "Content-Type": "text/html" });
                response.write("<head>");
                started();
                break;
            default:
                response.writeHead(404).end();
        }
    });
    t.after(() => {
        server.closeAllConnections();
        return new Promise<void>(resolve => server.close(() => resolve()));
    });
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const requests: { url: string; options?: RequestInit }[] = [];
    const { knowledge } = fixture(t, {
        fetchAttachment: (input, options) => {
            const url = new URL(String(input));
            requests.push({ url: url.href, options });
            if (url.origin === "https://doi.org") return fetch(origin + url.pathname, options);
            if (url.origin !== origin) throw Error("Unexpected network address " + url.href);
            return fetch(url, options);
        }
    });
    const { call, invoke } = ipcFixture(t), { generation } = findDuplicates([]);
    const known = knowledge.create("paper", "Known PDF", { paper_doi: "10.48550/arxiv.2401.01234", paper_url: origin + "/denied" });
    const find = (id: string, key = randomUUID()): Promise<string | null> => call(papersChannels.findPDF, id, generation, key);
    assert.equal(await find(known.id), "https://arxiv.org/pdf/2401.01234");
    assert.deepEqual(requests, []);
    const invalid = await invoke(papersChannels.findPDF, known.id, generation, 42);
    assert.equal(invalid.ok, false);
    assert.equal(invalid.failure.kind, "invalid-argument");

    const [imported] = bibTeXCandidates("@article{local, title={Local paper}, doi={10.1234/local}, url={" + origin + "/denied}}", "local.bib").candidates;
    const { pageIds: [id] } = writeBibliographies({ generation, choices: [{ action: "create", candidate: imported }], patches: [] }, workspaceHistory);
    const { source_snapshot } = knowledge.get(id).attributes;
    assert.deepEqual(await call<PDFDownload>(papersChannels.pdfDownload, id), { url: null, canFind: true, generation });
    assert.deepEqual(requests, []);
    const url = await find(id);
    assert.equal(url, origin + "/publisher/article.pdf");
    assert.deepEqual(requests.map(request => request.url), [origin + "/denied", "https://doi.org/10.1234/local"]);
    for (const { options } of requests) {
        assert.equal(options?.credentials, "omit");
        assert.equal(options?.redirect, "follow");
        assert.match(new Headers(options?.headers).get("User-Agent") ?? "", /^Labloom\/.+ \(\+https:\/\/labloom\.dev\)$/);
    }
    assert.deepEqual(knowledge.get(id).attributes.paper_files, []);
    const file = await call<string>(papersChannels.downloadPDF, url, generation);
    try {
        await call(papersChannels.attachFile, id, "paper_files", file, workspaceHistory, generation);
    }
    finally {
        releaseHandoffs([file]);
    }
    assert.deepEqual(knowledge.get(id).attributes.paper_files, [file]);
    assert.deepEqual(knowledge.get(id).attributes.source_snapshot, source_snapshot);
    assert.equal(await call(papersChannels.pdfDownload, id), null);

    const direct = knowledge.create("paper", "Direct PDF", { paper_url: url });
    assert.equal(await find(direct.id), url);
    const missing = knowledge.create("paper", "Missing PDF", { paper_url: origin + "/empty", paper_doi: "10.1234/missing" });
    assert.equal(await find(missing.id), null);
    const dropped = knowledge.create("paper", "Network error", { paper_url: origin + "/dropped", paper_doi: "10.1234/local" });
    assert.equal(await find(dropped.id), url);
    const duplicate = knowledge.create("paper", "Same URL and DOI", { paper_url: "https://doi.org/10.1234/missing", paper_doi: "10.1234/missing" });
    const count = requests.length;
    assert.equal(await find(duplicate.id), null);
    assert.equal(requests.length, count + 1);

    const cancellable = knowledge.create("paper", "Cancellable lookup", { paper_url: origin + "/streaming", paper_doi: "10.1234/local" });
    const key = randomUUID(), pending = invoke(papersChannels.findPDF, cancellable.id, generation, key);
    await Promise.race([streaming, pending.then(() => assert.fail("The lookup ended before cancellation"))]);
    await call(papersChannels.cancelAcquisition, key);
    const result = await pending;
    assert.equal(result.ok, false);
    assert.equal(result.failure.kind, "paper-import-cancelled");
    assert.equal(requests.at(-1)?.url, origin + "/streaming");
});

test("cancelling one full text download discards its partial attachment without stopping other downloads", async t => {
    const data = readFileSync(join(fixtureRoot, "unidentified.pdf"));
    const { info, database } = fixture(t, {
        fetchAttachment: async url => String(url).endsWith("/cancel.pdf")
            ? new Response(new ReadableStream({ start(controller) {
                controller.enqueue(data.subarray(0, 16));
            } }))
            : new Response(data)
    });
    const { invoke, contents, call } = ipcFixture(t);
    const key = randomUUID(), { generation } = findDuplicates([]);
    const partial = new Promise<void>(resolve => {
        contents.on(attachmentProgress, progress => {
            if (progress.id === key) resolve();
        });
    });
    const pending = invoke(papersChannels.downloadPDF, "https://example.org/cancel.pdf", generation, key);
    await Promise.race([partial, pending.then(reply => assert.fail("The download ended before cancellation " + JSON.stringify(reply)))]);
    const other = call<string>(papersChannels.downloadPDF, "https://example.org/keep.pdf", generation, randomUUID());
    await call(papersChannels.cancelAcquisition, key);
    const result = await pending;
    assert.equal(result.ok, false);
    assert.equal(result.failure.kind, "paper-import-cancelled");
    const saved = await other;
    assert.deepEqual(database.prepare("SELECT id FROM attachments").pluck().all(), [saved]);
    const directory = join(info.path, "attachments");
    assert.equal(readdirSync(directory).length, 1);
    releaseHandoffs([saved], true);
    assert.deepEqual(readdirSync(directory), []);
});

test("a download and its attachment write stay in the original workspace generation", async t => {
    const { knowledge, info } = fixture(t);
    const { call } = ipcFixture(t);
    const paper = knowledge.create("paper", "Downloaded paper");
    const owner = knowledge.create("paper", "File owner");
    const { files: [file] } = await stagePaths([join(fixtureRoot, "unidentified.pdf")], true);
    const { generation } = findDuplicates([]);
    await call(papersChannels.attachFile, owner.id, "paper_files", file.id, workspaceHistory);
    session.close();

    const url = "http://127.0.0.1/late.pdf";
    assert.equal(await call(papersChannels.downloadPDF, url, generation), null);
    await call(papersChannels.attachFile, paper.id, "paper_files", file.id, workspaceHistory, generation);

    session.open(info.path, "open");
    const reopened = knowledgeServices(), current = findDuplicates([]).generation;
    assert.notEqual(current, generation);
    assert.equal(await call(papersChannels.downloadPDF, url, generation), null);
    await call(papersChannels.attachFile, paper.id, "paper_files", file.id, workspaceHistory, generation);
    assert.deepEqual(reopened.get(paper.id).attributes.paper_files, []);
    await call(papersChannels.attachFile, paper.id, "paper_files", file.id, workspaceHistory, current);
    assert.deepEqual(reopened.get(paper.id).attributes.paper_files, [file.id]);
});

test("new papers, checked supplements and body references form one undoable write", t => {
    const { knowledge, history } = fixture(t);
    const parent = knowledge.create("editable", "References");
    const identity = { kind: "doi", id: "10.1234/source" } as const;
    const stored = knowledge.create("paper", "Saved title", { paper_doi: "10.1234/doi", source_snapshot: { identity }, paper_venue: "Edited" });
    const acquired = bibTeXCandidates("@article{new, title={Just imported}}\n@book{broken, bad }", "input.bib");
    assert.equal(acquired.reports.length, 1);
    const incoming = [acquired.candidates[0], candidate({ title: "Server title", paper_authors: "Jane Doe", paper_venue: "Remote" }, identity),
        candidate({ title: "Saved title!", paper_doi: "10.1234/DOI" })];
    const { generation, matches } = findDuplicates(incoming);
    assert.deepEqual(matches.map(rows => rows[0]?.reasons ?? []), [[], ["source"], ["doi", "title"]]);
    const target = { kind: "paper", id: stored.id } as const;
    const result = writeBibliographies({
        generation, parentId: parent.id, choices: [{ action: "create", candidate: incoming[0] }, { action: "use", target }, { action: "skip" }],
        patches: [{ target, expected: bibliographies([stored.id])[0].fields, fields: { paper_authors: "Jane Doe" } }]
    }, pageHistory(parent.id));
    assert.equal(result.created.length, 1);
    const newId = result.created[0].pageId;
    assert.deepEqual(result.pageIds, [newId, stored.id]);
    const updated = knowledge.get(stored.id);
    assert.deepEqual([updated.title, updated.attributes.paper_venue, updated.attributes.paper_authors, updated.attributes.source_snapshot],
        ["Saved title", "Edited", "Jane Doe", { identity }]);
    assert.deepEqual(exportScope({ kind: "references", pageId: parent.id }).map(paper => paper.id), [newId, stored.id]);
    assert.equal(knowledge.get(newId).attributes.independent, false);
    assert.deepEqual(knowledge.get(newId).attributes.tags, []);
    history.apply(pageHistory(parent.id), "undo");
    assert.equal(history.state(pageHistory(parent.id)).canUndo, false);
    assert.equal(knowledge.get(newId).attributes.deleted, true);
    assert.equal(knowledge.get(stored.id).attributes.paper_authors, "");
    assert.deepEqual(exportScope({ kind: "references", pageId: parent.id }), []);
    history.apply(pageHistory(parent.id), "redo");
    assert.deepEqual(exportScope({ kind: "references", pageId: parent.id }).map(paper => paper.id), [newId, stored.id]);
});

test("bulk creation persists local PDF links through workspace undo and redo", async t => {
    const { knowledge, history, database } = fixture(t);
    const { files } = await stagePaths([join(fixtureRoot, "unidentified.pdf")], true);
    assert.equal(files.length, 1);
    const fileId = files[0].id, incoming = { ...candidate({ title: "Local PDF" }), fileIds: [fileId] };
    const { generation } = findDuplicates([incoming]);
    const { pageIds: [id] } = writeBibliographies({ generation, choices: [{ action: "create", candidate: incoming }], patches: [] }, workspaceHistory);
    releaseHandoffs([fileId]);
    assert.deepEqual(knowledge.get(id).attributes.paper_files, [fileId]);
    assert.equal(database.prepare("SELECT target_id FROM link_refs WHERE source_id=? AND source_field='paper_files'").pluck().get(id), fileId);
    history.apply(workspaceHistory, "undo");
    assert.equal(knowledge.get(id).attributes.deleted, true);
    assert.equal(history.state(workspaceHistory).canUndo, false);
    history.apply(workspaceHistory, "redo");
    assert.equal(knowledge.get(id).attributes.deleted, false);
    assert.deepEqual(knowledge.get(id).attributes.paper_files, [fileId]);
});

test("an edit after preview rejects the whole write, including pending creation", t => {
    const { knowledge, history } = fixture(t);
    const paper = knowledge.create("paper", "Local", { paper_doi: "10.1234/x" });
    const expected = bibliographies([paper.id])[0].fields, target = { kind: "paper", id: paper.id } as const;
    knowledge.commitEdit({ pageId: paper.id, batch: 0, blocks: [], attributes: { paper_publisher: "Edited after preview" } }, false);
    const { generation } = findDuplicates([]);
    assert.throws(() => writeBibliographies({
        generation, choices: [{ action: "create", candidate: candidate({ title: "Uncommitted" }) }],
        patches: [{ target, expected, fields: { paper_venue: "Remote" } }]
    }, workspaceHistory), hasFailure("paper-preview-changed"));
    assert.equal(knowledge.get(paper.id).attributes.paper_venue, "");
    assert.equal(knowledge.list({ kind: "paper" }).total, 1);
    assert.equal(history.state(workspaceHistory).canUndo, false);
});

test("confirmed feed duplicate maps to the existing paper and preserves its source", async t => {
    const { knowledge } = fixture(t, { loadFeed: async () => ({
        entries: [{ externalId: "https://arxiv.org/abs/2401.01234v2", title: "Feed title", url: null, pdfURL: null,
            authors: "Original; Authors", summary: "Summary", content: "", fullContent: false, publishedAt: null }],
        etag: null, lastModified: null
    }) });
    const feed = feedServices();
    await feed.saveSource({ name: "Feed", url: "https://example.org/feed.xml" });
    const [item] = feed.getState({}).items;
    const page = knowledge.create("paper", "Existing", { paper_doi: "10.48550/arxiv.2401.01234", source_snapshot: { type: "original" } });
    const prepared = preparePaperImport(item.id);
    assert.ok("candidate" in prepared);
    const { generation, matches } = findDuplicates([prepared.candidate]);
    const target = { kind: "paper", id: page.id } as const;
    assert.deepEqual(matches[0], [{ title: "Existing", target, reasons: ["doi"] }]);
    const result = importItem(item.id, false, { generation, choices: [{ action: "use", target }],
        patches: [{ target, expected: bibliographies([page.id])[0].fields, fields: { paper_authors: "Original; Authors" } }] });
    assert.equal(result.pageId, page.id);
    assert.equal(feed.getItem(item.id).paperId, page.id);
    assert.equal(knowledge.list({ kind: "paper" }).total, 1);
    assert.deepEqual(knowledge.get(page.id).attributes.source_snapshot, { type: "original" });
});

test("page exports follow inline and synchronized body links in first occurrence order", t => {
    const { knowledge } = fixture(t);
    const a = knowledge.create("paper", "A"), b = knowledge.create("paper", "B"), c = knowledge.create("paper", "C");
    const page = knowledge.create("editable", "Citations", { links: [c.id] });
    const origin = knowledge.create("editable", "Shared citation");
    const inline = { id: randomUUID(), type: "paragraph" as const, payload: {
        ...payload("paragraph"), inline: [{ type: "inlineReference" as const, attrs: { target: { kind: "page" as const, id: b.id }, label: "B" } }]
    }, children: [] };
    const link = { id: randomUUID(), type: "blocked_reference" as const, payload: {
        ...payload("blocked_reference"), target: { kind: "page" as const, id: a.id }
    }, children: [] };
    knowledge.commitEdit({ pageId: origin.id, batch: 0, blocks: [inline], pageChildren: [inline.id] }, false);
    knowledge.commitEdit({ pageId: page.id, batch: 0, blocks: [link], sync: [inline.id], pageChildren: [inline.id, link.id] }, false);
    const ids = exportScope({ kind: "references", pageId: page.id }).map(paper => paper.id);
    assert.deepEqual(ids, [b.id, a.id]);
    assert.deepEqual(exportScope({ kind: "papers", ids: [b.id, page.id, a.id, b.id] }).map(paper => paper.id), [b.id, a.id]);
});

test("duplicate matching distinguishes all three bases and batch repeats across 10,000 papers", t => {
    const { database } = fixture(t);
    const insertBlock = database.prepare("INSERT INTO blocks(id,type,content,children) VALUES(?,'title',?,'[]')");
    const insertPage = database.prepare("INSERT INTO pages(id,kind,title_block_id,children) VALUES(?,'paper',?,'[]')");
    const insertAttr = database.prepare("INSERT INTO page_attrs(page_id,attr_id,value) VALUES(?,?,?)");
    const ids: string[] = [];
    const identity = { kind: "doi", id: "10.1234/identity" } as const;
    database.transaction(() => {
        for (let index = 0; index < 10000; index++) {
            const id = randomUUID(), title = randomUUID();
            ids.push(id);
            insertBlock.run(title, JSON.stringify(payload("title", "Folio " + index)));
            insertPage.run(id, title);
            insertAttr.run(id, "deleted", BigInt(index === 17 ? 1 : 0));
            insertAttr.run(id, "paper_doi", "10.1234/sample" + index);
            if (!index) insertAttr.run(id, "source_snapshot", JSON.stringify({ identity }));
        }
    })();
    const { matches } = findDuplicates([candidate({ title: "changed" }, identity), candidate({ title: "other", paper_doi: "10.1234/SAMPLE8999" }),
        candidate({ title: "ｆｏｌｉｏ、 ９９９９" }), candidate({ title: "Folio 17" }), candidate({ title: "Folio 9999!" })]);
    assert.deepEqual(matches.slice(0, 3).map(rows => rows[0].target), [0, 8999, 9999].map(index => ({ kind: "paper", id: ids[index] })));
    assert.deepEqual(matches.slice(0, 3).map(rows => rows[0].reasons), [["source"], ["doi"], ["title"]]);
    assert.deepEqual(matches[3], []);
    assert.deepEqual(matches[4].map(match => match.target), [{ kind: "paper", id: ids[9999] }, { kind: "candidate", index: 2 }]);
});

test("BibTeX can be cancelled while a large single file is being parsed", async () => {
    const dir = mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "bibtex-cancel-"));
    const small = join(dir, "small.bib"), large = join(dir, "large.bib");
    const entry = "@article{article, title={Worker import}, author={Jane Doe and Kim Lee}}\n";
    writeFileSync(small, entry);
    writeFileSync(large, entry.repeat(130_000));
    const controller = new AbortController();
    const previous = await readBibTeX(small, controller.signal);
    assert.deepEqual(previous.candidates[0].authorNames?.map(author => author.display), ["Jane Doe", "Kim Lee"]);
    const pending = readBibTeX(large, controller.signal);
    const timer = setTimeout(() => controller.abort(), 75);
    try {
        await assert.rejects(pending, { name: "AbortError" });
    }
    finally {
        clearTimeout(timer);
    }
});

test("independent imported papers and references undo and redo together", t => {
    const { knowledge, history } = fixture(t);
    const parent = knowledge.create("editable", "Import location");
    const source = pageHistory(parent.id);
    const { generation } = findDuplicates([]);
    const { pageIds: [id] } = writeBibliographies({ generation, parentId: parent.id, independent: true,
        choices: [{ action: "create", candidate: candidate({ title: "Independent reference" }) }], patches: [] }, source);
    assert.equal(knowledge.get(id).attributes.independent, true);
    assert.deepEqual(exportScope({ kind: "references", pageId: parent.id }).map(paper => paper.id), [id]);
    history.apply(source, "undo");
    assert.equal(knowledge.get(id).attributes.deleted, true);
    assert.deepEqual(exportScope({ kind: "references", pageId: parent.id }), []);
    history.apply(source, "redo");
    assert.equal(knowledge.get(id).attributes.independent, true);
    assert.deepEqual(exportScope({ kind: "references", pageId: parent.id }).map(paper => paper.id), [id]);
});

test("write failure after inserting the first bibliography rolls back the whole batch", t => {
    const { knowledge, database } = fixture(t);
    const parent = knowledge.create("editable", "Import location");
    const { generation } = findDuplicates([]);
    database.exec(`CREATE TRIGGER fail_second_bibliography BEFORE INSERT ON pages
        WHEN NEW.kind='paper' AND EXISTS(SELECT 1 FROM pages WHERE kind='paper')
        BEGIN SELECT RAISE(ABORT, 'Injected bibliography failure'); END;`);
    const choices = ["First paper", "Second paper"].map(title => ({ action: "create" as const, candidate: candidate({ title }) }));
    assert.throws(() => writeBibliographies({ generation, parentId: parent.id, choices, patches: [] }, pageHistory(parent.id)));
    assert.equal(database.prepare("SELECT COUNT(*) FROM pages WHERE kind='paper'").pluck().get(), 0);
    assert.deepEqual(exportScope({ kind: "references", pageId: parent.id }), []);
});

test("discarding an uncommitted handoff keeps committed attachments", async t => {
    const { knowledge, database } = fixture(t);
    const file = join(fixtureRoot, "unidentified.pdf");
    const { files: [kept, discarded] } = await stagePaths([file, file], true);
    const incoming = { ...candidate({ title: "Keep committed file" }), fileIds: [kept.id] };
    const { generation } = findDuplicates([incoming]);
    const { pageIds: [id] } = writeBibliographies({ generation,
        choices: [{ action: "create", candidate: incoming }], patches: [] }, workspaceHistory);
    releaseHandoffs([kept.id, discarded.id], true);
    assert.deepEqual(knowledge.get(id).attributes.paper_files, [kept.id]);
    assert.deepEqual(database.prepare("SELECT id FROM attachments").pluck().all(), [kept.id]);
});