import { pageHistory, workspaceHistory } from "./support/history";
import { knowledgeServices, feedServices, paperServices, historyServices, purgeServices, session } from "./support/session";
import { hasFailure } from "./failures";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { FeedError, type FeedResult } from "../main/feed/parser";
import { payload } from "../shared/content/blocks";
import { createWorkspace, openTest } from "./support/session";
import * as settings from "../main/settings/store";
import * as feed from "../main/feed/service";
import { cancel as cancelOperation, list as operationRows } from "../main/operations";
import { downloadAttachment, saveSubscription } from "../renderer/components/Feed/operations";
import { PageWrites } from "../renderer/components/Knowledge/pageWrites";
import { pendingWrites, trackWrite } from "../renderer/components/Knowledge/writeTracker";
import { createVisits } from "../renderer/components/Tab/visits";
import { knownCoordinatePdf } from "./fixtures/pdf-text";
import { type FeedEntry, type FeedSource, type FeedState } from "../shared/types/feed";

function entry(values: Partial<FeedEntry>): FeedEntry {
    return { externalId: null, title: "Untitled", url: null, pdfURL: null, authors: "", summary: "", content: "", fullContent: false, publishedAt: null, ...values };
}

test("feed pages own settings and timers while refresh preserves item state and timestamp units", async t => {
    const workspace = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "feed-current-")), {
        timeZone: () => "UTC", clock: () => now, loadFeed: async request => {
            requested.push(request.url);
            return { entries: request.url.endsWith("/never") ? [] : [entry({ externalId: "guid-1", title: "Read article", url: "https://example.org/1", content: "<p>Body</p>", fullContent: true, publishedAt: published }), entry({ externalId: "guid-3", title: "New article" })], title: "", url: request.url, etag: "v1", lastModified: null };
        }
    });
    t.after(() => session.close());
    const database = workspace.database;
    const now = Date.UTC(2026, 10, 1), published = Date.UTC(2026, 9, 7), knowledge = knowledgeServices();
    const source = knowledge.create("feed", "Saved feed", { feed_url: "https://example.org/feed", feed_last_refreshed: now / 1000, feed_last_added: 2, feed_error: "Network unavailable" });
    const never = knowledge.create("feed", "Never fetched", { feed_url: "https://example.org/never" });
    const insert = database.prepare("INSERT INTO feed_items(id,source_id,external_id,title,url,authors,summary,published_at,is_read) VALUES (?,?,?,?,?,'Author','Summary',?,?)");
    insert.run("read", source.id, "guid-1", "Read article", "https://example.org/1?utm_source=rss", published, 1);
    insert.run("unread", source.id, "guid-2", "Unread article", null, null, 0);
    assert.deepEqual(knowledge.get(source.id).children, []);
    assert.equal(database.prepare("SELECT count(*) FROM timers").pluck().get(), 2);
    const requested: string[] = [];
    const service = feedServices();
    const modified = knowledge.get(source.id).attributes.modified_at;
    await service.checkDue();
    assert.deepEqual(requested.sort(), [source.attributes.feed_url, never.attributes.feed_url].sort());
    assert.equal(operationRows().filter(row => row.kind === "feed").length, 0, "successful automatic refreshes are dismissed");
    const state = service.getState({});
    assert.deepEqual([state.total, state.unreadCount], [3, 2]);
    assert.deepEqual(state.sources.map(row => [row.name, row.lastAdded, row.error]), [["Never fetched", 0, null], ["Saved feed", 1, null]]);
    assert.deepEqual([service.getItem("read").isRead, service.getItem("read").content], [true, "<p>Body</p>"]);
    assert.equal(knowledge.get(source.id).attributes.feed_etag, "v1");
    assert.equal(knowledge.get(source.id).attributes.feed_last_refreshed, now / 1000);
    assert.equal(knowledge.get(source.id).attributes.modified_at, modified);
    assert.equal(knowledge.list({ kind: "feed" }).total, 2);
    assert.equal(knowledge.list({ keyword: "Saved feed" }).total, 1);
    assert.throws(() => knowledge.commitEdit({ pageId: source.id, batch: 0, blocks: [], attributes: { feed_refresh: { every: 5, unit: "minute" } } }, pageHistory(source.id)), hasFailure("feed-invalid-interval"));
    assert.throws(() => knowledge.commitEdit({ pageId: source.id, batch: 0, blocks: [], pageChildren: [source.titleBlockId] }, pageHistory(source.id)), hasFailure("page-body-forbidden"));
    assert.deepEqual(database.pragma("foreign_key_check"), []);
});

test("a subscription item becomes a paper page in the library and stays linked to it", async t => {
    const workspace = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "feed-")), {
        loadFeed: async request => ({
            entries: [
                entry({ externalId: "http://arxiv.org/abs/2610.00001v1", title: "Language models", url: "https://arxiv.org/abs/2610.00001v1", authors: "Alice, Bob", summary: "We study models.", publishedAt: published }),
                entry({ externalId: "bare", title: "No link or date" })
            ],
            title: "", url: request.url, etag: null, lastModified: null
        })
    });
    t.after(() => {
        session.close();
    });
    const knowledge = knowledgeServices(), papers = paperServices();
    const published = Date.UTC(2026, 9, 7, 10);
    const service = feedServices();
    const source = await service.saveSource({ name: "arXiv cs.AI", url: "https://rss.arxiv.org/atom/cs.AI" });
    const [item, bare] = service.getState({}).items;
    await service.saveSource({ id: source, name: "arXiv cs.AI", url: "https://rss.arxiv.org/atom/cs.LG" });
    assert.ok(!workspace.database.pragma("table_info(feed_items)").some((column: { name: string }) => column.name === "origin_snapshot"));
    const pageId = service.importItem(item.id);
    const page = knowledge.get(pageId);
    assert.deepEqual([page.kind, page.title, page.attributes.deleted], ["paper", "Language models", false]);
    assert.deepEqual([page.attributes.paper_authors, page.attributes.paper_url, page.attributes.paper_abstract, page.attributes.paper_year],
        ["Alice, Bob", "https://arxiv.org/abs/2610.00001v1", "We study models.", "2026-10-07"]);
    const snapshot = page.attributes.source_snapshot as { kind: string; identity: unknown; raw: Record<string, unknown> };
    assert.deepEqual(snapshot.identity, { kind: "feed", id: item.id });
    assert.equal(snapshot.kind, "feed");
    assert.deepEqual([snapshot.raw.id, snapshot.raw.sourceId, snapshot.raw.sourceName, snapshot.raw.feedURL, snapshot.raw.externalId, snapshot.raw.url],
        [item.id, source, "arXiv cs.AI", "https://rss.arxiv.org/atom/cs.LG", "http://arxiv.org/abs/2610.00001v1", "https://arxiv.org/abs/2610.00001v1"]);
    assert.equal(page.attributes.paper_doi, "10.48550/arxiv.2610.00001");
    assert.ok(knowledge.list({ kind: "paper" }).items.some(row => row.id === pageId));
    assert.equal(papers.state(pageId), "saved");
    assert.equal(service.importItem(item.id), pageId);
    assert.equal(knowledge.list({ kind: "paper" }).total, 1);

    // An item without a link or date still makes a valid paper.
    const second = knowledge.get(service.importItem(bare.id));
    assert.deepEqual([second.title, second.attributes.paper_url, second.attributes.paper_year, second.attributes.paper_authors], ["No link or date", "", "", ""]);

    // A paper in the recycle bin is reported, and only replaced when the reader asks.
    const removal = knowledge.trash([pageId], workspaceHistory);
    if (removal.status === "confirmation") knowledge.trash([pageId], workspaceHistory, removal.preview.token);
    assert.equal(service.getItem(item.id).paperState, "recycled");
    assert.throws(() => service.importItem(item.id), hasFailure("feed-reimport-confirmation"));
    const replacement = service.importItem(item.id, true);
    assert.notEqual(replacement, pageId);
    assert.deepEqual([service.getItem(item.id).paperState, knowledge.get(replacement).title], ["saved", "Language models"]);
    // A link to a page that is not a paper, or no longer exists, is reported as missing.
    workspace.database.prepare("UPDATE feed_items SET paper_id = ? WHERE id = ?").run(randomUUID(), item.id);
    assert.equal(service.getItem(item.id).paperState, "missing");
    workspace.database.prepare("UPDATE feed_items SET paper_id = ? WHERE id = ?").run(knowledge.create("editable", "Note").id, item.id);
    assert.equal(service.getItem(item.id).paperState, "missing");
});

test("a downloaded PDF attaches to its committed paper as independent bytes, and refetching creates another attachment", async t => {
    const workspace = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "feed-pdf-")), {
        loadFeed: async request => ({
            entries: [entry({ externalId: "download", title: "Subscribed paper", pdfURL })],
            title: "", url: request.url, etag: null, lastModified: null
        })
    });
    t.after(() => {
        session.close();
    });
    const knowledge = knowledgeServices(), papers = paperServices();
    const data = knownCoordinatePdf(), original = join(workspace.info.path, "original.pdf");
    writeFileSync(original, data);
    const existingPage = (await papers.importFile(original)).pageId;
    let requests = 0;
    const server = createServer((_request, response) => {
        requests++;
        response.end(data);
    });
    t.after(() => {
        server.closeAllConnections();
        return new Promise<void>(resolve => server.close(() => resolve()));
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const pdfURL = `http://127.0.0.1:${address.port}/paper.pdf`;
    const service = feedServices();
    await service.saveSource({ name: "Downloads", url: `http://127.0.0.1:${address.port}/feed` });
    const [item] = service.getState({}).items;
    const pageId = service.importItem(item.id);
    assert.notEqual(pageId, existingPage);
    assert.equal(workspace.database.inTransaction, false);
    assert.equal(knowledge.get(pageId).title, "Subscribed paper");
    assert.equal(papers.hasPDF(pageId), false);
    assert.equal(service.getItem(item.id).pdfStatus, "idle");
    const pending = service.fetchPDF(item.id);
    assert.equal(service.getItem(item.id).pdfStatus, "downloading");
    const file = await pending;
    assert.ok(file);
    assert.equal(papers.hasPDF(pageId), false);
    papers.attachFile(file.pageId, "paper_files", file.fileId, workspaceHistory);
    assert.equal(service.getItem(item.id).pdfStatus, "saved");
    const originalFiles = (await papers.resources(existingPage)).files;
    const downloadedFiles = (await papers.resources(pageId)).files;
    assert.equal(downloadedFiles.length, 1);
    assert.notEqual(downloadedFiles[0].id, originalFiles[0].id);
    assert.deepEqual(Buffer.from(papers.read(downloadedFiles[0].id)), Buffer.from(data));
    assert.equal(workspace.database.prepare("SELECT count(*) FROM attachments").pluck().get(), 2);
    assert.equal(knowledge.list({ kind: "paper" }).total, 2);
    assert.equal(service.getItem(item.id).paperId, pageId);
    await service.fetchPDF(item.id);
    assert.equal(requests, 1);
    assert.deepEqual(knowledge.get(pageId).attributes.paper_files, [downloadedFiles[0].id]);
    assert.equal(knowledge.commitEdit({ pageId, batch: 0, blocks: [], attributes: { paper_files: [] } }, pageHistory(pageId)).status, "saved");
    assert.equal(papers.hasPDF(pageId), false);
    assert.notEqual(service.getItem(item.id).pdfStatus, "saved");
    const second = await service.fetchPDF(item.id);
    assert.ok(second);
    papers.attachFile(second.pageId, "paper_files", second.fileId, workspaceHistory);
    assert.equal(requests, 2);
    assert.equal(service.getItem(item.id).pdfStatus, "saved");
    const replacement = (await papers.resources(pageId)).files[0];
    assert.notEqual(replacement.id, downloadedFiles[0].id);
    assert.notEqual(replacement.id, originalFiles[0].id);
    assert.deepEqual(knowledge.get(pageId).attributes.paper_files, [replacement.id]);
});

test("feed settings, recycling and restoration maintain a single timer and enforce URL and body constraints", async t => {
    const ws = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "feed-page-")), { timeZone: () => "UTC", clock: () => clock.now, loadFeed: async request => ({ title: "", url: request.url, entries: [], etag: null, lastModified: null }) });
    t.after(() => session.close());
    const clock = { now: Date.UTC(2026, 10, 13) }, knowledge = knowledgeServices();
    const feed = feedServices();
    const id = await feed.saveSource({ name: "A", url: "https://example.org/feed" });
    const count = (): unknown => ws.database.prepare("SELECT count(*) FROM timers WHERE page_id=?").pluck().get(id);
    assert.equal(knowledge.header(id).kind, "feed");
    assert.deepEqual(knowledge.get(id).children, []);
    assert.equal(count(), 1);
    feed.setSourceStatus(id, "pause");
    assert.equal(count(), 0);
    const input = { id, name: "A", url: "https://example.org/feed" };
    await feed.saveSource({ ...input, mode: "resume" });
    assert.equal(count(), 1);
    for (const values of [{ feed_refresh: null }, { feed_status: "paused" }, { feed_url: "https://example.org/other" }])
        assert.throws(() => knowledge.commitEdit({ pageId: id, batch: 0, blocks: [], attributes: values }, pageHistory(id)), hasFailure("attribute-readonly"));
    await feed.saveSource({ ...input, autoRefresh: false });
    assert.equal(count(), 0);
    await feed.saveSource({ ...input, autoRefresh: true });
    assert.equal(count(), 1);
    const page = knowledge.get(id), child = { id: randomUUID(), type: "paragraph" as const, payload: payload("paragraph", "Forbidden"), children: [] };
    assert.throws(() => knowledge.commitEdit({ pageId: id, batch: 0, blocks: [child], pageChildren: [child.id] }, pageHistory(id)), hasFailure("page-body-forbidden"));
    assert.throws(() => knowledge.commitEdit({ pageId: id, batch: 0, blocks: [{ ...page.blocks[page.titleBlockId], children: [child.id] }] }, pageHistory(id)), hasFailure("page-body-forbidden"));
    assert.throws(() => knowledge.place({ position: { pageId: id, containerId: id, index: 0, blockId: page.titleBlockId }, action: "insert" }, pageHistory(id)), hasFailure("page-body-forbidden"));
    const preview = knowledge.trash([id], workspaceHistory);
    if (preview.status === "confirmation") knowledge.trash([id], workspaceHistory, preview.preview.token);
    assert.equal(feed.getState({}).sources.length, 0);
    const replacement = await feed.saveSource({ name: "B", url: "https://example.org/feed" });
    assert.notEqual(replacement, id);
    assert.throws(() => knowledge.restore([id], workspaceHistory), hasFailure("feed-duplicate"));
    assert.throws(() => knowledge.restoreRelated([id], workspaceHistory), hasFailure("feed-duplicate"));
    assert.equal(knowledge.get(id).attributes.deleted, true);
    const pending = knowledge.trash([replacement], workspaceHistory);
    assert.equal(pending.status, "confirmation");
    knowledge.trash([replacement], workspaceHistory, pending.preview.token);
    knowledge.restore([id], workspaceHistory);
    assert.equal(count(), 1);
    const title = knowledge.get(id).blocks[page.titleBlockId];
    knowledge.commitEdit({ pageId: id, batch: 0, blocks: [{ ...title, payload: payload("title", "B") }] }, pageHistory(id));
    assert.equal(feed.getState({}).sources[0].name, "B");
    assert.ok(knowledge.list({ keyword: "B", kind: "feed" }).items.some(page => page.id === id));
});

test("recycled feeds keep their deadline and refresh on restoration only when due", { timeout: 10000 }, async t => {
    let now = Date.UTC(2026, 10, 13), requests = 0;
    const restored = Promise.withResolvers<void>();
    createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "feed-restore-")), {
        clock: () => now,
        loadFeed: async request => {
            if (++requests === 2) restored.resolve();
            return { title: "", url: request.url, entries: [], etag: null, lastModified: null };
        }
    });
    t.after(() => session.close());
    const feed = feedServices(), knowledge = knowledgeServices();
    const id = await feed.saveSource({ name: "A", url: "https://example.org/feed", intervalMinutes: 60 });
    function trash(): void {
        const preview = knowledge.trash([id], workspaceHistory);
        assert.equal(preview.status, "confirmation");
        knowledge.trash([id], workspaceHistory, preview.preview.token);
    }
    const deadline = feed.getState({}).sources[0].nextRefresh;
    trash();
    now += 1800000;
    knowledge.restore([id], workspaceHistory);
    assert.equal(feed.getState({}).sources[0].nextRefresh, deadline);
    await feed.checkDue();
    assert.equal(requests, 1);
    trash();
    now += 2700000;
    await feed.checkDue();
    assert.equal(requests, 1);
    knowledge.restore([id], workspaceHistory);
    await restored.promise;
    assert.equal(requests, 2);
});

test("permanently deleting a source cascades its entries without deleting imported paper pages", async t => {
    const ws = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "feed-purge-")), { loadFeed: async request => ({ title: "", url: request.url, entries: [entry({ externalId: "A", title: "A" })], etag: null, lastModified: null }) });
    t.after(() => session.close());
    const knowledge = knowledgeServices(), papers = paperServices();
    const feed = feedServices();
    const source = await feed.saveSource({ name: "A", url: "https://example.org/feed" }), paper = feed.importItem(feed.getState({}).items[0].id);
    const removal = knowledge.trash([source], workspaceHistory);
    if (removal.status === "confirmation") knowledge.trash([source], workspaceHistory, removal.preview.token);
    const purge = purgeServices(), preview = purge.purge([source]);
    if (preview.status !== "confirmation") throw new Error("Expected confirmation");
    assert.equal(purge.purge([source], preview.token).status, "deleted");
    assert.equal(ws.database.prepare("SELECT count(*) FROM feed_items").pluck().get(), 0);
    assert.equal(knowledge.get(paper).kind, "paper");
    assert.equal(papers.state(paper), "saved");
    assert.deepEqual(ws.database.pragma("foreign_key_check"), []);
});

test("manual and scheduled refreshes in one session share an in-flight source request", async t => {
    const ws = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "feed-overlap-")), { loadFeed: request => (load)(request), clock: () => clock.now });
    t.after(() => session.close());
    const clock = { now: Date.UTC(2026, 10, 13) };
    let slow = false, calls = 0, release!: () => void;
    const load = async (request: { url: string }): Promise<FeedResult> => {
        calls++;
        if (slow) await new Promise<void>(resolve => release = resolve);
        return { title: "", url: request.url, entries: [], etag: null, lastModified: null };
    };
    const first = feedServices(), id = await first.saveSource({ name: "A", url: "https://example.org/feed" }), second = first;
    slow = true;
    clock.now += 3600000;
    const a = first.checkDue();
    await Promise.resolve();
    const b = second.refresh(id);
    assert.equal(calls, 2);
    release();
    await Promise.all([a, b]);
    assert.equal(calls, 2);
    assert.equal(second.getState({}).sources[0].refreshing, false);
    assert.equal(ws.database.prepare("SELECT due_at FROM timers WHERE page_id=?").pluck().get(id), Math.floor(clock.now / 1000) + 3600);
});

test("feed defaults apply to new sources only and disabling automatic PDFs preserves a manual download", async t => {
    const root = mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "feed-preferences-"));
    settings.initialize(root);
    t.after(() => {
        settings.initialize(root);
    });
    let requests = 0;
    openTest(t, {
        loadFeed: async ({ url }) => ({ title: "Feed", url, entries: [entry({ externalId: url, pdfURL: "https://example.org/test.pdf" })], etag: null, lastModified: null }),
        fetchAttachment: async () => {
            requests++;
            return new Response(Buffer.from(knownCoordinatePdf()));
        }
    });
    const service = feedServices(), papers = paperServices();
    const first = await service.saveSource({ name: "First", url: "https://example.org/first" });
    assert.ok(settings.update({ feed: { intervalMinutes: 180 }, papers: { downloadPDF: false } }).success);
    const second = await service.saveSource({ name: "Second", url: "https://example.org/second" });
    const { sources, items } = service.getState({});
    assert.equal(sources.find(item => item.id === first)?.intervalMinutes, 60);
    assert.equal(sources.find(item => item.id === second)?.intervalMinutes, 180);
    const item = items[0].id, result = feed.importItem(item);
    assert.equal(result.downloadPDF, false);
    assert.equal(requests, 0);
    assert.equal(service.getItem(item).pdfStatus, "idle");
    assert.equal(papers.pdfDownload(result.pageId)?.url, "https://example.org/test.pdf");
    const file = await service.fetchPDF(item);
    assert.ok(file);
    papers.attachFile(file.pageId, "paper_files", file.fileId, workspaceHistory);
    assert.equal(requests, 1);
    assert.equal(service.getItem(item).pdfStatus, "saved");
    assert.equal(papers.pdfDownload(result.pageId), null);
});

test("a slow PDF leaves other writes free and appends only after the page buffer is saved", async t => {
    const started = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
    const workspace = openTest(t, {
        loadFeed: async ({ url }) => ({ title: "Feed", url, entries: [entry({ externalId: "pdf", pdfURL: "https://example.org/article.pdf" })], etag: null, lastModified: null }),
        fetchAttachment: async () => {
            started.resolve();
            await resume.promise;
            return new Response(Buffer.from(knownCoordinatePdf()));
        }
    });
    const service = feedServices(), knowledge = knowledgeServices(), papers = paperServices(), history = historyServices();
    await service.saveSource({ name: "Source", url: "https://example.org/feed" });
    const itemId = service.getState({}).items[0].id;
    const { pageId, downloadPDF } = feed.importItem(itemId);
    assert.equal(downloadPDF, true);
    assert.equal(feed.importItem(itemId).downloadPDF, false);
    const notes = join(workspace.info.path, "notes.txt");
    writeFileSync(notes, "notes");
    const [original] = await papers.attachFiles([notes], pageId, "paper_files", pageHistory(pageId));
    const sending = Promise.withResolvers<void>(), applyRemoval = Promise.withResolvers<void>();
    const buffer = new PageWrites(pageId, async input => {
        sending.resolve();
        await applyRemoval.promise;
        assert.equal(knowledge.commitEdit(input, pageHistory(pageId)).status, "saved");
    });
    const ids = (): unknown => knowledge.get(pageId).attributes.paper_files;
    let requests = 0;
    const request = (): Promise<void> => downloadAttachment({ fetchPDF: id => {
        requests++;
        return feed.fetchPDF(id);
    } }, itemId, async (page, file) => {
        assert.deepEqual(ids(), []);
        papers.attachFile(page, "paper_files", file, workspaceHistory);
    }, action => trackWrite(buffer.flush().then(action)));
    const downloading = request();
    await started.promise;
    assert.deepEqual(pendingWrites(), []);
    const visits = createVisits(() => {}, problem => {
        throw problem;
    });
    const unregister = visits.register("paper", { changed: () => [], read: async () => {} });
    visits.focus("paper");
    assert.equal(await visits.settled("paper"), true);
    unregister();
    await trackWrite(Promise.resolve().then(() => service.setKeywords(["edited during download"])));
    buffer.stage({ blocks: [], attributes: { paper_files: [] } });
    assert.deepEqual(ids(), [original.id]);
    resume.resolve();
    await sending.promise;
    const fromAnotherView = request();
    assert.equal(requests, 1);
    applyRemoval.resolve();
    await Promise.all([downloading, fromAnotherView]);
    const files = (await papers.resources(pageId)).files;
    assert.deepEqual(files.map(file => file.originalName), ["article.pdf"]);
    for (const source of [pageHistory(pageId), workspaceHistory]) {
        assert.equal(history.apply(source, "undo").status, "saved");
        assert.deepEqual(ids(), []);
        assert.equal(history.apply(source, "redo").status, "saved");
        assert.deepEqual(ids(), [files[0].id]);
    }
});

test("saving a resolved source applies its interval after intervening page edits", async t => {
    const started = Promise.withResolvers<void>(), resume = Promise.withResolvers<void>();
    openTest(t, { loadFeed: async ({ url }) => {
        if (url.endsWith("/new")) {
            started.resolve();
            await resume.promise;
        }
        return { title: "", url, entries: [], etag: null, lastModified: null };
    } });
    const knowledge = knowledgeServices();
    const id = await feedServices().saveSource({ name: "Source", url: "https://example.org/old", intervalMinutes: 60 });
    const buffer = new PageWrites(id, async input => {
        assert.equal(knowledge.commitEdit(input, pageHistory(id)).status, "saved");
    });
    const interval = (every: number): { every: number; unit: "minute" } => ({ every, unit: "minute" });
    const saving = saveSubscription({
        resolveSource: feed.resolveSource, saveSource: async key => {
            assert.equal(knowledge.get(id).attributes.priority, "high");
            return feed.saveSource(key);
        }, discardSource: async key => feed.discardSource(key)
    }, { id, name: "Source", url: "https://example.org/new", intervalMinutes: 90 }, action => trackWrite(buffer.flush().then(action)));
    await started.promise;
    assert.deepEqual(pendingWrites(), []);
    buffer.stage({ blocks: [], attributes: { priority: "high" } });
    resume.resolve();
    assert.equal(await saving, id);
    assert.deepEqual(knowledge.get(id).attributes.feed_refresh, interval(90));
    assert.equal(knowledge.get(id).attributes.feed_url, "https://example.org/new");
});

test("the complete feed index supports viewport reads, stable ordering and the open item", t => {
    const { database } = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "feed-index-")));
    t.after(() => session.close());
    const knowledge = knowledgeServices();
    const active = knowledge.create("feed", "A", { feed_url: "https://example.org/a" });
    const cancelled = knowledge.create("feed", "B", { feed_url: "https://example.org/b", feed_status: "cancelled" });
    const insert = database.prepare("INSERT INTO feed_items(id,source_id,title,authors,summary,published_at,is_read) VALUES(?,?,?,'','Summary',?,?)");
    for (let i = 0; i < 130; i++) insert.run(String(i), active.id, "Observation " + i, i === 129 ? null : i * 1000, i % 2);
    insert.run("cancelled", cancelled.id, "Observation", 200000, 0);
    const state = feed.getState({ read: "unread" });
    assert.equal(state.ids.length, 65);
    assert.equal(state.unreadCount, 65);
    assert.equal(state.sources.find(source => source.id === cancelled.id)?.unreadCount, 1);
    const complete = feed.getState({ order: "oldest" }, "105");
    assert.equal(complete.ids.length, 130);
    assert.equal(complete.ids.at(-1), "129");
    assert.ok(complete.items.some(row => row.id === "105"));
    assert.deepEqual(feed.getRows(["129", "1", "absent"]).map(item => item.id), ["129", "1"]);
    feed.setRead("128", true);
    assert.deepEqual(feed.getState({ read: "unread", keep: "128" }).ids, state.ids);
    assert.deepEqual(feed.getState({ keyword: "missing", keep: "128" }).ids, ["128"]);
    assert.deepEqual(feed.getState({ sourceId: cancelled.id, keep: "128" }).ids, ["cancelled"]);
});

test("refresh settings persist independently of status and re-enabling schedules from the save time", async t => {
    let calls = 0, now = Date.UTC(2026, 10, 15, 14);
    const options = {
        clock: () => now, loadFeed: async ({ url }: { url: string }) => {
            calls++;
            return { title: "Demo", url, entries: [entry({ title: "Original" })], etag: null, lastModified: null };
        }
    };
    const { info } = openTest(t, options);
    const service = feedServices(), input = { name: "Demo", url: "https://example.org/test" };
    const id = await service.saveSource(input);
    const current = (): FeedSource => service.getState({}).sources.find(row => row.id === id)!;
    const configure = (intervalMinutes: number, autoRefresh = true): Promise<string> =>
        service.saveSource({ ...input, id, mode: "schedule", autoRefresh, intervalMinutes });
    now += 50 * 60000;
    await configure(30);
    assert.equal(current().nextRefresh, now + 30 * 60000);
    for (const bad of [14, 1441, 30.2]) await assert.rejects(configure(bad), hasFailure("feed-invalid-interval"));
    assert.equal(current().intervalMinutes, 30);
    await configure(90, false);
    session.close();
    session.open(info.path, "open", options);
    assert.deepEqual([current().intervalMinutes, current().autoRefresh, current().nextRefresh], [90, false, null]);
    now += 3 * 3600000;
    await service.checkDue();
    assert.equal(calls, 1);
    await service.refresh(id);
    assert.equal(calls, 2);
    now += 100000;
    await configure(90);
    assert.equal(current().nextRefresh, now + 90 * 60000);
    service.setSourceStatus(id, "pause");
    await configure(1440);
    assert.deepEqual([current().status, current().intervalMinutes, current().nextRefresh], ["paused", 1440, null]);
    service.setSourceStatus(id, "cancel");
    await configure(15);
    now += 2 * 86400000;
    await service.checkDue();
    assert.deepEqual([current().status, current().intervalMinutes, current().nextRefresh, calls], ["cancelled", 15, null, 2]);
    assert.throws(() => service.setSourceStatus(id, "resume"), hasFailure("feed-invalid-action"));
    await assert.rejects(service.saveSource({ ...input, id, mode: "resume" }), hasFailure("feed-invalid-action"));
    const different = await service.saveSource({ ...input, url: input.url + "/other" });
    assert.notEqual(different, id);
    assert.equal(current().status, "cancelled");
    assert.equal(await service.saveSource(input), id);
    assert.equal(current().nextRefresh, now + 15 * 60000);
});

test("resume validates once, commits only on confirmation and rejects stale successes and failures", async t => {
    let serial = 0, unavailable = false;
    let pending: ReturnType<typeof Promise.withResolvers<FeedResult>> | undefined;
    const url = "https://example.org/test", name = "Demo";
    const response = (value: string): FeedResult => ({
        title: name, url, entries: [entry({ externalId: value, title: value })], etag: null, lastModified: null
    });
    openTest(t, { loadFeed: async () => {
        serial++;
        if (unavailable) throw new Error("Offline");
        return pending?.promise ?? response("Validated " + serial);
    } });
    const service = feedServices();
    const id = await service.saveSource({ name, url });
    const current = (): FeedState => service.getState({ sourceId: id });
    const resume = { mode: "resume" as const, name, url, id };
    for (const failed of [false, true]) {
        const deferred = pending = Promise.withResolvers<FeedResult>();
        const old = service.refresh(id);
        pending = undefined;
        service.setSourceStatus(id, "pause");
        unavailable = true;
        await assert.rejects(service.resolveSource(resume), /Offline/);
        unavailable = false;
        const cancelled = await service.resolveSource(resume);
        service.discardSource(cancelled!);
        assert.equal(feed.saveSource(cancelled!), "");
        assert.equal(current().sources[0].status, "paused");
        const count = current().total, before = serial;
        const key = await service.resolveSource(resume);
        assert.equal(current().total, count);
        assert.equal(feed.saveSource(key!), id);
        assert.equal(current().total, count + 1);
        assert.equal(serial, before + 1);
        if (failed) deferred.reject(new Error("Superseded failure"));
        else deferred.resolve(response("Obsolete"));
        await old;
        assert.equal(current().total, count + 1);
        assert.equal(current().sources[0].error, null);
        assert.equal(current().sources[0].status, "enabled");
    }
    service.setSourceStatus(id, "pause");
    const stale = await service.resolveSource(resume);
    service.setSourceStatus(id, "cancel");
    assert.throws(() => feed.saveSource(stale!), hasFailure("feed-invalid-action"));
    assert.equal(current().sources[0].status, "cancelled");
});

test("failed status commit keeps the original timer and the in-flight request valid", async t => {
    const waiting = Promise.withResolvers<FeedResult>();
    const url = "https://example.org/rollback", name = "Rollback";
    let count = 0;
    const { database } = openTest(t, { loadFeed: async () => count++
        ? waiting.promise : { title: name, url, entries: [], etag: null, lastModified: null } });
    const service = feedServices(), id = await service.saveSource({ name, url });
    const before = service.getState({}).sources[0], refreshing = service.refresh(id);
    database.exec(`CREATE TEMP TRIGGER reject_status BEFORE UPDATE ON feed_schedule
        BEGIN SELECT RAISE(ABORT, 'status rejected'); END;`);
    assert.throws(() => service.setSourceStatus(id, "pause"), /status rejected/);
    database.exec("DROP TRIGGER reject_status");
    const saved = service.getState({}).sources[0];
    assert.deepEqual([saved.status, saved.revision, saved.nextRefresh], ["enabled", before.revision, before.nextRefresh]);
    waiting.resolve({ title: name, url, entries: [entry({ externalId: "new" })], etag: null, lastModified: null });
    await refreshing;
    assert.equal(service.getState({}).total, 1);
});

test("cancel and resubscribe or changing the URL back invalidates both kinds of late refresh result", async t => {
    const name = "Demo", url = "https://example.org/demo";
    let delayed: ReturnType<typeof Promise.withResolvers<FeedResult>> | undefined;
    const result = (address: string, value: string): FeedResult => ({
        title: name, url: address, entries: [entry({ externalId: value, title: value })], etag: null, lastModified: null
    });
    openTest(t, { loadFeed: async request => delayed?.promise ?? result(request.url, "Current") });
    const service = feedServices(), id = await service.saveSource({ name, url });
    for (const cancel of [false, true]) {
        for (const fail of [false, true]) {
            const pending = delayed = Promise.withResolvers<FeedResult>();
            const old = service.refresh(id);
            delayed = undefined;
            if (cancel) {
                service.setSourceStatus(id, "cancel");
                assert.equal(await service.saveSource({ name, url }), id);
            }
            else {
                await service.saveSource({ name, url: url + "/changed", id });
                await service.saveSource({ name, url, id });
            }
            const before = service.getState({ sourceId: id });
            if (fail) pending.reject(new Error("Late failure"));
            else pending.resolve(result(url, "Stale"));
            await old;
            assert.deepEqual(service.getState({ sourceId: id }), before);
        }
    }
});

test("queued refresh obeys a changed schedule and changing settings cannot bypass retry-after", async t => {
    let now = Date.UTC(2026, 10, 15, 14), unavailable = false, waiting = false;
    const gate = Promise.withResolvers<void>(), requests: string[] = [];
    openTest(t, { clock: () => now, loadFeed: async ({ url }) => {
        if (unavailable) throw new FeedError({ kind: "feed-rate-limited" }, true, 3600000);
        if (waiting) {
            requests.push(url);
            await gate.promise;
        }
        return { title: url, url, entries: [], etag: null, lastModified: null };
    } });
    const service = feedServices();
    for (let i = 0; i < 5; i++) {
        const url = "https://example.org/" + i;
        await service.saveSource({ url, name: url });
    }
    now += 3600000;
    waiting = true;
    const queued = service.refresh();
    assert.equal(requests.length, 4);
    const { id, name, url } = service.getState({}).sources.find(row => !requests.includes(row.url))!;
    const schedule = { id, name, url, mode: "schedule" as const };
    await service.saveSource({ ...schedule, intervalMinutes: 90 });
    gate.resolve();
    await queued;
    assert.equal(requests.length, 4);
    waiting = false;
    unavailable = true;
    await service.refresh(id);
    unavailable = false;
    await service.saveSource({ ...schedule, autoRefresh: false });
    await service.saveSource({ ...schedule, autoRefresh: true, intervalMinutes: 15 });
    const current = (): FeedSource => service.getState({}).sources.find(row => row.id === id)!;
    assert.equal(current().nextRefresh, now + 3600000);
    await assert.rejects(service.refresh(id), hasFailure("feed-rate-limited"));
    now += 3600000;
    await service.checkDue();
    assert.equal(current().nextRefresh, now + 900000);
    assert.equal(current().error, null);
});

test("cancelling a refresh leaves feed failures, next refresh and imported items unchanged", async t => {
    let begin!: () => void, respond!: () => void;
    const started = new Promise<void>(resolve => begin = resolve);
    const wait = new Promise<void>(resolve => respond = resolve);
    const ws = openTest(t, {
        clock: () => 1800000000000,
        loadFeed: async request => {
            begin();
            await wait;
            return { entries: [entry({ title: "Late item" })], title: "", url: request.url, etag: null, lastModified: null };
        }
    });
    const knowledge = knowledgeServices();
    const source = knowledge.create("feed", "Cancelable", { feed_url: "https://example.org/feed" });
    const due = (): unknown => ws.database.prepare("SELECT due_at FROM timers WHERE page_id=? AND attr_id='feed_refresh'").pluck().get(source.id);
    const before = [knowledge.get(source.id).attributes.feed_failures, due()];
    const refreshing = feed.refresh(source.id);
    await started;
    const row = operationRows().find(candidate => candidate.pageId === source.id)!;
    assert.equal(row.status, "running");
    cancelOperation(row.id);
    respond();
    await refreshing;
    assert.deepEqual([knowledge.get(source.id).attributes.feed_failures, due()], before);
    assert.equal(feed.getState({}).total, 0);
    assert.equal(operationRows().find(candidate => candidate.id === row.id)?.status, "cancelled");
});

test("cancelling an automatic refresh skips one cycle for both abort errors and late results", async t => {
    let now = 1800000000000, requests = 0;
    openTest(t, {
        clock: () => now,
        loadFeed: async request => {
            requests++;
            if (requests <= 2) {
                const row = operationRows().find(candidate => candidate.kind === "feed" && candidate.status === "running")!;
                cancelOperation(row.id);
                if (requests === 1) throw new Error("Aborted");
            }
            return { entries: [entry({ title: "New" })], title: "", url: request.url, etag: null, lastModified: null };
        }
    });
    const service = feedServices();
    const source = service.knowledge.create("feed", "Automatic", {
        feed_url: "https://example.org/feed", feed_refresh: { every: 15, unit: "minute" }, feed_failures: 2
    });
    const original = service.knowledge.get(source.id).attributes;
    for (let cycle = 1; cycle <= 2; cycle++) {
        await service.checkDue("background");
        assert.equal(requests, cycle);
        const due = now + 900000;
        assert.equal(service.getState({}).sources[0].nextRefresh, due);
        assert.deepEqual(service.knowledge.get(source.id).attributes, original);
        assert.equal(service.getState({}).total, 0);
        assert.equal(operationRows().some(row => row.pageId === source.id), false);
        for (const time of [now + 15000, due - 1000]) {
            now = time;
            await service.checkDue("background");
            assert.equal(requests, cycle);
        }
        now = due;
    }
    await service.checkDue("background");
    assert.equal(requests, 3);
    assert.equal(service.getState({}).total, 1);
});

test("a paused subscription cannot be rescheduled by a cancelled automatic request", async t => {
    let respond!: () => void, started!: () => void;
    const ready = new Promise<void>(resolve => started = resolve);
    const wait = new Promise<void>(resolve => respond = resolve);
    openTest(t, {
        clock: () => 1800000000000,
        loadFeed: async request => {
            started();
            await wait;
            return { entries: [], title: "", url: request.url, etag: null, lastModified: null };
        }
    });
    const service = feedServices();
    const { id } = service.knowledge.create("feed", "Automatic", { feed_url: "https://example.org/feed" });
    const pending = service.checkDue("background");
    await ready;
    cancelOperation(operationRows().find(row => row.pageId === id)!.id);
    service.setSourceStatus(id, "pause");
    respond();
    await pending;
    assert.equal(service.getState({}).sources[0].nextRefresh, null);
});

test("cancelling a subscription PDF download removes staged bytes and keeps the item retryable", async t => {
    let advance!: () => void;
    const partial = new Promise<void>(resolve => advance = resolve);
    let pulled = false;
    const ws = openTest(t, { fetchAttachment: async () => new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
            if (!pulled) {
                pulled = true;
                controller.enqueue(new TextEncoder().encode("%PDF-partial"));
                return;
            }
            advance();
            return new Promise<void>(() => {});
        }
    }, { highWaterMark: 0 })) });
    const knowledge = knowledgeServices(), paper = knowledge.create("paper", "Paper");
    const source = knowledge.create("feed", "Source", { feed_url: "https://example.org/feed" });
    ws.database.prepare("INSERT INTO feed_items(id,source_id,title,pdf_url,paper_id,authors,summary) VALUES (?,?,?,?,?,'','')")
        .run("item", source.id, "Pending PDF", "https://example.org/file.pdf", paper.id);
    const pending = feed.fetchPDF("item");
    await partial;
    const row = operationRows().find(candidate => candidate.kind === "fullText" && candidate.pageId === paper.id)!;
    cancelOperation(row.id);
    assert.equal(await pending, null);
    assert.equal(feed.getItem("item").pdfStatus, "idle");
    assert.equal(ws.database.prepare("SELECT count(*) FROM attachments").pluck().get(), 0);
    assert.deepEqual(readdirSync(join(ws.info.path, "attachments")), []);
});