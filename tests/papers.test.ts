import { pageHistory, workspaceHistory } from "./support/history";
import { openWorkspace, watchKnowledge } from "./support/session";
import { knowledgeServices, paperServices, historyServices, purgeServices, session, type Knowledge, type History, type Papers } from "./support/session";
import { hasFailure } from "./failures";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createWorkspace } from "./support/session";
import * as attachments from "../main/attachments/service";
import { rectanglePoints, rectangleWithinPage } from "../shared/content/anchors";
import { PDF_EXTRACTOR_VERSION } from "../shared/content/pdfText";
import { payload } from "../shared/content/blocks";
import { type AnnotationInput } from "../shared/types/papers";
import { knownCoordinatePdf } from "./fixtures/pdf-text";
import { setLocale } from "../main/ui/i18n";
import { finish as recordHistory } from "../main/knowledge/historyState";

function fixture(t: TestContext): ReturnType<typeof createWorkspace> & { knowledge: Knowledge; papers: Papers; history: History } {
    const workspace = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "paper-")));
    t.after(() => {
        session.close();
    });
    const knowledge = knowledgeServices(), papers = paperServices(), history = historyServices();
    return { ...workspace, knowledge, papers, history };
}
async function importPDF(papers: Papers, path: string): Promise<string> {
    writeFileSync(path, knownCoordinatePdf());
    return (await papers.importFile(path)).pageId;
}
function selection(fileId: string): AnnotationInput {
    return { fileId, pageNumber: 1, rectangles: [{ x: 50, y: 690, width: 70, height: 30 }], quote: "Untrusted client quotation", context: "Context", extractorVersion: PDF_EXTRACTOR_VERSION };
}

test("identical imports create independent papers, attachment rows and files, with size checks and no stored hash", async t => {
    const { knowledge, papers, info, database } = fixture(t);
    const path = join(info.path, "original.pdf"), id = await importPDF(papers, path);
    const files = (await papers.resources(id)).files;
    assert.equal(files.length, 1);
    const imported = knowledge.get(id);
    assert.deepEqual(imported.children, []);
    assert.deepEqual(Object.keys(imported.blocks), [imported.titleBlockId]);
    const other = await papers.importFile(path);
    assert.notEqual(other.pageId, id);
    const second = (await papers.resources(other.pageId)).files[0];
    assert.notEqual(second.id, files[0].id);
    assert.equal(knowledge.list({ kind: "paper" }).total, 2);
    assert.equal(database.prepare("SELECT count(*) FROM attachments").pluck().get(), 2);
    assert.equal(readdirSync(join(info.path, "attachments")).length, 2);
    assert.deepEqual(knowledge.get(id).attributes.source_snapshot, { originalName: "original.pdf" });
    assert.ok(!(database.pragma("table_info(attachments)") as { name: string }[]).some(column => column.name === "sha256"));
    const stored = database.prepare("SELECT stored_name FROM attachments WHERE id=?").get(files[0].id) as { stored_name: string };
    const target = join(info.path, "attachments", stored.stored_name);
    assert.deepEqual(Buffer.from(papers.read(files[0].id)), readFileSync(path));
    const sameSize = Buffer.from(readFileSync(path));
    sameSize[sameSize.length - 1] ^= 1;
    writeFileSync(target, sameSize);
    assert.deepEqual(Buffer.from(papers.read(files[0].id)), sameSize, "reading checks size without a content hash");
    writeFileSync(target, "%PDF-1.4\nreplacement");
    assert.throws(() => papers.read(files[0].id), /attachment-size-changed/);
    assert.equal((await papers.resources(id)).files[0].id, files[0].id);
    assert.deepEqual(Buffer.from(papers.read(second.id)), readFileSync(path));
});

test("papers have only a title and reject body blocks, placements, and child pages", t => {
    const { knowledge, database } = fixture(t);
    const paper = knowledge.create("paper", "A");
    const note = knowledge.create("editable", "B");
    const body = note.children[0], source = pageHistory(paper.id), forbidden = hasFailure("page-body-forbidden");
    const row = { id: randomUUID(), type: "paragraph" as const, payload: payload("paragraph", "Pasted"), children: [] };

    assert.deepEqual(paper.children, []);
    assert.deepEqual(Object.keys(paper.blocks), [paper.titleBlockId]);
    assert.throws(() => knowledge.commitEdit({ pageId: paper.id, batch: 0, blocks: [row], pageChildren: [row.id] }, source), forbidden);
    assert.throws(() => knowledge.commitEdit({ pageId: paper.id, batch: 0, blocks: [], pageChildren: [body], sync: [body] }, source), forbidden);
    assert.throws(() => knowledge.commitEdit({ pageId: paper.id, batch: 0, blocks: [{ ...paper.blocks[paper.titleBlockId], children: [body] }] }, source), forbidden);
    assert.throws(() => knowledge.place({ position: { pageId: paper.id, containerId: paper.id, index: 0, blockId: paper.titleBlockId }, action: "insert", blockId: body }, source), forbidden);
    assert.throws(() => knowledge.create("editable", "C", {}, paper.id), forbidden);
    assert.throws(() => database.prepare("UPDATE pages SET children=? WHERE id=?").run(JSON.stringify([body]), paper.id), /pages_body_forbidden/);
    assert.throws(() => database.prepare("INSERT INTO pages(id, kind, title_block_id, children) VALUES (?, 'paper', ?, ?)").run(randomUUID(), paper.titleBlockId, JSON.stringify([body])), /pages_body_forbidden/);
    assert.deepEqual(knowledge.get(paper.id).children, []);
    assert.equal(knowledge.list({ kind: "editable" }).total, 1);
});

test("paper history cannot restore a body in either direction", t => {
    const { knowledge, history } = fixture(t);
    const note = knowledge.create("editable", "A");
    for (const direction of ["undo", "redo"] as const) {
        const paper = knowledge.create("paper", "B"), source = pageHistory(paper.id), key = "page:" + paper.id;
        const invalid = { [key]: { children: note.children } }, valid = { [key]: { children: [] } };
        recordHistory([{ source, page: paper.id, rows: { before: direction === "undo" ? invalid : valid, after: direction === "redo" ? invalid : valid } }], [], []);
        if (direction === "redo") assert.equal(history.apply(source, "undo").status, "saved");
        const before = history.state(source);
        assert.throws(() => history.apply(source, direction), hasFailure("page-body-forbidden"));
        assert.deepEqual(history.state(source), before);
        assert.deepEqual(knowledge.get(paper.id).children, []);
    }
});

test("annotation creation is retained, reversible and has an empty paragraph, while repeated selections create distinct pages", async t => {
    const { knowledge, papers, info, history } = fixture(t), paperId = await importPDF(papers, join(info.path, "A.pdf"));
    const fileId = (await papers.resources(paperId)).files[0].id, input = selection(fileId), id = await papers.annotate(paperId, input, pageHistory(paperId));
    const page = knowledge.get(id);
    assert.equal(page.kind, "annotation");
    assert.equal(page.attributes.independent, false);
    assert.deepEqual(knowledge.get(paperId).attributes.paper_annotations, [id]);
    assert.equal(page.children.length, 1);
    assert.equal(page.blocks[page.children[0]].type, "paragraph");
    assert.equal(page.excerpt, "");
    assert.match(page.attributes.annotation_quote as string, /HELLO/);
    assert.equal(page.attributes.annotation_color, "yellow");
    assert.equal(page.attributes.annotation_file, fileId);
    const [backlink] = knowledge.backlinks(id);
    assert.equal(backlink.pageKind, "paper");
    assert.deepEqual(backlink.sourceFields, ["paper_annotations"]);
    assert.equal((await papers.resources(paperId)).annotations.length, 1);
    assert.equal(history.apply(pageHistory(paperId), "undo").status, "saved");
    assert.deepEqual(knowledge.get(paperId).attributes.paper_annotations, []);
    assert.equal(knowledge.get(id).attributes.deleted, true);
    assert.deepEqual((await papers.resources(paperId)).annotations, []);
    assert.equal(history.apply(pageHistory(paperId), "redo").status, "saved");
    assert.deepEqual(knowledge.get(paperId).attributes.paper_annotations, [id]);
    assert.equal((await papers.resources(paperId)).annotations[0].id, id);
    const read = knowledge.get.bind(knowledge), reads: string[] = [];
    const observed = t.mock.method(knowledge, "get", (pageId: string) => {
        reads.push(pageId);
        return read(pageId);
    });
    const second = await papers.annotate(paperId, input, pageHistory(paperId));
    assert.ok(!reads.includes(id), "creating another selection never loads an existing annotation body to compare positions");
    observed.mock.restore();
    assert.notEqual(second, id);
    assert.deepEqual(knowledge.get(paperId).attributes.paper_annotations, [id, second]);
    assert.equal(await papers.annotate(paperId, id, pageHistory(paperId)), id, "opening an existing annotation uses its own identity");
    assert.equal((await papers.resources(paperId)).annotations.length, 2);
    history.apply(pageHistory(paperId), "undo");
    assert.deepEqual(knowledge.get(paperId).attributes.paper_annotations, [id]);
    assert.equal(knowledge.flags(second).deleted, true);
    history.apply(pageHistory(paperId), "redo");
    assert.deepEqual(knowledge.get(paperId).attributes.paper_annotations, [id, second]);
    await assert.rejects(papers.annotate(paperId, { ...input, pageNumber: 2 }, pageHistory(paperId)), hasFailure("pdf-page-range"));
    await assert.rejects(papers.annotate(paperId, { ...input, rectangles: [{ x: 600, y: 800, width: 50, height: 10 }] }, pageHistory(paperId)), hasFailure("annotation-outside-page"));
});

test("color, deletion, undo, redo and restore are ordinary annotation edits and preserve paper membership", async t => {
    const { knowledge, papers, info, history } = fixture(t), paperId = await importPDF(papers, join(info.path, "A.pdf"));
    const id = await papers.annotate(paperId, selection((await papers.resources(paperId)).files[0].id), pageHistory(paperId));
    assert.equal(papers.changeAnnotation(id, "green", pageHistory(paperId)).status, "saved");
    assert.equal((await papers.resources(paperId)).annotations[0].color, "green");
    assert.equal(history.apply(pageHistory(paperId), "undo").status, "saved");
    assert.equal((await papers.resources(paperId)).annotations[0].color, "yellow");
    const preview = papers.deleteAnnotation(id, pageHistory(paperId));
    assert.equal(preview.status, "confirmation");
    assert.equal(knowledge.get(id).attributes.deleted, false);
    if (preview.status !== "confirmation") throw new Error("Expected confirmation");
    assert.equal(papers.deleteAnnotation(id, pageHistory(paperId), preview.preview.token).status, "saved");
    assert.equal(knowledge.get(id).attributes.recycle_reason, "manual_delete");
    assert.deepEqual(knowledge.get(paperId).attributes.paper_annotations, [id]);
    assert.equal((await papers.resources(paperId)).annotations.length, 0);
    assert.equal(history.apply(pageHistory(paperId), "undo").status, "saved");
    assert.equal((await papers.resources(paperId)).annotations[0].id, id);
    assert.equal(history.apply(pageHistory(paperId), "redo").status, "saved");
    assert.equal((await papers.resources(paperId)).annotations.length, 0);
    assert.equal(knowledge.restore([id], workspaceHistory).status, "saved");
    assert.equal((await papers.resources(paperId)).annotations[0].id, id);
    assert.equal(knowledge.get(id).attributes.independent, false);
});

test("ordinary reference blocks and inline links retain annotations without displaying or searching a special quote block", async t => {
    const { knowledge, papers, info } = fixture(t), paperId = await importPDF(papers, join(info.path, "A.pdf"));
    const fileId = (await papers.resources(paperId)).files[0].id, id = await papers.annotate(paperId, selection(fileId), pageHistory(paperId));
    const inlineId = await papers.annotate(paperId, { ...selection(fileId), rectangles: [{ x: 150, y: 690, width: 60, height: 30 }] }, pageHistory(paperId));
    const unreferenced = await papers.annotate(paperId, { ...selection(fileId), rectangles: [{ x: 50, y: 690, width: 150, height: 30 }] }, pageHistory(paperId));
    const note = knowledge.create("editable", "B");
    const reference = { id: randomUUID(), type: "blocked_reference" as const, payload: { ...payload("blocked_reference"), target: { kind: "page" as const, id } }, children: [] };
    const inline = { id: randomUUID(), type: "paragraph" as const, payload: { ...payload("paragraph"), inline: [{ type: "inlineReference" as const, attrs: { target: { kind: "page" as const, id: inlineId }, label: knowledge.title(inlineId) } }] }, children: [] };
    assert.equal(knowledge.commitEdit({ pageId: note.id, batch: 0, blocks: [reference, inline], pageChildren: [reference.id, inline.id] }, pageHistory(note.id)).status, "saved");
    assert.deepEqual(knowledge.statement("SELECT target_kind,target_id FROM link_refs WHERE source_id=?").all(reference.id), [{ target_kind: "page", target_id: id }]);
    assert.ok(knowledge.list({ keyword: "HELLO" }).items.some(page => page.id === id));
    knowledge.attributes.cache(id, { annotation_quote: "unique-cache-phrase" });
    assert.deepEqual(knowledge.list({ keyword: "unique-cache-phrase" }).items.map(page => page.id), [id]);
    const preview = knowledge.trash([paperId], workspaceHistory);
    if (preview.status !== "confirmation") throw new Error("Expected confirmation");
    assert.equal(knowledge.trash([paperId], workspaceHistory, preview.preview.token).status, "saved");
    assert.equal(knowledge.flags(id).deleted, false);
    assert.equal(knowledge.flags(inlineId).deleted, false);
    assert.equal(knowledge.flags(unreferenced).deleted, true);
});

test("extractor refresh updates cache attributes without history or modification times", async t => {
    const { knowledge, papers, info, history, database } = fixture(t), paperId = await importPDF(papers, join(info.path, "A.pdf"));
    const id = await papers.annotate(paperId, selection((await papers.resources(paperId)).files[0].id), pageHistory(paperId)), original = (await papers.resources(paperId)).annotations.find(annotation => annotation.id === id)!;
    knowledge.attributes.cache(id, { annotation_quote: "stale", annotation_context: "stale", annotation_extractor: "old" });
    const before = knowledge.get(id), undo = history.state(pageHistory(paperId)), modified = database.prepare("SELECT last_modified_at FROM workspace_meta").pluck().get();
    const refreshed = (await papers.resources(paperId)).annotations.find(annotation => annotation.id === id)!;
    assert.equal(refreshed.quote, original.quote);
    assert.equal(refreshed.context, original.quote);
    assert.equal(refreshed.extractorVersion, PDF_EXTRACTOR_VERSION);
    assert.deepEqual(refreshed.rectangles, original.rectangles);
    assert.deepEqual(history.state(pageHistory(paperId)), undo);
    assert.equal(knowledge.get(id).attributes.modified_at, before.attributes.modified_at);
    assert.equal(database.prepare("SELECT last_modified_at FROM workspace_meta").pluck().get(), modified);
});

test("encrypted PDF passwords stay transient and repeated selections produce independent annotation pages", async t => {
    const { knowledge, papers, info } = fixture(t), path = join(info.path, "encrypted.pdf");
    writeFileSync(path, readFileSync(join(process.cwd(), "tests/fixtures/protected.pdf")));
    const paperId = (await papers.importFile(path)).pageId, fileId = (await papers.resources(paperId)).files[0].id;
    await assert.rejects(papers.annotate(paperId, selection(fileId), pageHistory(paperId)), hasFailure("pdf-password-required"));
    await assert.rejects(papers.unlockPDF(fileId, "incorrect"), hasFailure("pdf-password-incorrect"));
    await papers.unlockPDF(fileId, "reader-pass");
    const id = await papers.annotate(paperId, selection(fileId), pageHistory(paperId)), original = (await papers.resources(paperId)).annotations.find(annotation => annotation.id === id)!;
    await assert.rejects(papers.unlockPDF(fileId, "incorrect"), hasFailure("pdf-password-incorrect"));
    const second = await papers.annotate(paperId, selection(fileId), pageHistory(paperId), "green");
    assert.notEqual(second, id);
    assert.equal((await papers.resources(paperId)).annotations.length, 2);
    assert.equal((await papers.resources(paperId)).annotations.find(annotation => annotation.id === second)?.color, "green");
    knowledge.attributes.cache(id, { annotation_quote: "stale", annotation_extractor: "old" });
    session.close();
    const reopened = openWorkspace(info.path);
    const restarted = paperServices();
    assert.equal((await restarted.resources(paperId)).annotations[0].quote, "");
    await restarted.unlockPDF(fileId, "reader-pass");
    assert.equal((await restarted.resources(paperId)).annotations[0].quote, original.quote);
    assert.ok(!String(reopened.database.prepare("SELECT group_concat(value) FROM page_attrs").pluck().get()).includes("reader-pass"));
});

test("annotation text controls the reader icon, while the paper's history spans paper and popup edits", async t => {
    const { knowledge, papers, info, history } = fixture(t), paperId = await importPDF(papers, join(info.path, "A.pdf"));
    const id = await papers.annotate(paperId, selection((await papers.resources(paperId)).files[0].id), pageHistory(paperId));
    const paper = knowledge.get(paperId), title = paper.blocks[paper.titleBlockId];
    knowledge.commitEdit({ pageId: paperId, batch: 0, blocks: [{ ...title, payload: payload("title", "Paper edit") }] }, pageHistory(paperId));
    const note = knowledge.get(id), body = note.blocks[note.children[0]];
    knowledge.commitEdit({ pageId: id, batch: 0, blocks: [{ ...body, payload: payload("paragraph", "Popup text") }] }, pageHistory(paperId));
    const [updated] = (await papers.resources(paperId)).annotations;
    assert.equal(updated.hasText, true);
    assert.equal(updated.excerpt, "Popup text");
    assert.equal(history.apply(pageHistory(paperId), "undo").status, "saved");
    assert.equal((await papers.resources(paperId)).annotations[0].hasText, false);
    assert.equal(knowledge.title(paperId), "Paper edit");
    assert.equal(history.apply(pageHistory(paperId), "undo").status, "saved");
    assert.equal(knowledge.title(paperId), paper.title);
});

test("a recycled paper can display attached highlights that followed it into the recycle bin", async t => {
    const { knowledge, papers, info } = fixture(t), paperId = await importPDF(papers, join(info.path, "A.pdf"));
    const fileId = (await papers.resources(paperId)).files[0].id, source = pageHistory(paperId);
    const previous = await papers.annotate(paperId, selection(fileId), source);
    const kept = await papers.annotate(paperId, selection(fileId), source);
    const remove = papers.deleteAnnotation(previous, source);
    if (remove.status !== "confirmation") throw Error("Expected confirmation");
    papers.deleteAnnotation(previous, source, remove.preview.token);
    const trash = knowledge.trash([paperId], workspaceHistory);
    if (trash.status !== "confirmation") throw Error("Expected confirmation");
    knowledge.trash([paperId], workspaceHistory, trash.preview.token);
    assert.equal(knowledge.flags(kept).deleted, true);
    assert.deepEqual((await papers.resources(paperId, fileId)).annotations.map(item => item.id), [kept]);
    await assert.rejects(papers.annotate(paperId, selection(fileId), source), hasFailure("page-recycled-readonly"));
    const attachment = join(info.path, "second.pdf");
    writeFileSync(attachment, knownCoordinatePdf());
    assert.deepEqual((await papers.importPaths([attachment], source, paperId)).failures.map(row => row.error.kind), ["page-recycled-readonly"]);
    assert.equal(knowledge.restore([paperId], source).status, "saved");
    assert.equal(knowledge.flags(kept).deleted, false);
    assert.equal(knowledge.flags(previous).deleted, true);
});

test("reading position remains a paper attribute without edit conflicts or timestamp changes", async t => {
    const { knowledge, papers, info } = fixture(t);
    const id = await importPDF(papers, join(info.path, "reading.pdf")), file = (await papers.resources(id)).files[0];
    const before = knowledge.get(id);
    papers.position(id, file.id, { page: 1, scale: "page-width", rotation: 90, left: 10, top: 700 });
    const after = knowledge.get(id);
    assert.deepEqual(after.blocks, before.blocks);
    assert.deepEqual(after.children, before.children);
    assert.equal(after.attributes.modified_at, before.attributes.modified_at);
    assert.deepEqual(after.attributes.reading_position, { [file.id]: { page: 1, scale: "page-width", rotation: 90, left: 10, top: 700 } });
    assert.throws(() => papers.position(id, randomUUID(), { page: 1, scale: 1, rotation: 0, left: 0, top: 0 }), hasFailure("paper-invalid-position"));
    const preview = knowledge.trash([id], workspaceHistory);
    assert.equal(preview.status, "confirmation");
    assert.equal(knowledge.trash([id], workspaceHistory, preview.preview.token).status, "saved");
    const changes: unknown[] = [];
    const unsubscribe = watchKnowledge(change => changes.push(change));
    t.after(unsubscribe);
    assert.throws(() => papers.position(id, file.id, { page: 4, scale: 2, rotation: 0, left: 0, top: 0 }), hasFailure("page-recycled-readonly"));
    assert.deepEqual(changes, []);
    assert.deepEqual(knowledge.get(id).attributes.reading_position, after.attributes.reading_position);
});

test("annotation rectangles stay in PDF user space including non-zero and negative page origins", () => {
    const rect = { x: 90, y: 720, width: 240, height: 40 };
    assert.deepEqual(rectanglePoints(rect), [90, 720, 330, 760]);
    assert.ok(rectangleWithinPage(rect, [30, 40, 630, 840]));
    assert.ok(rectangleWithinPage({ x: -10, y: -20, width: 15, height: 10 }, [-30, -40, 100, 200]));
    assert.ok(!rectangleWithinPage({ ...rect, width: 700 }, [30, 40, 630, 840]));
    assert.ok(!rectangleWithinPage({ ...rect, x: Number.NaN }, [30, 40, 630, 840]));
});

test("annotation source distinguishes manual recycling from recycling with the paper and reports restoration", async t => {
    const { knowledge, papers, info } = fixture(t), paperId = await importPDF(papers, join(info.path, "A.pdf"));
    const { id: fileId } = (await papers.resources(paperId)).files[0];
    const note = await papers.annotate(paperId, selection(fileId), pageHistory(paperId));
    const cascade = await papers.annotate(paperId, selection(fileId), pageHistory(paperId));
    const trash = (id: string): void => {
        const result = knowledge.trash([id], workspaceHistory);
        assert.equal(result.status, "confirmation");
        if (result.status === "confirmation") assert.equal(knowledge.trash([id], workspaceHistory, result.preview.token).status, "saved");
    };

    assert.equal(papers.annotationPaper(note).annotation.status, "active");
    trash(note);
    assert.equal(papers.annotationPaper(note).annotation.status, "manual");
    assert.deepEqual((await papers.resources(paperId)).annotations.map(item => item.id), [cascade]);
    trash(paperId);
    assert.equal(papers.annotationPaper(note).annotation.status, "manual");
    assert.equal(papers.annotationPaper(cascade).annotation.status, "unreachable");
    assert.equal(papers.annotationPaper(cascade).paper?.recycled, true);
    assert.deepEqual((await papers.resources(paperId)).annotations.map(item => item.id), [cascade]);
    knowledge.restore([paperId, note], workspaceHistory);
    assert.equal(papers.annotationPaper(note).annotation.status, "active");
    assert.equal(papers.annotationPaper(cascade).annotation.status, "active");
});

test("annotation file references retain detached files and permanently deleted annotations are excluded from resources", async t => {
    const { knowledge, papers, info } = fixture(t), path = join(info.path, "A.pdf"), paperId = await importPDF(papers, path);
    const file = (await papers.resources(paperId)).files[0], id = await papers.annotate(paperId, selection(file.id), pageHistory(paperId));
    knowledge.commitEdit({ pageId: paperId, batch: 0, blocks: [], attributes: { paper_files: [] } }, pageHistory(paperId));
    assert.deepEqual(attachments.unreferencedFiles(knowledge.db), []);
    assert.equal((await papers.resources(paperId)).annotations.length, 0);
    assert.match(String((await papers.get(id)).attributes.annotation_quote), /HELLO/);
    const other = (await papers.importFile(path)).pageId;
    await assert.rejects(papers.annotate(other, selection(file.id), pageHistory(other)), /paper-file-removed/);
    const otherFile = (await papers.resources(other)).files[0];
    const otherAnnotation = await papers.annotate(other, selection(otherFile.id), pageHistory(other));
    const removal = papers.deleteAnnotation(id, pageHistory(paperId));
    if (removal.status !== "confirmation") throw new Error("Expected confirmation");
    papers.deleteAnnotation(id, pageHistory(paperId), removal.preview.token);
    const purge = purgeServices(), preview = purge.purge([id]);
    if (preview.status !== "confirmation") throw new Error("Expected confirmation");
    assert.equal(purge.purge([id], preview.token).status, "deleted");
    assert.equal(knowledge.resolve({ kind: "page", id }), null);
    assert.deepEqual((await papers.resources(paperId)).annotations, []);
    assert.deepEqual(knowledge.get(other).attributes.paper_annotations, [otherAnnotation]);
    assert.ok(!papers.files().some(row => row.id === file.id));
    assert.deepEqual(attachments.unreferencedFiles(knowledge.db), []);
});

test("removed attachment annotations move between resource groups through history", async t => {
    const { knowledge, papers, info, history } = fixture(t);
    const paperId = await importPDF(papers, join(info.path, "first.pdf")), source = pageHistory(paperId);
    const second = join(info.path, "second.pdf");
    writeFileSync(second, knownCoordinatePdf());
    assert.deepEqual((await papers.importPaths([second], source, paperId)).failures, []);
    const [first, other] = (await papers.resources(paperId)).files;
    const original = await papers.annotate(paperId, selection(first.id), source);
    const current = await papers.annotate(paperId, selection(other.id), source);

    const setFiles = (paper_files: string[]): void => {
        assert.equal(knowledge.commitEdit({ pageId: paperId, batch: 0, blocks: [], attributes: { paper_files } }, source).status, "saved");
    };
    const groups = async (fileId?: string): Promise<string[][]> => {
        const resources = await papers.resources(paperId, fileId);
        return [resources.annotations.map(item => item.id), resources.removedAnnotations.map(item => item.id)];
    };
    assert.deepEqual(await groups(first.id), [[original], []]);
    assert.deepEqual(await groups(other.id), [[current], []]);

    unlinkSync(papers.externalPath(first.id));
    assert.equal(papers.annotationPaper(original).attachment.readable, false);
    assert.deepEqual(await groups(first.id), [[original], []]);
    assert.deepEqual(await groups(other.id), [[current], []]);

    setFiles([other.id]);
    assert.deepEqual(await groups(other.id), [[current], [original]]);
    assert.equal(history.apply(source, "undo").status, "saved");
    assert.deepEqual(await groups(first.id), [[original], []]);
    assert.equal(history.apply(source, "redo").status, "saved");
    assert.deepEqual(await groups(other.id), [[current], [original]]);
    setFiles([]);
    assert.deepEqual(await groups(), [[], [original, current]]);

    knowledge.attributes.cache(original, { annotation_quote: "Stored quotation", annotation_extractor: "old" });
    assert.equal((await papers.get(original)).attributes.annotation_quote, "Stored quotation");
    assert.equal((await papers.resources(paperId)).removedAnnotations[0].quote, "Stored quotation");
    assert.equal(papers.changeAnnotation(original, "pink", source).status, "saved");
    assert.equal((await papers.resources(paperId)).removedAnnotations[0].color, "pink");

    const removal = papers.deleteAnnotation(original, source);
    assert.ok(removal.status === "confirmation");
    assert.equal(papers.deleteAnnotation(original, source, removal.preview.token).status, "saved");
    assert.deepEqual(await groups(), [[], [current]]);
    assert.equal(history.apply(source, "undo").status, "saved");
    assert.deepEqual(await groups(), [[], [original, current]]);
    assert.equal(history.apply(source, "redo").status, "saved");
    assert.deepEqual(await groups(), [[], [current]]);

    const paperRemoval = knowledge.trash([paperId], workspaceHistory);
    assert.ok(paperRemoval.status === "confirmation");
    assert.equal(knowledge.trash([paperId], workspaceHistory, paperRemoval.preview.token).status, "saved");
    assert.equal(papers.annotationPaper(current).annotation.status, "unreachable");
    assert.deepEqual(await groups(), [[], [current]]);
    assert.equal(knowledge.restore([paperId, original], workspaceHistory).status, "saved");
    assert.deepEqual(await groups(), [[], [original, current]]);
});

test("identical PDFs have independent annotations and a second paper cannot adopt an existing annotation", async t => {
    const { knowledge, papers, info, history } = fixture(t), path = join(info.path, "A.pdf"), first = await importPDF(papers, path);
    const file = (await papers.resources(first)).files[0], id = await papers.annotate(first, selection(file.id), pageHistory(first));
    const second = (await papers.importFile(path)).pageId;
    const secondFile = (await papers.resources(second)).files[0];
    const secondId = await papers.annotate(second, selection(secondFile.id), pageHistory(second));
    assert.notEqual(secondId, id);
    assert.deepEqual((await papers.resources(second)).annotations[0].rectangles, (await papers.resources(first)).annotations[0].rectangles);
    assert.throws(() => knowledge.attributes.write(second, { paper_annotations: [id, secondId] }, true), /annotation-owned/);
    assert.throws(() => knowledge.create("paper", "C", { paper_annotations: [id] }), /annotation-owned/);
    assert.equal(history.apply(pageHistory(first), "undo").status, "saved");
    assert.deepEqual(knowledge.get(first).attributes.paper_annotations, []);
    assert.deepEqual(knowledge.get(second).attributes.paper_annotations, [secondId]);
    assert.equal(knowledge.flags(id).deleted, true);
    assert.equal((await papers.resources(second)).annotations[0].id, secondId);
    history.apply(pageHistory(first), "redo");
    const removal = knowledge.trash([first], workspaceHistory);
    if (removal.status === "confirmation") knowledge.trash([first], workspaceHistory, removal.preview.token);
    assert.throws(() => knowledge.attributes.write(second, { paper_annotations: [id, secondId] }, true), /annotation-owned/, "recycled annotations still belong to their original paper");
});

test("annotation edits refresh highlights and shared history without marking the paper changed", async t => {
    const { knowledge, papers, info, history } = fixture(t), paperId = await importPDF(papers, join(info.path, "A.pdf")), fileId = (await papers.resources(paperId)).files[0].id;
    const id = await papers.annotate(paperId, selection(fileId), pageHistory(paperId));
    assert.equal(history.state(pageHistory(paperId)).canUndo, true);
    const annotation = knowledge.get(id), body = annotation.blocks[annotation.children[0]], changes: import("../shared/types/content").KnowledgeChange[] = [];
    t.after(watchKnowledge(change => changes.push(change)));
    knowledge.commitEdit({ pageId: id, batch: 0, blocks: [{ ...body, payload: payload("paragraph", "B") }] }, pageHistory(id));
    assert.equal(history.state(pageHistory(paperId)).canUndo, true);
    assert.deepEqual(changes[0].pages, [id]);
    assert.deepEqual(changes[0].summaryPages, [id]);
    assert.deepEqual(changes[0].highlightPages, [paperId]);
    assert.equal(history.apply(pageHistory(paperId), "undo").status, "saved");
    assert.equal(knowledge.get(id).excerpt, "");
    changes.length = 0;
    papers.changeAnnotation(id, "pink", pageHistory(id));
    assert.deepEqual(changes[0].pages, [id]);
    assert.deepEqual(changes[0].highlightPages, [paperId]);
});

test("path imports isolate bad files and append ordinary attachments to the requested paper", async t => {
    const { knowledge, papers, info, history } = fixture(t);
    const first = join(info.path, "A.pdf"), bad = join(info.path, "B.pdf"), second = join(info.path, "C.PDF"), note = join(info.path, "notes.txt");
    writeFileSync(first, knownCoordinatePdf());
    writeFileSync(second, knownCoordinatePdf());
    writeFileSync(bad, "invalid");
    writeFileSync(note, "notes");
    const result = await papers.importPaths([first, bad, join(info.path, "missing.pdf"), second, note, info.path], workspaceHistory);
    assert.equal(result.pages.length, 2);
    assert.deepEqual(result.failures.map(f => f.error.kind), ["pdf-invalid", "file-missing", "import-pdf-only", "import-regular-file"]);
    const id = result.pages[0];
    const batch = await papers.importPaths([note, bad, second], pageHistory(id), id);
    assert.deepEqual(batch.pages, [id, id]);
    assert.deepEqual(batch.failures.map(f => [f.name, f.error.kind]), [["B.pdf", "pdf-invalid"]]);
    assert.equal(knowledge.list({ kind: "paper" }).total, 2);
    assert.deepEqual((await papers.resources(id)).files.map(f => f.originalName), ["A.pdf", "notes.txt", "C.PDF"]);
    assert.equal(history.apply(pageHistory(id), "undo").status, "saved");
    assert.deepEqual((await papers.resources(id)).files.map(f => f.originalName), ["A.pdf"]);
    assert.equal(history.apply(pageHistory(id), "redo").status, "saved");
    assert.deepEqual((await papers.resources(id)).files.map(f => f.originalName), ["A.pdf", "notes.txt", "C.PDF"]);
});

test("purging filtered results includes dependent annotations in the preview and preserves unrelated notes", t => {
    const { knowledge } = fixture(t), purge = purgeServices();
    const paper = knowledge.create("paper", "A"), note = knowledge.create("editable", "B");
    const annotation = knowledge.create("annotation", "C", { independent: false }, paper.id);
    const preview = knowledge.trash([paper.id, note.id], workspaceHistory);
    assert.ok(preview.status === "confirmation");
    assert.equal(knowledge.trash([paper.id, note.id], workspaceHistory, preview.preview.token).status, "saved");
    assert.equal(knowledge.get(annotation.id).attributes.deleted, true);
    const visible = purge.purge([paper.id]);
    assert.ok(visible.status === "confirmation");
    assert.deepEqual(visible.pages.toSorted((a, b) => a.title.localeCompare(b.title)), [
        { id: paper.id, title: "A" },
        { id: annotation.id, title: "C" }
    ]);
    const result = purge.purge([paper.id], visible.token);
    assert.ok(result.status === "deleted");
    assert.deepEqual(result.pages, [paper.id, annotation.id].sort());
    assert.deepEqual(knowledge.list({ deleted: true }).items.map(page => page.id), [note.id]);
    assert.equal(knowledge.resolve({ kind: "page", id: annotation.id }), null);
});

test("purging filtered results preserves a recycled annotation retained by an excluded note", t => {
    const { knowledge } = fixture(t), purge = purgeServices();
    const paper = knowledge.create("paper", "A");
    const annotation = knowledge.create("annotation", "B", {}, paper.id);
    const note = knowledge.create("editable", "C", { links: [annotation.id] });
    const preview = knowledge.trash([paper.id, note.id], workspaceHistory);
    assert.ok(preview.status === "confirmation");
    assert.equal(knowledge.trash([paper.id, note.id], workspaceHistory, preview.preview.token).status, "saved");
    const visible = purge.purge([paper.id]);
    assert.ok(visible.status === "confirmation");
    assert.deepEqual(visible.pages, [{ id: paper.id, title: "A" }]);
    const result = purge.purge([paper.id], visible.token);
    assert.ok(result.status === "deleted");
    assert.deepEqual(result.pages, [paper.id]);
    assert.equal(knowledge.get(note.id).attributes.deleted, true);
    assert.deepEqual(knowledge.get(note.id).attributes.links, [annotation.id]);
    assert.equal(knowledge.get(annotation.id).attributes.deleted, true);
});

test("an empty area is stored and retains its localized title after the language changes", async t => {
    const { papers, knowledge, info } = fixture(t);
    setLocale("en");
    t.after(() => setLocale("zh-CN"));
    const owner = await importPDF(papers, join(info.path, "area.pdf")), fileId = (await papers.resources(owner)).files[0].id;
    const area = { ...selection(fileId), rectangles: [{ x: 50, y: 400, width: 70, height: 30 }] };
    await assert.rejects(papers.annotate(owner, area, pageHistory(owner), "yellow", "text"), hasFailure("annotation-invalid-input"));
    const id = await papers.annotate(owner, area, pageHistory(owner), "green", "area");
    setLocale("zh-CN");
    const annotation = (await papers.resources(owner)).annotations.find(item => item.id === id)!;
    assert.equal(annotation.quote, "");
    assert.equal(annotation.title, "Page 1 area annotation");
    assert.equal(knowledge.get(id).title, annotation.title);
    assert.deepEqual(annotation.rectangles, area.rectangles);
});

test("moving an annotation updates only its anchor and source text, supports undo and rejects a stale anchor", async t => {
    const { papers, knowledge, history, info } = fixture(t);
    const owner = await importPDF(papers, join(info.path, "move.pdf")), fileId = (await papers.resources(owner)).files[0].id;
    const source = pageHistory(owner), original = selection(fileId), id = await papers.annotate(owner, original, source, "pink");
    const before = knowledge.get(id), bytes = papers.read(fileId);
    const moved = { ...original, rectangles: [{ x: 150, y: 690, width: 60, height: 30 }] };
    assert.equal(await papers.prepareAnnotation(owner, moved), true);
    assert.equal(papers.moveAnnotation(id, original, moved, source, "area").status, "saved");
    const current = knowledge.get(id);
    assert.notDeepEqual(current.attributes.annotation_position, before.attributes.annotation_position);
    for (const [attr, value] of Object.entries(before.attributes)) {
        if (["annotation_position", "annotation_quote", "annotation_context", "annotation_extractor"].includes(attr)) continue;
        assert.deepEqual(current.attributes[attr], value, attr);
    }
    assert.deepEqual(current.blocks, before.blocks);
    assert.equal(current.title, before.title);
    const currentHistory = history.state(source);
    assert.throws(() => papers.moveAnnotation(id, original, moved, source, "area"), hasFailure("annotation-position-stale"));
    const foreign = await importPDF(papers, join(info.path, "foreign.pdf"));
    const foreignId = (await papers.resources(foreign)).files[0].id;
    assert.equal(await papers.prepareAnnotation(foreign, selection(foreignId)), true);
    assert.throws(() => papers.moveAnnotation(id, moved, selection(foreignId), source, "area"), hasFailure("paper-file-removed"));
    assert.throws(() => papers.moveAnnotation(id, moved, { ...moved, rectangles: [{ x: 600, y: 800, width: 50, height: 10 }] }, source, "area"), hasFailure("annotation-outside-page"));
    assert.deepEqual(history.state(source), currentHistory);
    assert.deepEqual(knowledge.get(id).attributes, current.attributes);
    assert.equal(history.apply(source, "undo").status, "saved");
    assert.deepEqual(knowledge.get(id).attributes.annotation_position, before.attributes.annotation_position);
    assert.equal(history.apply(source, "redo").status, "saved");
    assert.deepEqual(knowledge.get(id).attributes.annotation_position, current.attributes.annotation_position);
    assert.deepEqual(papers.read(fileId), bytes);
});