import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { queueOperation } from "../../main/operations";
import { writeArchive } from "../../main/pagePackage/archive";
import { confirm, open } from "../../main/pagePackage/service";
import { planImport, writeImport } from "../../main/pagePackage/import";
import { definition, definitions, persistDefinition } from "../../main/knowledge/attributes";
import { apply } from "../../main/knowledge/history";
import { createPage } from "../../main/knowledge/edits";
import { get } from "../../main/knowledge/records";
import { settings } from "../../main/knowledge/timerState";
import { setLocale } from "../../main/ui/i18n";
import { builtinAttrs } from "../../shared/attrs/builtins";
import { payload } from "../../shared/content/blocks";
import { dayToSeconds } from "../../shared/content/time";
import { workspaceHistory } from "../../shared/history/ipc";
import { type PackageFile } from "../../shared/pagePackage/types";
import { type AttributeDefinition, type AttributeValue } from "../../shared/types/attributes";
import { type ContentBlock } from "../../shared/types/content";
import { createWorkspace, session } from "./session";

const customId = (): string => "custom:" + randomUUID();
function fixture(t: TestContext): ReturnType<typeof createWorkspace> {
    const opened = createWorkspace(mkdtempSync(join(process.env.LABLOOM_TEST_ROOT!, "package-import-")));
    t.after(() => session.close());
    return opened;
}
function example(attributes: Record<string, AttributeValue>, definitions: AttributeDefinition[] = [], body?: ContentBlock): PackageFile {
    const pageId = randomUUID(), titleId = randomUUID();
    return {
        manifest: { type: "labloom-page-package", version: 1, appVersion: "test", exportedAt: 0, restorable: true,
            roots: [pageId], external: [], files: [] },
        data: {
            pages: [{ id: pageId, title: "Imported", kind: "editable", titleBlockId: titleId, children: body ? [body.id] : [],
                attributes: { independent: true, ...attributes } }],
            blocks: [{ id: titleId, type: "title", children: [], payload: payload("title", "Imported") }, ...(body ? [body] : [])],
            definitions, attachments: [], reminders: []
        }
    };
}

test("page package reuses attributes by id and type, maps options by id before name, and deduplicates values and conditions", t => {
    fixture(t);
    const attrId = customId(), existing: AttributeDefinition = {
        id: attrId, type: "multiselect", name: "Renamed", metadata: { options: [{ id: "retained", name: "Current" }] }
    };
    assert.equal(persistDefinition(attrId, existing), null);
    const tags = { id: "tags", ...builtinAttrs.tags, metadata: { options: [{ id: "local", name: "Paper" }] } };
    assert.equal(persistDefinition("tags", tags), null);
    const viewId = randomUUID();
    const input = example({ [attrId]: ["retained", "foreign", "added"], tags: ["importedTag"] }, [
        { ...existing, name: "Original", metadata: { options: [{ id: "retained", name: "Old" }, { id: "foreign", name: "Current" }, { id: "added", name: "Added" }] } },
        { ...tags, metadata: { options: [{ id: "importedTag", name: "Paper" }] } }
    ], {
        id: viewId, type: "view", children: [], payload: { ...payload("view"), view: { type: "table", columns: [{ id: "title" }, { id: attrId }],
            query: { sort: [], conditions: [
                { field: { kind: "attribute", id: attrId }, operator: "any", values: ["retained", "foreign", "added"] },
                { field: { kind: "attribute", id: "tags" }, operator: "any", values: ["importedTag"] }
            ] } } }
    });
    assert.deepEqual(planImport(input).added, []);
    const { roots: [id] } = writeImport(input, new Map(), workspaceHistory);
    const page = get(id), options = definition(attrId).metadata.options;
    assert.equal(definition(attrId).name, "Renamed");
    assert.deepEqual(options, [{ id: "retained", name: "Current" }, { id: "added", name: "Added" }]);
    assert.deepEqual(page.attributes[attrId], ["retained", "added"]);
    assert.deepEqual(page.attributes.tags, ["local"]);
    const conditions = page.blocks[page.children[0]].payload.view?.query.conditions;
    assert.deepEqual(conditions?.map(item => item.values), [["retained", "added"], ["local"]]);
    assert.deepEqual(definition("tags").metadata.options, tags.metadata.options);
});

test("page package keeps inverse-order names and unaffected local definitions when importing a same-id different-type attribute", t => {
    fixture(t);
    setLocale("en");
    t.after(() => setLocale("zh-CN"));
    const occupied = customId(), preserved = customId(), another = customId(), coincidental = customId();
    const dates = dayToSeconds("2026-12-01");
    assert.equal(persistDefinition(occupied, { id: occupied, type: "string", name: "State", metadata: {} }), null);
    assert.equal(persistDefinition(coincidental, { id: coincidental, type: "string", name: "State (3)", metadata: {} }), null);
    const existingPage = createPage("editable", "Original", { [occupied]: "Local value" });
    const body: ContentBlock = { id: randomUUID(), type: "view", children: [], payload: { ...payload("view"),
        view: { type: "calendar", columns: [{ id: occupied }], calendar: { date: { kind: "attribute", id: occupied, type: "day" }, layout: "month" },
            query: { conditions: [{ field: { kind: "attribute", id: occupied }, operator: "equals", values: [{ kind: "absolute", precision: "day", seconds: dates }] }],
                sort: [{ field: { kind: "attribute", id: occupied }, direction: "asc" }],
                group: { field: { kind: "attribute", id: occupied }, granularity: "day", collapsed: [] } } }
    } };
    const input = example({ [occupied]: dates, [preserved]: "Preserved", [another]: "Another", independent: false },
        [{ id: occupied, name: "State", type: "day", metadata: {} },
            { id: preserved, name: "State (2)", type: "string", metadata: {} },
            { id: another, name: "State", type: "string", metadata: {} }], body);
    input.data.reminders.push({ pageId: input.manifest.roots[0], attrId: occupied, timing: { kind: "relative", leadSeconds: 900 }, enabled: true });
    const preview = planImport(input);
    assert.deepEqual(preview.added.map(row => row.name), ["State (4)", "State (2)", "State (5)"]);
    assert.equal(planImport(input).token, preview.token);
    const extra = customId();
    assert.equal(persistDefinition(extra, { id: extra, type: "string", name: "State (4)", metadata: {} }), null);
    assert.notEqual(planImport(input).token, preview.token);
    const next = planImport(input);
    const { roots: [id] } = writeImport(input, new Map(), workspaceHistory);
    const page = get(id), view = page.blocks[page.children[0]].payload.view!;
    const assigned = view.calendar!.date.id;
    assert.notEqual(assigned, occupied);
    assert.deepEqual(next.added.map(row => row.name), [definition(assigned).name, definition(preserved).name, definition(another).name]);
    assert.equal(page.attributes[assigned], dates);
    assert.equal(page.attributes.independent, true);
    assert.equal(page.attributes[preserved], "Preserved");
    assert.equal(page.attributes[another], "Another");
    assert.equal(view.columns[0].id, assigned);
    assert.deepEqual(view.query.conditions[0].field, { kind: "attribute", id: assigned });
    assert.deepEqual(view.query.sort[0].field, { kind: "attribute", id: assigned });
    assert.deepEqual(view.query.group?.field, { kind: "attribute", id: assigned });
    assert.equal(settings(id)[assigned][0].enabled, false);
    assert.deepEqual(settings(id)[assigned][0].timing, { kind: "relative", leadSeconds: 900 });
    assert.equal(definition(occupied).type, "string");
    assert.equal(get(existingPage.id).attributes[occupied], "Local value");
    apply(workspaceHistory, "undo");
    assert.equal(get(id).attributes.deleted, true);
    assert.equal(definition(assigned).type, "day");
    apply(workspaceHistory, "redo");
    assert.equal(get(id).attributes.deleted, false);
    assert.equal(settings(id)[assigned][0].enabled, false);
    const count = definitions().length;
    const { roots: [second] } = writeImport(input, new Map(), workspaceHistory);
    assert.notEqual(get(second).blocks[get(second).children[0]].payload.view?.calendar?.date.id, assigned);
    assert.equal(definitions().length, count + 1);
    assert.equal(get(second).attributes[preserved], "Preserved");
});

test("a failed page package write rolls back new definitions, rows and renamed attachment bytes", t => {
    const { info, database } = fixture(t);
    const id = randomUUID(), attrId = customId(), paths = new Map<string, string>();
    const input = example({ [attrId]: "invalid" }, [{ id: attrId, name: "Count", type: "number", metadata: {} }]);
    input.data.attachments.push({ id, originalName: "sample.txt", mediaType: "text/plain", path: "attachments/" + id + ".txt", size: 4 });
    const folder = join(info.path, "attachments"), temporary = join(folder, ".download-" + id + ".part");
    writeFileSync(temporary, "data");
    paths.set(id, temporary);
    assert.throws(() => writeImport(input, paths, workspaceHistory), /attribute-invalid-value/);
    assert.deepEqual(readdirSync(folder), []);
    for (const table of ["attachments", "pages", "blocks"]) assert.equal(database.prepare("SELECT count(*) FROM " + table).pluck().get(), 0);
    assert.ok(!definitions().some(item => item.id === attrId));
});

test("page package keeps external block labels, removes missing page values and remaps internal query targets", t => {
    fixture(t);
    const external = createPage("editable", "Local").id, missing = randomUUID(), missingBlock = randomUUID(), linkId = customId();
    const input = example({ links: [external, missing], independent: true, created_at: 1893456000 }, [
        { id: linkId, name: "Target", type: "page-link", metadata: {} }
    ]);
    const original = input.data.pages[0], second = randomUUID(), secondTitle = randomUUID();
    input.data.pages.push({ id: second, title: "Second", kind: "editable", titleBlockId: secondTitle, children: [], attributes: { independent: false } });
    input.data.blocks.push({ id: secondTitle, type: "title", children: [], payload: payload("title", "Second") });
    original.attributes[linkId] = second;
    const card = randomUUID(), view = randomUUID();
    original.children = [card, view];
    input.data.blocks.push(
        { id: card, type: "blocked_reference", children: [], payload: { ...payload("blocked_reference"), target: { kind: "block", id: missingBlock } } },
        { id: view, type: "view", children: [], payload: { ...payload("view"),
            view: { type: "table", columns: [{ id: "title" }], query: { sort: [],
                conditions: [{ field: { kind: "attribute", id: linkId }, operator: "in", values: [second] }] } }
        } }
    );
    input.manifest.external.push({ id: external, kind: "page", name: "Local" }, { id: missing, kind: "page", name: "Missing" },
        { id: missingBlock, kind: "block", name: "Unavailable source block" });
    const { roots: [id], removed } = writeImport(input, new Map(), workspaceHistory);
    const page = get(id);
    assert.deepEqual(page.attributes.links, [external]);
    assert.deepEqual(removed, [{ page: "Imported", attribute: "关联页面", target: "Missing" }]);
    const secondId = page.attributes[linkId] as string;
    assert.notEqual(secondId, second);
    assert.equal(get(secondId).attributes.independent, false);
    assert.equal(get(secondId).attributes.deleted, false);
    assert.equal(page.attributes.created_at, original.attributes.created_at);
    assert.deepEqual(page.blocks[page.children[1]].payload.view?.query.conditions[0].values, [secondId]);
    assert.equal(page.blocks[page.children[0]].payload.referenceLabel, "Unavailable source block");
    assert.deepEqual(page.blocks[page.children[0]].payload.target, { kind: "block", id: missingBlock });
    apply(workspaceHistory, "undo");
    assert.equal(get(secondId).attributes.deleted, true);
    assert.equal(get(external).attributes.deleted, false);
});

test("page package confirms a refreshed preview when a name becomes occupied after opening the ZIP", async t => {
    const { info } = fixture(t);
    setLocale("en");
    t.after(() => setLocale("zh-CN"));
    const imported = customId(), collision = customId();
    const file = example({ [imported]: "Imported value" }, [{ id: imported, type: "string", name: "Priority", metadata: {} }]);
    const archive = join(info.path, "package.zip");
    const operation = queueOperation("packageExport", "package.zip");
    operation.start();
    await writeArchive(archive, file, new Map([["reading/Imported.md", "# Imported"]]), new Map(), operation);
    operation.complete();
    const initial = await open(archive);
    assert.equal(initial.status, "preview", JSON.stringify(initial));
    assert.deepEqual(initial.added, [{ original: "Priority", name: "Priority" }]);
    assert.equal(persistDefinition(collision, { id: collision, name: "Priority", type: "string", metadata: {} }), null);
    const refreshed = confirm(initial.token);
    assert.equal(refreshed.status, "preview", JSON.stringify(refreshed));
    assert.notEqual(refreshed.token, initial.token);
    assert.deepEqual(refreshed.added, [{ original: "Priority", name: "Priority (2)" }]);
    assert.ok(!definitions().some(item => item.id === imported));
    assert.deepEqual(confirm(initial.token), { status: "cancelled" });
    const result = confirm(refreshed.token);
    assert.equal(result.status, "imported", JSON.stringify(result));
    assert.equal(definition(imported).name, refreshed.added[0].name);
    assert.equal(definition(collision).name, "Priority");
    assert.equal(get(result.roots[0]).attributes[imported], "Imported value");
});

test("same-name same-type package attributes preserve both identities across repeated import", t => {
    fixture(t);
    setLocale("en");
    t.after(() => setLocale("zh-CN"));
    const local = customId(), first = customId(), second = customId();
    assert.equal(persistDefinition(local, { id: local, type: "select", name: "State (2)", metadata: { options: [] } }), null);
    const input = example({ [first]: "open", [second]: "done" }, [
        { id: first, type: "select", name: "State", metadata: { options: [{ id: "open", name: "Open" }] } },
        { id: second, type: "select", name: "State", metadata: { options: [{ id: "done", name: "Done" }] } }
    ]);
    const preview = planImport(input);
    assert.deepEqual(preview.added.map(item => item.name), ["State", "State (3)"]);
    const { roots: [one] } = writeImport(input, new Map(), workspaceHistory);
    const count = definitions().length;
    const { roots: [two] } = writeImport(input, new Map(), workspaceHistory);
    assert.notEqual(one, two);
    assert.equal(definitions().length, count);
    for (const id of [one, two]) {
        assert.equal(get(id).attributes[first], "open");
        assert.equal(get(id).attributes[second], "done");
    }
    assert.deepEqual(definition(first).metadata.options, [{ id: "open", name: "Open" }]);
    assert.deepEqual(definition(second).metadata.options, [{ id: "done", name: "Done" }]);
});