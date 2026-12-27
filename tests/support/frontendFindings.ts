import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { dialog } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getInfo } from "../../main/session";
import { type AttributeDefinition } from "../../shared/types/attributes";
import { type Probe } from "./frontendVisual";
import { workspaceHistory } from "./history";
import { attributeServices, historyServices, knowledgeServices } from "./session";

export async function checkTestFindings({ js, wait }: Pick<Probe, "js" | "wait">, root: string): Promise<void> {
    const pages = knowledgeServices(), attrs = attributeServices(), history = historyServices();
    const active = (selector: string): string => `pane()?.querySelector(${JSON.stringify(selector)})`;
    const button = (selector: string, label: string): string =>
        `all(${JSON.stringify(selector)}).find(b => b.textContent.trim() === ${JSON.stringify(label)})`;
    async function fill(expression: string, value: string): Promise<void> {
        await js(`(() => {
            const input = ${expression};
            input.value = ${JSON.stringify(value)};
            input.dispatchEvent(new InputEvent("input", { bubbles: true }));
        })()`);
    }

    const tag = randomUUID(), definition = attrs.definition("tags");
    const tags = (name: string): AttributeDefinition => ({
        ...definition, metadata: { ...definition.metadata, options: [{ id: tag, name }, ...(definition.metadata.options ?? [])] }
    });
    pages.setDefinition("tags", tags("初始标签"));
    await js("void nav.openDestination('attributes')");
    const row = button(".manager .ui-row-main .ui-row-title", "标签"), option = active(".manager .option input");
    await wait(`!!(${row})`);
    await js(`(${row}).closest('button').click()`);
    await wait(`${option}?.value === '初始标签'`);
    pages.setDefinition("tags", tags("外部更新"));
    await wait(`${option}?.value === '外部更新'`);
    assert.equal(await js(active(".manager .error") + "?.innerText"), undefined);
    await fill(option, "过期草稿");
    pages.setDefinition("tags", tags("最新标签"));
    await wait(`${option}?.value === '过期草稿'`);
    await js(`(${button(".manager footer button", "保存")}).click()`);
    await wait(`${option}?.value === '最新标签' && ${active(".manager .error")}?.innerText.includes('已载入最新内容')`);
    assert.equal(attrs.definition("tags").metadata.options?.[0].name, "最新标签");

    const broken = join(root, "损坏的工作区"), file = join(broken, "workspace.sqlite");
    mkdirSync(broken);
    writeFileSync(file, Buffer.alloc(4096, 1));
    const before = readFileSync(file), current = getInfo().path, choose = dialog.showOpenDialog;
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [broken] });
    try {
        await js("import('/components/layout/shell.svelte.ts').then(m => m.workspaceCommands.run('openWorkspace'))");
        await wait(`find('.toast')?.innerText.includes(${JSON.stringify(broken)}) && find('.toast')?.innerText.includes('原文件没有改动')`);
        assert.equal(getInfo().path, current);
        assert.deepEqual(readFileSync(file), before);
        assert.equal(await js("window.api.attributes.definitions().then(defs => defs.some(d => d.id === 'tags'))"), true);
        await js("find('.toast button').click()");
    }
    finally {
        dialog.showOpenDialog = choose;
    }

    const counts = (): number[] => [
        pages.list({ deleted: false }).total, pages.list({ deleted: true }).total
    ];
    const edit = active("[data-cell-editor] input");
    for (const view of ["table", "week", "timeline"] as const) {
        if (view === "table") await js("void nav.openDestination('library')");
        else await js(`(() => {
            const calendar = nav.openDestination("calendar");
            tabsApi.setViewParams(calendar.id, { ...calendar.view.params, layout: "week", minute: 540,
                date: { kind: "attribute", type: "${view === "week" ? "day" : "minute"}", id: "${view === "week" ? "schedule_date" : "schedule_start"}" },
                end: { kind: "attribute", type: "minute", id: "schedule_end" } });
        })()`);
        const create = view === "table" ? "[data-table-create]" : "[data-calendar-create]";
        const grid = view === "table" ? ".library-grid" : ".calendar-week";
        for (const action of ["Escape", "Enter", "blur"] as const) {
            const before = counts(), beforeHistory = history.state(workspaceHistory);
            const title = view + " " + action;
            await wait(`${active(create)} && !${active(create)}.disabled`);
            await js(`${active(create)}.click()`);
            await wait(`${edit} === document.activeElement`);
            assert.deepEqual(counts(), before);
            await fill(edit, title);
            await js(action === "blur" ? `${active(grid)}.focus()`
                : `${edit}.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(action)}, bubbles: true, cancelable: true }))`);
            await wait(`!${edit}`);
            if (action === "Escape") {
                assert.deepEqual(counts(), before);
                assert.deepEqual(history.state(workspaceHistory), beforeHistory);
                await wait(`document.activeElement.closest(${JSON.stringify(grid)})`);
            }
            else {
                await wait(`window.api.pages.list({ keyword: ${JSON.stringify(title)} }).then(result => result.items.some(p => p.title === ${JSON.stringify(title)}))`);
                assert.deepEqual(counts(), [before[0] + 1, before[1]]);
                const page = pages.list({ keyword: title }).items.find(item => item.title === title)!;
                history.apply(workspaceHistory, "undo");
                assert.equal(pages.flags(page.id).deleted, true);
                history.apply(workspaceHistory, "redo");
                assert.equal(pages.get(page.id).title, title);
            }
        }
    }

    // Hold the genuine calendar replies so the interval between write and read is observable.
    await js(`(() => {
        const calendar = nav.openDestination("calendar");
        tabsApi.setViewParams(calendar.id, { ...calendar.view.params, layout: "week", keyword: "",
            date: { kind: "attribute", type: "day", id: "schedule_date" }, start: undefined, end: undefined,
            conditions: [{ field: { kind: "title" }, operator: "contains", values: ["日历保留测试"] }] });
    })()`);
    const calendarCreate = active("[data-calendar-layout=week] [data-calendar-create]");
    await wait(`${calendarCreate} && !${calendarCreate}.disabled`);
    for (const scenario of ["match", "filtered", "retry"] as const) {
        const title = scenario === "match" ? "日历保留测试 新条目" : "筛选排除条目 " + scenario;
        await js(`(() => {
            const original = window.api.pages.calendarIndex;
            const gate = Promise.withResolvers();
            const calendar = window.calendarReadProbe = { original, gate, count: 0, failed: 0, delivered: 0, fail: ${scenario === "retry"} };
            window.api.pages.calendarIndex = async input => {
                const result = await original(input);
                if (input.conditions.some(condition => condition.field.kind === "title" && condition.values.includes("日历保留测试"))) {
                    calendar.count++;
                    await gate.promise;
                    if (calendar.fail) {
                        calendar.failed++;
                        throw new Error("Calendar read probe");
                    }
                    calendar.delivered++;
                }
                return result;
            };
        })()`);
        try {
            await js(`${calendarCreate}.click()`);
            await wait(`${edit} === document.activeElement`);
            const card = await js<string>(`${edit}.closest('[data-calendar-page]').dataset.calendarPage`);
            const item = active(`[data-calendar-page="${card}"]`);
            await fill(edit, title);
            await js(`${edit}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`);
            await wait("window.calendarReadProbe.count > 0");
            await wait(`window.api.pages.get(${JSON.stringify(card)}).then(p => p.title === ${JSON.stringify(title)})`);
            await js("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
            assert.equal(await js(`${item}?.querySelector('.page-title')?.textContent`), title, "card stays visible with its title while the calendar read waits");
            await js("window.calendarReadProbe.gate.resolve()");
            if (scenario === "retry") {
                await wait("window.calendarReadProbe.failed > 0");
                assert.equal(await js(`${item}?.querySelector('.page-title')?.textContent`), title);
                await js("window.calendarReadProbe.fail = false");
                pages.create("editable", "触发日历重新读取");
            }
            await wait("window.calendarReadProbe.delivered > 0");
            if (scenario === "match") {
                await js("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
                assert.equal(await js(`${item}?.querySelector('.page-title')?.textContent`), title);
            }
            else await wait(`!${item}`);
        }
        finally {
            await js(`window.api.pages.calendarIndex = window.calendarReadProbe.original;
                window.calendarReadProbe.gate.resolve(); delete window.calendarReadProbe;`);
        }
    }

    const parent = pages.create("editable", "所选父页");
    const child = pages.create("editable", "连带子页", {}, parent.id);
    const grouped = async (expected: string[][]): Promise<void> => {
        await wait("find('.ui-dialog .names')");
        assert.deepEqual(await js("all('.ui-dialog .names').map(n => [n.querySelector('.names-label')?.textContent ?? '', ...all('.page-name', n).map(p => p.textContent.trim())])"), expected);
        await js("find('.ui-dialog .names').closest('.ui-dialog').querySelector('.ui-dialog-actions button').click()");
        await wait("!find('.ui-dialog .names')");
    };
    const overview = pages.create("editable", "综述甲");
    const plan = pages.create("editable", "实验方案甲", {}, overview.id);
    pages.create("editable", "数据集清单甲", {}, plan.id);
    const article = pages.get(overview.id);
    await js(`void import('/components/Knowledge/confirmation.svelte.ts').then(m => m.confirmed(token =>
        window.api.pages.commitEdit(${JSON.stringify({ pageId: overview.id, batch: 0, blocks: [], pageChildren: article.children.slice(0, -1) })},
            { kind: "page", id: ${JSON.stringify(overview.id)} }, token)))`);
    await grouped([["", "实验方案甲", "数据集清单甲"]]);

    const owner = pages.create("editable", "综述乙");
    pages.create("editable", "实验方案乙", {}, owner.id);
    const link = pages.get(owner.id).children.at(-1)!;
    await js(`void import('/components/Knowledge/confirmation.svelte.ts').then(m => m.confirmed(token =>
        window.api.pages.deleteBlock(${JSON.stringify({ pageId: owner.id, blockId: link })}, { kind: "page", id: ${JSON.stringify(owner.id)} }, token)))`);
    await grouped([["包含此内容的页面", "综述乙"], ["移入回收站的页面", "实验方案乙"]]);

    await js(`void import('/components/Knowledge/confirmation.svelte.ts').then(m => m.confirmed(token =>
        window.api.pages.trash([${JSON.stringify(parent.id)}], { kind: "workspace" }, token)))`);
    await grouped([["所选页面", "所选父页"], ["会一起移入回收站的页面", "连带子页"]]);
    const recycle = pages.trash([parent.id], workspaceHistory);
    assert.equal(recycle.status, "confirmation");
    assert.equal(pages.trash([parent.id], workspaceHistory, recycle.preview.token).status, "saved");
    assert.equal(pages.flags(child.id).deleted, true);
    await js(`void import('/components/Knowledge/purge.ts').then(m => m.purgePages([${JSON.stringify(parent.id)}]))`);
    await grouped([["所选页面", "所选父页"], ["会一起永久删除的页面", "连带子页"]]);

    const id = "custom:" + randomUUID();
    const shared = { id, type: "page-link" as const, name: "保留关联", metadata: {} };
    pages.setDefinition(id, shared);
    const holder = pages.create("editable", "属性持有页"), dependent = pages.create("editable", "属性保留页", {}, holder.id);
    attrs.write(holder.id, { [id]: dependent.id });
    const removed = holder.blocks[holder.children.at(-1)!];
    assert.equal(pages.commitEdit({ pageId: holder.id, batch: 0, blocks: [], pageChildren: holder.children.filter(block => block !== removed.id) }, workspaceHistory).status, "saved");
    await js(`void import('/components/Knowledge/confirmation.svelte.ts').then(m => m.define(${JSON.stringify(id)}, null))`);
    await grouped([["属性值会改变的页面", "属性持有页"], ["会移入回收站的页面", "属性保留页"]]);
    await js(`void import('/components/Knowledge/purge.ts').then(m => m.purgePages([${JSON.stringify(child.id)}]))`);
    await grouped([["", "连带子页"]]);
    console.log("Workspace opening, stale attribute drafts, deferred creation, and grouped confirmations");
}