import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { test } from "node:test";
import { openPromise } from "yauzl";
import { ZipFile } from "yazl";
import { readArchive, writeArchive } from "../../main/pagePackage/archive";
import { payload } from "../../shared/content/blocks";
import { createOperations, type OperationHandle } from "../../shared/operations";
import { type PackageFile, type PackageManifest } from "../../shared/pagePackage/types";

function task(): OperationHandle {
    const operation = createOperations(() => {}).queueOperation("packageImport", "Archive fixture");
    operation.start();
    return operation;
}

function archiveFile(): PackageFile {
    const id = randomUUID(), titleBlockId = randomUUID();
    return {
        manifest: { type: "labloom-page-package", version: 1, appVersion: "1.0.0", exportedAt: 1800000000,
            restorable: true, roots: [id], external: [], files: [] },
        data: {
            pages: [{ id, title: "Page", kind: "editable", titleBlockId, children: [], attributes: { independent: true } }],
            blocks: [{ id: titleBlockId, type: "title", payload: payload("title", "Page"), children: [] }],
            definitions: [], attachments: [], reminders: []
        }
    };
}

async function folder(): Promise<{ path: string; attachments: string; target: string }> {
    const path = await mkdtemp(join(process.env.LABLOOM_TEST_ROOT!, "package-archive-")), attachments = join(path, "attachments");
    await mkdir(attachments);
    return { path, attachments, target: join(path, "package.zip") };
}

function declaration(path: string, content: Buffer): PackageManifest["files"][number] {
    return { path, size: content.length, sha256: createHash("sha256").update(content).digest("hex") };
}

async function zip(path: string, manifest: object | null, entries: { name: string; bytes: Buffer; mode?: number }[]): Promise<void> {
    const writer = new ZipFile();
    if (manifest) writer.addBuffer(Buffer.from(JSON.stringify(manifest)), "manifest.json");
    for (const entry of entries) writer.addBuffer(entry.bytes, entry.name, { mode: entry.mode });
    writer.end();
    await pipeline(writer.outputStream, createWriteStream(path));
}

function errors(result: Awaited<ReturnType<typeof readArchive>>): string[] {
    assert.ok("errors" in result);
    return result.errors.map(error => error.kind);
}

test("page archives write, verify and stage attachments using managed temporary files", async () => {
    const { path, attachments, target } = await folder(), file = archiveFile();
    const id = randomUUID(), attrId = "custom:" + randomUUID(), bytes = Buffer.from("file bytes");
    const source = join(path, "source.txt");
    await writeFile(source, bytes);
    file.data.attachments.push({ id, size: bytes.length, originalName: "source.txt", mediaType: "text/plain", path: "attachments/" + id + ".txt" });
    file.data.pages[0].attributes[attrId] = id;
    file.data.definitions.push({ id: attrId, name: "File", type: "file", metadata: {} });
    await writeArchive(target, file, new Map([["reading/Page.md", "# Page"]]), new Map([[id, source]]), task());
    const opened = await readArchive(target, attachments, task());
    assert.ok("file" in opened);
    assert.deepEqual(opened.file.data, file.data);
    assert.deepEqual(await readFile(opened.paths.get(id)!), bytes);
    assert.match(opened.paths.get(id)!, /[\\/]\.download-[\da-f-]+\.part$/u);
    await opened.discard();
    assert.deepEqual(await readdir(attachments), []);
});

test("page archives report all inventory and structural errors together", async () => {
    const { attachments, target } = await folder(), file = archiveFile();
    const { data, manifest } = file, page = data.pages[0], missing = randomUUID();
    data.pages.push({ ...page });
    page.children = [missing];
    const cycle = randomUUID();
    data.blocks.push({ id: cycle, type: "paragraph", payload: payload("paragraph", "Cycle"), children: [cycle] });
    const graph = Buffer.from(JSON.stringify(data)), reading = Buffer.from("reading");
    manifest.files = [declaration("data.json", graph), declaration("reading/Missing.md", reading),
        { ...declaration("reading/Wrong.md", reading), size: reading.length + 1 }, declaration("reading/Hash.md", reading)];
    await zip(target, manifest, [
        { name: "data.json", bytes: graph },
        { name: "reading/Wrong.md", bytes: reading },
        { name: "reading/Hash.md", bytes: Buffer.from("changed") },
        { name: "reading/Extra.md", bytes: reading }
    ]);
    const result = errors(await readArchive(target, attachments, task()));
    for (const kind of ["page-package-file-missing", "page-package-file-extra", "page-package-file-size",
        "page-package-file-hash", "page-package-duplicate", "page-package-reference-missing", "page-package-containment-cycle"])
        assert.ok(result.includes(kind), `${kind}: ${result.join(", ")}`);
    assert.deepEqual(await readdir(attachments), []);
});

test("page archives reject traversal, case-folded duplicates and symbolic links before extraction", async () => {
    const { attachments, target } = await folder(), file = archiveFile();
    const graph = Buffer.from(JSON.stringify(file.data)), bytes = Buffer.from("target");
    file.manifest.files = [declaration("data.json", graph)];
    await zip(target, file.manifest, [
        { name: "data.json", bytes: graph },
        { name: "xx/escape.md", bytes },
        { name: "reading/A.md", bytes },
        { name: "reading/a.md", bytes },
        { name: "reading/link.md", bytes, mode: 0o120777 }
    ]);
    const input = await readFile(target), safe = Buffer.from("xx/escape.md"), unsafe = Buffer.from("../escape.md");
    for (let offset = input.indexOf(safe); offset >= 0; offset = input.indexOf(safe, offset + safe.length)) unsafe.copy(input, offset);
    await writeFile(target, input);
    const result = errors(await readArchive(target, attachments, task()));
    assert.equal(result.filter(kind => kind === "page-package-invalid-path").length, 2);
    assert.ok(result.includes("page-package-duplicate"));
    assert.deepEqual(await readdir(attachments), []);
});

test("page archive reports unsupported version, reading-only package and unrelated ZIP separately", async () => {
    const { path, attachments, target } = await folder(), file = archiveFile();
    const kept = randomUUID(), missing = randomUUID(), source = join(path, "kept.txt");
    await writeFile(source, "kept");
    for (const id of [kept, missing]) file.data.attachments.push({
        id, size: 4, originalName: "source.txt", mediaType: "text/plain", path: "attachments/" + id + ".txt"
    });
    await zip(target, { ...file.manifest, version: 2 }, []);
    assert.deepEqual(errors(await readArchive(target, attachments, task())), ["page-package-version"]);
    await writeArchive(target, { ...file, manifest: { ...file.manifest, restorable: false } },
        new Map([["reading/Page.md", "# Page"]]), new Map([[kept, source]]), task());
    assert.deepEqual(errors(await readArchive(target, attachments, task())), ["page-package-reading-only"]);
    const reading = await openPromise(target);
    const names: string[] = [];
    for await (const entry of reading.eachEntry()) names.push(entry.fileName);
    assert.deepEqual(names.sort(), ["attachments/" + kept + ".txt", "manifest.json", "reading/Page.md"]);
    await zip(target, null, [{ name: "other", bytes: Buffer.from("other") }]);
    assert.deepEqual(errors(await readArchive(target, attachments, task())), ["page-package-not-package"]);
});

test("cancelling while verifying an export preserves the destination and removes the temporary ZIP", async () => {
    const { path, target } = await folder();
    await writeFile(target, "existing archive");
    const operation = task();
    await assert.rejects(writeArchive(target, archiveFile(), new Map(), new Map(), {
        ...operation,
        stage(value) {
            operation.stage(value);
            if (value === "verify") operation.cancel();
        }
    }));
    assert.equal(await readFile(target, "utf8"), "existing archive");
    assert.deepEqual((await readdir(path)).sort(), ["attachments", "package.zip"]);
});