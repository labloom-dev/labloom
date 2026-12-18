import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { test } from "node:test";
import { openPromise } from "yauzl";
import { writeArchive } from "../main/pagePackage/archive";
import { readingCopies } from "../main/pagePackage/markdown";
import { payload } from "../shared/content/blocks";
import { createOperations } from "../shared/operations";
import { type PackageFile, type PackagePage } from "../shared/pagePackage/types";
import { type ContentBlock, type RichNode } from "../shared/types/content";
import { openTest } from "./support/session";

function block(type: ContentBlock["type"], text = "", children: ContentBlock[] = []): ContentBlock {
    return { id: randomUUID(), type, payload: payload(type, text), children: children.map(child => child.id) };
}

function page(title: string, children: ContentBlock[] = [], kind: PackagePage["kind"] = "editable"): PackagePage {
    return { id: randomUUID(), kind, title, titleBlockId: randomUUID(), children: children.map(child => child.id), attributes: {} };
}

function fixture(pages: PackagePage[], blocks: ContentBlock[]): PackageFile {
    return {
        manifest: { type: "labloom-page-package", version: 1, appVersion: "test", exportedAt: 1800000000,
            restorable: true, roots: pages.map(item => item.id), external: [], files: [] },
        data: {
            pages, blocks: [...pages.map(item => ({ ...block("title", item.title), id: item.titleBlockId })), ...blocks],
            definitions: [], attachments: [], reminders: []
        }
    };
}

function anchor(item: ContentBlock): string {
    return "<a id=\"block-" + item.id + "\"></a>";
}

function hasFragments(text: string, fragments: string[]): void {
    for (const fragment of fragments) assert.ok(text.includes(fragment), fragment + "\n" + text);
}

test("reading copies keep numbered lists, nested blocks and reference anchors together", t => {
    openTest(t);
    const child = block("ordered_list", "Child"), sibling = block("ordered_list", "Sibling");
    const quoteLine = block("paragraph", "Quote child"), quote = block("blockquote", "Quote", [quoteLine]);
    const calloutLine = block("paragraph", "Callout child", [quote]);
    const callout = block("callout", "Callout", [calloutLine]);
    const items = Array.from({ length: 10 }, (_, index) => block("ordered_list", "Item " + (index + 1)));
    items[0].payload.inline.push({ type: "hardBreak" }, { type: "text", text: "Continued" });
    items[0].children.push(child.id, sibling.id);
    items[9].children.push(callout.id);
    const plain = block("paragraph", "Plain", [quoteLine]), restarted = block("ordered_list", "Restarted");
    const ref = block("blocked_reference");
    ref.payload.target = { kind: "block", id: quoteLine.id };
    const file = fixture([page("Lists", [...items, plain, restarted]), page("Reference", [ref])],
        [...items, child, sibling, quoteLine, quote, calloutLine, callout, plain, restarted, ref]);
    const reading = readingCopies(file, new Map(), new Map()), text = reading.get("reading/Lists.md")!;
    hasFragments(text, [
        "1. " + anchor(items[0]) + " Item 1  \n   Continued",
        "\n   1. " + anchor(child) + " Child\n\n   2. " + anchor(sibling) + " Sibling\n\n2. " + anchor(items[1]) + " Item 2",
        "\n10. " + anchor(items[9]) + " Item 10\n\n    " + anchor(callout) + "\n\n    > **!** Callout",
        "\n    > " + anchor(calloutLine) + "\n    >\n    > Callout child",
        "\n    > " + anchor(quote) + "\n    >\n    > > Quote\n    > >\n    > > " + anchor(quoteLine) + "\n    > >\n    > > Quote child",
        "\n\nPlain\n\n<div style=\"margin-left: 2em\">\n\nQuote child\n\n</div>",
        "\n1. " + anchor(restarted) + " Restarted"
    ]);
    assert.equal(text.split(anchor(quoteLine)).length, 2);
    assert.match(reading.get("reading/Reference.md")!, new RegExp("\\(Lists\\.md#block-" + quoteLine.id + "\\)"));
});

test("reading copies preserve descriptions for images, videos, files and missing media", t => {
    openTest(t);
    const media = [block("image", "Image description"), block("video", "Video description"), block("file", "File description")];
    media[0].payload.inline = [{ type: "text", text: "Image description", marks: [{ type: "bold" }] }];
    const missing = block("file", "Missing description");
    missing.payload.media = { fileId: null, name: "Missing" };
    const file = fixture([page("Media", [...media, missing])], [...media, missing]);
    const files = new Map<string, string>();
    for (const item of media) {
        item.payload.media = item.type === "image" ? { fileId: item.id, naturalWidth: 2, aspectRatio: 2 } : { fileId: item.id };
        files.set(item.id, "present");
        file.data.attachments.push({ id: item.id, originalName: item.type + "\nlabel", mediaType: "text/plain", size: 1,
            path: "attachments/" + item.id });
    }
    const text = readingCopies(file, new Map(), files).get("reading/Media.md")!;
    hasFragments(text, [
        "![image label](../attachments/" + media[0].id + ")\n\n**Image description**",
        "<video controls src=\"../attachments/" + media[1].id + "\">video label</video>\n\nVideo description",
        "[file label](../attachments/" + media[2].id + ")\n\nFile description",
        "\n\nMissing (", "\n\nMissing description"
    ]);
});

test("reading tables preserve marks, links and spans while escaping user HTML", t => {
    openTest(t);
    const item = block("table");
    const paragraph: RichNode = { type: "paragraph", content: [
        { type: "text", text: "<b>&\"", marks: [{ type: "bold" }, { type: "webLink", attrs: { href: "https://example.test/?a=\"x\"&b=2" } }] },
        { type: "hardBreak" },
        { type: "text", text: "Decorated", marks: [{ type: "italic" }, { type: "underline" }, { type: "strike" },
            { type: "fgColor", attrs: { fgColor: "red" } }, { type: "bgColor", attrs: { bgColor: "light-gray" } }] },
        { type: "text", text: "<raw>", marks: [{ type: "code" }] },
        { type: "formula", attrs: { source: "x<y" } },
        { type: "text", text: "Unsafe", marks: [{ type: "webLink", attrs: { href: "javascript:danger()" } },
            { type: "fgColor", attrs: { fgColor: "red\" onclick=\"danger()" } }] }
    ] };
    item.payload.table = { type: "table", content: [
        { type: "tableRow", content: [{ type: "tableHeader", attrs: { colspan: 2, rowspan: 2 }, content: [paragraph] }] },
        { type: "tableRow", content: [
            { type: "tableCell", attrs: { colspan: 1, rowspan: "2\" onclick=\"danger()" }, content: [{ type: "paragraph", content: [] }] }
        ] }
    ] };
    const file = fixture([page("Table", [item])], [item]);
    const text = readingCopies(file, new Map(), new Map()).get("reading/Table.md")!;
    hasFragments(text, [
        "<table><tr><th colspan=\"2\" rowspan=\"2\"><p><a href=\"https://example.test/?a=%22x%22&amp;b=2\"><strong>&lt;b&gt;&amp;&quot;</strong></a><br>",
        "<span style=\"background-color:lightgray\"><span style=\"color:red\"><s><u><em>Decorated</em></u></s></span></span>",
        "<code>&lt;raw&gt;</code>$x&lt;y$Unsafe</p></th></tr><tr><td><p></p></td></tr></table>"
    ]);
    assert.doesNotMatch(text, /javascript:|onclick=|<raw>/u);
});

test("reading headings and links stay on one line and quotes and marked whitespace survive", t => {
    openTest(t);
    const heading = block("heading_1", "Heading\ncontinued");
    heading.payload.inline.push({ type: "hardBreak" }, { type: "text", text: "here" });
    const emphasis = block("paragraph");
    emphasis.payload.inline = [
        { type: "text", text: " bold ", marks: [{ type: "bold" }] },
        { type: "text", text: " italic ", marks: [{ type: "italic" }] },
        { type: "text", text: " strike ", marks: [{ type: "strike" }] },
        { type: "text", text: "web\nlabel", marks: [{ type: "webLink", attrs: { href: "https://example.test/link" } }] }
    ];
    const note = page("Annotation\r\ncontinued", [heading, emphasis], "annotation"), paper = page("Paper", [], "paper");
    note.attributes.annotation_quote = "First\r\n\r\nSecond\u2028Third\n";
    paper.attributes.paper_annotations = [note.id];
    const outside = { kind: "page", id: randomUUID(), name: "External\npage", url: "https://example.test/external" } as const;
    const link = block("paragraph"), outsideLink = block("paragraph");
    link.payload.inline = [{ type: "inlineReference", attrs: { target: { kind: "page", id: note.id }, label: "Inline\nlabel" } }];
    outsideLink.payload.inline = [{ type: "inlineReference", attrs: { target: outside, label: "" } }];
    const file = fixture([paper, note, page("Links", [link, outsideLink])], [heading, emphasis, link, outsideLink]);
    file.manifest.external.push(outside);
    const reading = readingCopies(file, new Map(), new Map());
    hasFragments(reading.get("reading/Paper.md")!, [
        "> First\n>\n> Second\n> Third\n>\n\n### [Annotation continued](Annotationcontinued.md)",
        "## Heading continued here", " **bold**  *italic*  ~~strike~~ [web label](https://example.test/link)"
    ]);
    assert.ok(reading.get("reading/Annotationcontinued.md")!.startsWith("# Annotation continued\n\n"));
    hasFragments(reading.get("reading/Links.md")!, [
        "[Inline label](Annotationcontinued.md)", "[External page](https://example.test/external)"
    ]);
});

test("reading filenames fit portable segments and links use the final collision names", async t => {
    openTest(t);
    const base = "同".repeat(150), emoji = "👩‍🔬".repeat(35);
    const titles = [base + "甲", base + "乙", emoji, emoji, "CON.txt", "con.txt", "LPT¹", "é", "e\u0301", "a".repeat(300), "A".repeat(300)];
    const pages = titles.map(title => page(title)), links = pages.map(() => block("blocked_reference"));
    for (const [index, item] of links.entries()) {
        item.payload.target = { kind: "page", id: pages[(index + 1) % pages.length].id };
        pages[index].children.push(item.id);
    }
    const file = fixture(pages, links), reading = readingCopies(file, new Map(), new Map());
    const names = [...reading.keys()].map(path => path.slice("reading/".length));
    assert.deepEqual(names, [
        "同".repeat(84) + ".md", "同".repeat(82) + " (2).md", "👩‍🔬".repeat(22) + ".md", "👩‍🔬".repeat(22) + " (2).md",
        "CON (2).txt.md", "con (3).txt.md", "LPT¹ (2).md", "é.md", "e\u0301 (2).md",
        "a".repeat(252) + ".md", "A".repeat(248) + " (2).md"
    ]);
    for (const [index, name] of names.entries()) {
        assert.ok(Buffer.byteLength(name) <= 255 && name.length <= 255);
        const text = reading.get("reading/" + name)!;
        assert.match(text, /^# [^\n]+/u);
        assert.equal(text.split("\n")[0].slice(2).replaceAll("\\.", "."), titles[index]);
        assert.equal(decodeURIComponent(text.match(/\(([^()]+)\)$/u)![1]), names[(index + 1) % names.length]);
    }
    const path = join(process.env.LABLOOM_TEST_ROOT!, "reading-names.zip");
    const operation = createOperations(() => {}).queueOperation("packageExport", "Reading names");
    operation.start();
    await writeArchive(path, file, reading, new Map(), operation);
    const zip = await openPromise(path), archived: string[] = [];
    for await (const entry of zip.eachEntry()) if (entry.fileName.startsWith("reading/")) archived.push(entry.fileName);
    assert.deepEqual(archived, [...reading.keys()]);
});