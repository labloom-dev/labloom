import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { importPath } from "../../main/attachments/service";
import { commitEdit, create } from "../../main/knowledge/edits";
import { payload } from "../../shared/content/blocks";
import { type ContentBlock } from "../../shared/types/content";
import { defaultBlockView } from "../../shared/workspace/viewBlock";
import { type Probe } from "./frontendVisual";
import { workspaceHistory } from "./history";
import { knowledgeServices } from "./session";

export async function checkAddBlockBelow({ js, wait }: Pick<Probe, "js" | "wait">, root: string): Promise<void> {
    const image = join(root, "add-below.png");
    writeFileSync(image, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCFsAAAAASUVORK5CYII=", "base64"));
    const file = await importPath(image);
    const paragraph = (text: string, children: string[] = []): ContentBlock =>
        ({ id: randomUUID(), type: "paragraph", payload: payload("paragraph", text), children });
    const first = paragraph("普通段落"), child = paragraph("子块"), parent = paragraph("有子块的段落", [child.id]);
    const a = paragraph("第一选中块"), b = paragraph("第二选中块");
    const media: ContentBlock = { id: randomUUID(), type: "image", children: [],
        payload: { ...payload("image"), media: { fileId: file.id, naturalWidth: 1, aspectRatio: 1 } } };
    const table: ContentBlock = { id: randomUUID(), type: "view", children: [],
        payload: { ...payload("view"), view: defaultBlockView("table") } };
    const page = create(workspaceHistory, "在下方添加块", { independent: true }).id;
    const top = [first, parent, media, a, b, parent, table].map(block => block.id);
    assert.equal(commitEdit({ pageId: page, batch: 0, blocks: [first, parent, child, media, a, b, table], pageChildren: top }, workspaceHistory).status, "saved");

    await js(`nav.openPage(${JSON.stringify(page)})`);
    await wait(`tab()?.view.params.page?.id === ${JSON.stringify(page)} && edit()?.isContentEditable && edit().querySelector('[data-block-id="${table.id}"]')`);
    const editorDoc = "edit().editor.getJSON()";
    const originalDoc = await js(editorDoc);
    const { get } = knowledgeServices();
    const original = get(page);
    async function waitForSave(condition: () => boolean): Promise<void> {
        const deadline = Date.now() + 6000;
        while (!condition() && Date.now() < deadline) await setTimeout(25);
        assert.ok(condition(), "The editor change must be saved to the database");
    }

    for (const { name, anchor, head = anchor, index, nested = false, textCaret = false } of [
        { name: "paragraph", anchor: first.id, index: 1, textCaret: true },
        { name: "parent with children", anchor: parent.id, index: 2 },
        { name: "image", anchor: media.id, index: 3 },
        { name: "last table view", anchor: table.id, index: top.length },
        { name: "two selected blocks", anchor: a.id, head: b.id, index: 5 },
        { name: "child of a synced parent", anchor: child.id, index: 1, nested: true }
    ]) {
        await js(`(async () => {
            const { BlockSelection } = await import("/components/Editor/blockSelection.ts");
            const editor = edit().editor, { state, view } = editor;
            const position = id => {
                const block = view.dom.querySelector('[data-block-id="' + id + '"]');
                block.scrollIntoView({ block: "nearest" });
                let found;
                state.doc.descendants((node, pos) => {
                    if (found === undefined && node.attrs.blockId === id) found = pos;
                    return found === undefined;
                });
                return found;
            };
            const anchor = position(${JSON.stringify(anchor)}), head = position(${JSON.stringify(head)});
            view.focus();
            if (${textCaret}) editor.commands.setTextSelection(anchor + 2);
            else view.dispatch(state.tr.setSelection(new BlockSelection(state.doc, anchor, head)));
            runCommand("blockMenu");
        })()`);
        const item = "menuText(" + JSON.stringify("在下方添加块") + ")";
        await wait(item);
        assert.equal(await js(`${item}.closest(".ui-menu-item").querySelector("[data-icon]")?.dataset.icon`), "add");
        await js(`${item}.click()`);
        await wait(`!${item} && edit().editor.view.hasFocus()`);
        const inserted = await js<string>(`(() => {
            const { selection } = edit().editor.state, at = selection.$from;
            if (!selection.empty || at.parent.type.name !== "blockBody" || at.parent.content.size || at.node(-1).attrs.kind !== "paragraph") {
                throw Error("The caret must be inside the new empty paragraph");
            }
            return at.node(-1).attrs.blockId;
        })()`);
        assert.ok(inserted && !original.blocks[inserted], name);
        const expected = nested ? [child.id] : [...top];
        expected.splice(index, 0, inserted);
        const container = nested ? `[...edit().querySelectorAll('[data-block-id="${parent.id}"]')]` : "[edit()]";
        const rendered = await js(`${container}.map(node => [...node.children]
            .filter(child => child.dataset.blockId && child.dataset.kind !== "title").map(child => child.dataset.blockId))`);
        assert.deepEqual(rendered, nested ? [expected, expected] : [expected], name);
        await waitForSave(() => !!get(page).blocks[inserted]);
        const saved = get(page);
        assert.deepEqual(nested ? saved.blocks[parent.id].children : saved.children, expected, name);
        assert.deepEqual(saved.blocks[inserted], { id: inserted, type: "paragraph", payload: payload("paragraph"), children: [] }, name);
        if (!nested) assert.deepEqual(saved.blocks[parent.id].children, [child.id], name);

        assert.equal(await js("edit().editor.commands.undo()"), true, name);
        await waitForSave(() => !get(page).blocks[inserted]);
        assert.deepEqual(get(page).children, original.children, name);
        assert.deepEqual(get(page).blocks, original.blocks, name);
        await wait(`JSON.stringify(${editorDoc}) === ${JSON.stringify(JSON.stringify(originalDoc))}`);
        console.log(`Add Block Below: ${name} inserts, saves and undoes`);
    }
}