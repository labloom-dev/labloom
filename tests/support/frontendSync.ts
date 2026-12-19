import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { importPath } from "../../main/attachments/service";
import { commitEdit, create } from "../../main/knowledge/edits";
import { getInfo } from "../../main/session";
import { native } from "../../main/workspaceState";
import { payload } from "../../shared/content/blocks";
import { type BlockPayload, type ContentBlock } from "../../shared/types/content";
import { type Probe } from "./frontendVisual";
import { workspaceHistory } from "./history";

export async function checkSyncedEdits({ js, wait, insert }: Pick<Probe, "js" | "wait"> & { insert: (text: string) => Promise<unknown> }, root: string): Promise<void> {
    const image = join(root, "sync-caption.png");
    writeFileSync(image, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCFsAAAAASUVORK5CYII=", "base64"));
    const file = await importPath(image);
    const content = native().prepare("SELECT content FROM blocks WHERE id = ?");
    const positions = native().prepare("SELECT count(*) AS count FROM sync_refs WHERE container_kind = 'page' AND container_id = ? AND block_id = ?");

    const fields = (id: string): string => `[...edit().querySelectorAll('[data-block-id="${id}"] [data-body]')]`;
    async function open(page: string): Promise<void> {
        await js(`nav.openPage(${JSON.stringify(page)})`);
        await wait(`tab()?.view.params.page?.id === ${JSON.stringify(page)} && edit()?.isContentEditable`);
    }
    async function focus(id: string, occurrence: number): Promise<void> {
        await js(`(() => {
            const field = ${fields(id)}[${occurrence}], editor = edit().editor;
            field.scrollIntoView({ block: "nearest" });
            editor.view.focus();
            editor.commands.setTextSelection(editor.view.posAtDOM(field, field.childNodes.length));
        })()`);
    }

    for (const kind of ["image", "paragraph"] as const) {
        let text = "说明", count = 2;
        const a = create(workspaceHistory, "同步甲 " + kind, { independent: true }).id;
        const b = create(workspaceHistory, "同步乙 " + kind, { independent: true }).id;
        const block: ContentBlock = { id: randomUUID(), type: kind, children: [], payload: payload(kind, text) };
        if (kind === "image") block.payload.media = { fileId: file.id, naturalWidth: 1, aspectRatio: 1 };
        const [gap, pasteAt, insertAfter] = ["间隔", "", "同步引用插入点"].map(value => ({
            id: randomUUID(), type: "paragraph" as const, children: [], payload: payload("paragraph", value)
        }));
        assert.equal(commitEdit({ pageId: a, batch: 0, blocks: [block, gap, pasteAt, insertAfter],
            pageChildren: [block.id, gap.id, block.id, pasteAt.id, insertAfter.id] }, workspaceHistory).status, "saved");
        assert.equal(commitEdit({ pageId: b, batch: 0, blocks: [], pageChildren: [block.id] }, workspaceHistory).status, "saved");

        const shown = `${fields(block.id)}.map(field => field.textContent)`;
        const read = (): BlockPayload => JSON.parse((content.get(block.id) as { content: string }).content);
        const reads = (): string => read().inline.map(node => node.type === "text" ? node.text : "").join("");
        const placeCount = (page: string): number => (positions.get(page, block.id) as { count: number }).count;
        async function checkPage(page: string): Promise<void> {
            await open(page);
            const copies = page === a ? count : 1;
            const expected = Array.from({ length: copies }, () => text);
            await wait(`JSON.stringify(${shown}) === ${JSON.stringify(JSON.stringify(expected))}`);
            const deadline = Date.now() + 6000;
            while (placeCount(page) !== copies && Date.now() < deadline) await setTimeout(25);
            assert.equal(placeCount(page), copies);
        }
        async function editOccurrence(page: string, occurrence: number, suffix: string): Promise<void> {
            await checkPage(page);
            await focus(block.id, occurrence);
            await insert(suffix);
            text += suffix;
            const deadline = Date.now() + 6000;
            while (reads() !== text && Date.now() < deadline) await setTimeout(25);
            assert.equal(reads(), text, `${kind} occurrence ${occurrence} must save the full text`);
            await checkPage(page);
            await checkPage(page === a ? b : a);
        }

        await editOccurrence(a, 0, "1");
        // Refresh both A occurrences after B writes to reproduce the faulty multi-block patch.
        await editOccurrence(b, 0, "2");
        await editOccurrence(a, 1, "3");

        await open(a);
        await focus(pasteAt.id, 0);
        await js(`(async () => {
            const { blockJSON } = await import("/components/Editor/document.ts");
            const clipboardData = new DataTransfer();
            clipboardData.setData("application/x-labloom-blocks", JSON.stringify({
                workspaceId: ${JSON.stringify(getInfo().id)},
                slice: { content: [blockJSON(${JSON.stringify({ ...block, payload: read() })})] }
            }));
            edit().dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
        })()`);
        await wait("menuText('粘贴同步块')");
        await js("menuText('粘贴同步块').click()");
        count++;
        await editOccurrence(a, 2, "4");

        await open(a);
        await focus(insertAfter.id, 0);
        await js("runCommand('blockMenu')");
        await wait("menuText('在后面放入同步块')");
        await js("menuText('在后面放入同步块').click()");
        const target = `.target-picker [data-result="${b}"] .ui-row-main`;
        await wait(`find(${JSON.stringify(target)})`);
        await js(`click(${JSON.stringify(target)})`);
        await wait(`find('.target-picker .result-title')?.textContent === ${JSON.stringify(text)}`);
        await js("get('.target-picker [data-result] .ui-row-main').click()");
        count++;
        await editOccurrence(a, 3, "5");
        console.log(`Synced ${kind}: edited all original, pasted and inserted occurrences; both pages match SQLite`);
    }
}