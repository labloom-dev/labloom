import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { storedAttachment } from "../main/attachments/service";
import { definition, persistDefinition } from "../main/knowledge/attributes";
import { apply } from "../main/knowledge/history";
import { commitEdit, createPage, trash } from "../main/knowledge/edits";
import { get } from "../main/knowledge/records";
import { readingCopies } from "../main/pagePackage/markdown";
import { snapshot } from "../main/pagePackage/selection";
import { confirm, discard, open, range, save } from "../main/pagePackage/service";
import { builtinAttrs } from "../shared/attrs/builtins";
import { blockText, payload } from "../shared/content/blocks";
import { PDF_EXTRACTOR_VERSION } from "../shared/content/pdfText";
import { workspaceHistory } from "../shared/history/ipc";
import { type PackageSelection } from "../shared/pagePackage/ipc";
import { type ContentBlock } from "../shared/types/content";
import { defaultBlockView } from "../shared/workspace/viewBlock";
import { knownCoordinatePdf } from "./fixtures/pdf-text";
import { createWorkspace, paperServices, session } from "./support/session";
import "./support/packageImport";
import "./support/packageArchive";

function workspace(t: TestContext): string {
    const root = mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "package-roundtrip-"));
    createWorkspace(root);
    t.after(() => session.close());
    return root;
}

function block(type: ContentBlock["type"], text = ""): ContentBlock {
    return { id: randomUUID(), type, payload: payload(type, text), children: [] };
}

test("package selection respects depth, deselection, cycles and view privacy, then imports a new shared block", async t => {
    const root = workspace(t), path = join(root, "pages.zip");
    const d = createPage("editable", "External D"), b = createPage("editable", "Second");
    const a = createPage("editable", "First", { links: [b.id, d.id] });
    const c = block("paragraph", "Shared C"), code = block("code", "a````b"), formula = block("formula", "x^2"), view = block("view");
    view.payload.view = { ...defaultBlockView(), name: "Visible" };
    const ref = block("blocked_reference");
    ref.payload.target = { kind: "block", id: c.id };
    const items = [c, code, formula, view];
    commitEdit({ pageId: a.id, batch: 0, blocks: items, pageChildren: items.map(item => item.id) }, false);
    commitEdit({ pageId: b.id, batch: 0, blocks: [ref], sync: [c.id], pageChildren: [c.id, ref.id], attributes: { links: [a.id] } }, false);
    const input: PackageSelection = { ids: [a.id], depth: "all", excluded: [d.id] };
    const first = snapshot(input, "test");
    assert.deepEqual(first.file.data.pages.map(page => page.id), [a.id, b.id]);
    assert.equal(first.file.data.blocks.filter(item => item.id === c.id).length, 1);
    assert.deepEqual(first.file.manifest.external.map(item => item.id), [d.id]);
    const text = readingCopies(first.file, first.results, first.files);
    const body = text.get("reading/First.md")!;
    assert.ok(body.includes("`````") && body.includes("$$\nx^2\n$$"));
    const section = body.split("**Visible**").at(-1)!;
    assert.ok(section.includes("Second") && !section.includes("External D"));
    assert.ok(text.get("reading/Second.md")!.includes("#block-" + c.id));
    const alone = snapshot({ ...input, excluded: [b.id, d.id] }, "test");
    assert.deepEqual(alone.results.get(a.id + ":" + view.id), first.results.get(a.id + ":" + view.id)!.filter(id => id !== b.id));
    assert.deepEqual(await save(path, input, false, "test"), { status: "saved" });
    const preview = await open(path);
    assert.equal(preview.status, "preview", JSON.stringify(preview));
    const result = confirm(preview.token);
    assert.equal(result.status, "imported", JSON.stringify(result));
    const copy = get(result.roots[0]), [second, external] = copy.attributes.links as string[];
    assert.notEqual(copy.id, a.id);
    assert.notEqual(second, b.id);
    assert.equal(external, d.id);
    const shared = copy.children[0], other = get(second);
    assert.notEqual(shared, c.id);
    assert.equal(other.children[0], shared);
    assert.equal(other.blocks[other.children[1]].payload.target?.id, shared);
    assert.deepEqual(other.attributes.links, [copy.id]);
    apply(workspaceHistory, "undo");
    assert.ok(get(second).attributes.deleted && get(copy.id).attributes.deleted);
    apply(workspaceHistory, "redo");
    assert.ok(!get(second).attributes.deleted && !get(copy.id).attributes.deleted);
    commitEdit({ pageId: second, batch: 0, blocks: [{ ...other.blocks[shared], payload: payload("paragraph", "Changed") }] }, false);
    assert.equal(blockText(get(copy.id).blocks[shared]), "Changed");
    assert.equal(blockText(get(a.id).blocks[c.id]), "Shared C");
});

test("depth and exclusions follow paths, without exporting filtered or recycled pages", t => {
    workspace(t);
    const c = createPage("editable", "C"), b = createPage("editable", "B", { links: [c.id] });
    const a = createPage("editable", "A", { links: [b.id] });
    const input: PackageSelection = { ids: [a.id], depth: 1, excluded: [] };
    assert.deepEqual(range(input).pages.map(page => page.id), [a.id, b.id]);
    assert.deepEqual(range({ ...input, depth: 2 }).pages.map(page => page.id), [a.id, b.id, c.id]);
    assert.deepEqual(range({ ...input, depth: "all", excluded: [b.id] }).pages.map(page => page.id), [a.id]);
    const preview = trash([c.id], workspaceHistory);
    assert.equal(preview.status, "confirmation");
    trash([c.id], workspaceHistory, preview.preview.token);
    assert.deepEqual(range({ ...input, depth: "all", ids: [a.id, c.id] }).pages.map(page => page.id), [a.id, b.id]);
});

test("paper package includes its live annotations and attachment once and clears staging on cancellation", async t => {
    const root = workspace(t), pdf = join(root, "paper.pdf"), path = join(root, "paper.zip"), folder = join(root, "attachments");
    writeFileSync(pdf, knownCoordinatePdf());
    const papers = paperServices(), { pageId } = await papers.importFile(pdf);
    const [file] = (await papers.resources(pageId)).files;
    const annotation = await papers.annotate(pageId, { fileId: file.id, pageNumber: 1, rectangles: [{ x: 50, y: 690, width: 70, height: 30 }],
        quote: "", context: "", extractorVersion: PDF_EXTRACTOR_VERSION }, workspaceHistory);
    const input: PackageSelection = { ids: [annotation], depth: 0, excluded: [pageId] };
    const selection = range(input);
    assert.equal(selection.pages.length, 2);
    assert.equal(selection.pages.find(page => page.id === pageId)?.required, true);
    assert.equal(selection.attachments, 1);
    assert.equal(range({ ids: [pageId], depth: 0, excluded: [annotation] }).pages.length, 2);
    const original = readdirSync(folder);
    assert.equal((await save(path, input, false, "test")).status, "saved");
    const first = await open(path);
    assert.equal(first.status, "preview", JSON.stringify(first));
    assert.equal(readdirSync(folder).length, original.length + 1);
    await discard(first.token);
    assert.deepEqual(readdirSync(folder), original);
    assert.equal(confirm(first.token).status, "cancelled");
    const second = await open(path);
    assert.equal(second.status, "preview", JSON.stringify(second));
    const result = confirm(second.token);
    assert.equal(result.status, "imported", JSON.stringify(result));
    const note = get(result.roots[0]), newFile = note.attributes.annotation_file as string;
    assert.notEqual(newFile, file.id);
    assert.deepEqual(readFileSync(join(folder, storedAttachment(newFile)!.storedName)), readFileSync(pdf));
    const copied = papers.annotationPaper(note.id);
    assert.ok(copied.paper && copied.paper.id !== pageId);
    unlinkSync(join(folder, storedAttachment(file.id)!.storedName));
    const bytes = readFileSync(path);
    const missing = await save(path, input, false, "test");
    assert.equal(missing.status, "missing");
    assert.equal(missing.missing[0].name, file.originalName);
    assert.deepEqual(readFileSync(path), bytes);
    assert.equal((await save(path, input, true, "test")).status, "saved");
    const unavailable = await open(path);
    assert.equal(unavailable.status, "invalid");
    assert.match(unavailable.errors[0].kind, /reading|readonly|read-only/);
});

test("exported tag definitions include only page and view selections", t => {
    workspace(t);
    const options = ["page", "filter", "private"].map(id => ({ id, name: id.toUpperCase() }));
    persistDefinition("tags", { id: "tags", ...builtinAttrs.tags, metadata: { options } });
    const { id } = createPage("editable", "Shared", { tags: ["page"] });
    const item = block("view");
    item.payload.view = { ...defaultBlockView(), query: { conditions: [
        { field: { kind: "attribute", id: "tags" }, operator: "any", values: ["filter"] }
    ], sort: [] } };
    commitEdit({ pageId: id, batch: 0, blocks: [item], pageChildren: [item.id] }, false);
    const { file } = snapshot({ ids: [id], depth: 0, excluded: [] }, "test");
    assert.deepEqual(file.data.definitions.find(def => def.id === "tags")?.metadata.options, options.slice(0, 2));
    assert.ok(!JSON.stringify(file).includes("PRIVATE"));
});

test("reading copies preserve block content, escape punctuation and avoid reserved and duplicate Markdown names", t => {
    workspace(t);
    const ids = ["CON", "con", "a?b", "AB"].map(name => createPage("editable", name).id);
    const { file, results, files } = snapshot({ ids, depth: 0, excluded: [] }, "test");
    const [first] = file.data.pages;
    const items = [block("paragraph", "[plain]*"), block("heading_1", "One"), block("heading_2", "Two"), block("heading_3", "Three"),
        block("unordered_list", "Bullet"), block("ordered_list", "Order"), block("blockquote", "Quote"), block("callout", "Note"), block("hr")];
    const code = block("code", "graph TD"), table = block("table"), child = block("formula", "f(x)");
    code.payload.language = "mermaid";
    items[0].payload.collapsed = true;
    items[0].children.push(child.id);
    table.payload.table = { type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [
        { type: "paragraph", content: [{ type: "text", text: "<Cell>" }] }
    ] }] }] };
    items.push(code, table);
    for (const kind of ["image", "video", "file"] as const) {
        const id = randomUUID(), item = block(kind);
        file.data.attachments.push({ id, originalName: kind, mediaType: "text/plain", size: 0, path: "attachments/" + id });
        files.set(id, id);
        item.payload.media = { fileId: id };
        items.push(item);
    }
    first.children = items.map(item => item.id);
    file.data.blocks.push(...items, child);
    const reading = readingCopies(file, results, files);
    const paths = [...reading.keys()].map(path => path.toLowerCase());
    assert.equal(new Set(paths).size, 4);
    assert.ok(!paths.includes("reading/con.md") && paths.every(path => !path.includes("?")));
    const body = [...reading.values()][0];
    for (const fragment of ["\\[plain\\]\\*", "## One", "### Two", "#### Three", "- Bullet", "1. Order", "> Quote", "> **!** Note",
        "---", "```mermaid", "f(x)", "<table>", "&lt;Cell&gt;", "![image](../attachments/", "<video controls", "[file](../attachments/"])
        assert.ok(body.includes(fragment), fragment);
});

test("cross-workspace package import matches tags by name and creates missing custom fields only once", async t => {
    const root = workspace(t), path = join(root, "portable.zip"), attr = "custom:" + randomUUID();
    persistDefinition("tags", { id: "tags", ...builtinAttrs.tags, metadata: { options: [{ id: "source", name: "Paper" }] } });
    persistDefinition(attr, { id: attr, type: "string", name: "Project", metadata: {} });
    const { id } = createPage("editable", "Child", { tags: ["source"], [attr]: "Project A" });
    const item = block("view");
    item.payload.view = { ...defaultBlockView(), query: { conditions: [
        { field: { kind: "attribute", id: "tags" }, operator: "any", values: ["source"] }
    ], sort: [] } };
    commitEdit({ pageId: id, batch: 0, blocks: [item], pageChildren: [item.id] }, false);
    assert.equal((await save(path, { ids: [id], depth: 0, excluded: [] }, false, "test")).status, "saved");
    session.close();
    workspace(t);
    persistDefinition("tags", { id: "tags", ...builtinAttrs.tags, metadata: { options: [{ id: "local", name: "Paper" }] } });
    const roots = new Set<string>();
    for (const expected of [1, 0]) {
        const preview = await open(path);
        assert.equal(preview.status, "preview", JSON.stringify(preview));
        assert.equal(preview.added.length, expected);
        const result = confirm(preview.token);
        assert.equal(result.status, "imported", JSON.stringify(result));
        const imported = get(result.roots[0]);
        roots.add(imported.id);
        assert.deepEqual(imported.attributes.tags, ["local"]);
        assert.deepEqual(imported.blocks[imported.children[0]].payload.view?.query.conditions[0].values, ["local"]);
        assert.equal(imported.attributes[attr], "Project A");
        assert.deepEqual(definition("tags").metadata.options, [{ id: "local", name: "Paper" }]);
    }
    assert.equal(roots.size, 2);
});