import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { app, BrowserWindow, dialog } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { registerAttachmentProtocol } from "../main/attachments/protocol";
import { registerIPCs } from "../main/register";
import { windowScale } from "../main/settings/effects";
import { attach } from "../main/ui/windowFrame";
import { PDF_EXTRACTOR_VERSION } from "../shared/content/pdfText";
import { configureNetwork, getInfo } from "../main/session";
import { native } from "../main/workspaceState";
import { checkAddBlockBelow } from "./support/frontendAddBlockBelow";
import { commitEdit, create, trash } from "../main/knowledge/edits";
import { pagesChannels } from "../shared/pages/ipc";
import { pageHistory, workspaceHistory } from "./support/history";
import { payload } from "../shared/content/blocks";
import { defaultBlockView } from "../shared/workspace/viewBlock";
import { defaultTable } from "../shared/workspace/table";
import { type ContentBlock } from "../shared/types/content";
import { knownCoordinatePdf } from "./fixtures/pdf-text";
import { attributeServices, knowledgeServices, paperServices, startupServices } from "./support/session";
import { captureVisual, checkButtonStates, checkVisualCorrections } from "./support/frontendVisual";
import { checkCommandIcons } from "./support/frontendIcons";
import { checkPaperPDF } from "./support/frontendPaperPDF";
import { checkShellDensity } from "./support/frontendShell";
import { checkSyncedEdits } from "./support/frontendSync";
import { checkTestFindings } from "./support/frontendFindings";

const root = process.env.LABLOOM_TEST_ROOT!;
const output = process.env.LABLOOM_UI_OUTPUT;
const pause = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
app.disableHardwareAcceleration();
app.setPath("userData", join(root, "chromium"));
registerAttachmentProtocol();

const url = "https://example.invalid/frontend-test";
async function seed(): Promise<{ page: string; other: string; paper: string; views: string[]; body: string }> {
    const page = create(workspaceHistory, "项目笔记", { independent: true, pinned: true }).id;
    const today = Math.floor(Date.now() / 86400000) * 86400;
    const other = create(workspaceHistory, "参考页面", { independent: true, schedule_date: today, task_status: "todo" }).id;
    const blocks: ContentBlock[] = [
        { id: randomUUID(), type: "paragraph", payload: { ...payload("paragraph"), inline: [
            { type: "text", text: "正文测试 " },
            { type: "text", text: "外部链接", marks: [{ type: "webLink", attrs: { href: url } }] },
            { type: "text", text: " " },
            { type: "inlineReference", attrs: { target: { kind: "page", id: other }, label: "参考页面" } }
        ] }, children: [] },
        { id: randomUUID(), type: "paragraph", payload: payload("paragraph", "待编辑正文"), children: [] }
    ];
    const views = (["table", "board", "calendar"] as const).map(type => {
        const id = randomUUID();
        blocks.push({ id, type: "view", payload: { ...payload("view"), view: defaultBlockView(type) }, children: [] });
        return id;
    });
    commitEdit({ pageId: page, batch: 0, blocks, pageChildren: blocks.map(block => block.id) }, workspaceHistory);
    const pdf = join(root, "阅读示例.pdf");
    writeFileSync(pdf, knownCoordinatePdf());
    const papers = paperServices();
    const { pageId: paper } = await papers.importFile(pdf);
    if (process.env.LABLOOM_VISUAL_ONLY) await seedIconViews(paper);
    return { page, other, paper, body: blocks[1].id, views };
}

async function seedIconViews(paper: string): Promise<void> {
    configureNetwork(async () => new Response(null, { status: 304 }));
    const papers = paperServices();
    const { files } = await papers.resources(paper);
    await papers.annotate(paper, { fileId: files[0].id, pageNumber: 1, rectangles: [{ x: 50, y: 690, width: 70, height: 30 }],
        quote: "", context: "", extractorVersion: PDF_EXTRACTOR_VERSION }, pageHistory(paper), "yellow");
    const url = "https://example.invalid/feed";
    const source = knowledgeServices().create("feed", "阅读订阅", { feed_url: url, feed_last_refreshed: Math.floor(Date.now() / 1000) });
    native().prepare(`INSERT INTO feed_items(id, source_id, external_id, title, url, authors, summary) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run("visual-feed-item", source.id, "sample", "订阅条目示例", url + "/item", "Labloom", "阅读预览中的示例摘要。");
}

function seedIconAudit(page: string): void {
    const deleted = create(workspaceHistory, "回收示例", { independent: true }).id;
    const id = randomUUID();
    const paragraph = { ...payload("paragraph"),
        inline: [{ type: "inlineReference" as const, attrs: { target: { kind: "page" as const, id: page }, label: "项目笔记" } }] };
    commitEdit({ pageId: deleted, batch: 0, blocks: [{ id, type: "paragraph", payload: paragraph, children: [] }], pageChildren: [id] }, workspaceHistory);
    const preview = trash([deleted], workspaceHistory);
    if (preview.status === "confirmation") assert.equal(trash([deleted], workspaceHistory, preview.preview.token).status, "saved");
    native().prepare(`INSERT INTO notifications(timer_id, page_id, attr_id, attr_name, attr_type, fired_at) VALUES (?, ?, ?, ?, ?, ?)`)
        .run("icon-audit", page, "schedule_date", "日期", "day", Math.floor(Date.now() / 1000));
}

async function run(): Promise<void> {
    const startup = startupServices(join(root, "profile"));
    startup.restore();
    const directory = join(root, "workspace");
    mkdirSync(directory);
    if (startup.choose(directory, "create").status !== "ready") throw Error("Workspace unavailable");
    const fixture = await seed();
    const narrow = process.env.LABLOOM_VISUAL_ONLY === "narrow";
    const shellOnly = process.env.LABLOOM_VISUAL_ONLY === "shell";
    const width = narrow ? 1024 : shellOnly ? 1200 : 1440;
    const height = narrow ? 700 : shellOnly ? 560 : 900;
    const win = new BrowserWindow({ show: false, useContentSize: true, width, height,
        titleBarStyle: "hidden", ...(process.platform !== "darwin" && {
            titleBarOverlay: { height: windowScale().titleHeight, ...(process.platform === "win32" && { color: "#00000000" }) }
        }),
        webPreferences: { preload: join(root, "preload.cjs"), sandbox: true, offscreen: true, backgroundThrottling: false } });
    try {
        const wc = win.webContents;
        let saveMode: "normal" | "slow" | "fail" = "normal";
        let recentGate: Promise<void> | undefined;
        let sidebarListGate: (() => Promise<void>) | undefined;
        let commits = 0;
        const handle = wc.ipc.handle;
        wc.ipc.handle = (channel, listener) => handle.call(wc.ipc, channel, async (event, ...args: unknown[]) => {
            if (channel === pagesChannels.list && recentGate) await recentGate;
            if (channel === pagesChannels.list && sidebarListGate) await sidebarListGate();
            if (channel === pagesChannels.commitEdit && (args[1] as { pageId?: string })?.pageId === fixture.page) {
                commits++;
                if (saveMode === "slow") await pause(1500);
                if (saveMode === "fail") return { ok: false, failure: { kind: "page-unsaved" } };
            }
            return listener(event, ...args);
        });
        try {
            registerIPCs(win, attach(win));
        }
        finally {
            wc.ipc.handle = handle;
        }
        const opened: string[] = [];
        wc.setWindowOpenHandler(({ url: address }) => {
            opened.push(address);
            return { action: "deny" };
        });
        wc.on("console-message", event => {
            if (event.level === "error") console.log(event.message);
        });
        await win.loadURL(process.env.LABLOOM_BENCH_URL!);
        wc.debugger.attach();
        await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
        await wc.debugger.sendCommand("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
        const js = <T>(code: string): Promise<T> => wc.executeJavaScript(code);
        const wait = (test: string): Promise<void> => js(`eventually(() => (${test}), ${JSON.stringify(test)})`);
        const shot = async (name: string): Promise<void> => {
            if (output) writeFileSync(join(output, name + ".png"), (await wc.capturePage({ x: 0, y: 0, width, height })).toPNG());
        };
        const key = async (key: string, modifiers = 0): Promise<void> => {
            const upper = key.toUpperCase();
            const code = upper.length === 1 ? "Key" + upper : key;
            const payload = { key, code, modifiers, windowsVirtualKeyCode: upper === "ESCAPE" ? 27 : upper.charCodeAt(0) };
            await wc.debugger.sendCommand("Input.dispatchKeyEvent", { type: "rawKeyDown", ...payload });
            await wc.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", ...payload });
        };
        const insert = (text: string): Promise<unknown> => wc.debugger.sendCommand("Input.insertText", { text });
        const mouse = async (selector: string, modifiers = 0, button = "left"): Promise<void> => {
            const point = await js<{ x: number; y: number }>(`point(${JSON.stringify(selector)})`);
            for (const type of ["mousePressed", "mouseReleased"]) {
                await wc.debugger.sendCommand("Input.dispatchMouseEvent", { ...point, type, button, clickCount: 1, modifiers });
            }
        };
        await js(`(async () => {
            const { tabState } = await import("/components/Tab/state.svelte.ts");
            const tabsApi = await import("/components/Tab/api.ts");
            const nav = await import("/components/layout/navigation.ts");
            const { runCommand } = await import("/components/layout/commands.ts");
            const { mountedSession } = await import("/components/Knowledge/pageSessions.ts");
            const f = ${JSON.stringify(fixture)};
            const visible = el => el.getBoundingClientRect().width && el.checkVisibility({visibilityProperty: true}) && !el.closest("[hidden]");
            const all = (selector, root = document) => [...root.querySelectorAll(selector)].filter(visible);
            const find = (selector, root) => all(selector, root)[0];
            const get = selector => {
                const el = find(selector);
                if (!el) throw Error("Missing " + selector);
                return el;
            };
            const group = () => tabState.groups.find(g => g.id === tabState.focusedGroupId);
            const tab = () => group().tabs.find(t => t.id === group().activeTabId);
            const pane = () => find("[data-tabs-content][data-value='" + tab()?.id + "']");
            const edit = () => pane()?.querySelector(".tiptap[data-page-editor]");
            const body = () => edit()?.querySelector("[data-block-id='" + f.body + "'] [data-body]");
            Object.assign(window, {
                f, tabState, tabsApi, nav, runCommand, group, tab, pane, edit, body, all, find, get, click: selector => get(selector).click(),
                point(selector) {
                    const el = get(selector);
                    el.scrollIntoView({block: "nearest"});
                    const r = el.getBoundingClientRect();
                    return {x: r.x + Math.min(24, r.width / 2), y: r.y + Math.min(12, r.height / 2)};
                },
                async eventually(test, label) {
                    const end = performance.now() + 12000;
                    while (!await test()) {
                        if (performance.now() > end) throw Error(label + "\\n" + document.body.innerText.slice(-850));
                        await new Promise(resolve => setTimeout(resolve, 25));
                    }
                },
                cached: () => mountedSession(tab().id, f.page)?.state,
                dirty: () => !!document.querySelector(".group-header.focused .tab.active.dirty .dirty-dot"),
                menuText: text => all(".ui-menu-label").find(el => el.textContent === text),
                drag(type, selector, tail = false) {
                    const el = get(selector);
                    if (type === "dragstart") window.transfer = new DataTransfer();
                    const {left, right, top} = el.getBoundingClientRect();
                    el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true,
                        dataTransfer: window.transfer, clientX: tail ? right - 3 : left + 3, clientY: top + 8 }));
                }
            });
            await eventually(() => find(".activity [data-icon=library]"), "ready");
            await window.api.settings.update({ appearance: { language: "zh-CN", theme: "light" } });
            nav.openPage(f.page);
            await eventually(() => edit()?.isContentEditable && body(), "page editor");
        })()`);
        if (process.env.LABLOOM_VISUAL_ONLY === "icons") {
            seedIconAudit(fixture.page);
            await checkCommandIcons({ js, wait, shot, mouse, key, insert }, getInfo().id);
            return;
        }
        async function shellDensity(capture?: string): Promise<void> {
            const attributes = attributeServices(), definition = attributes.definition("tags");
            const options = [{ id: "shell-reading", name: "阅读" }, { id: "shell-project", name: "项目" }];
            assert.equal(attributes.applyDefinition("tags", { ...definition, metadata: { ...definition.metadata, options } }), null);
            attributes.write(fixture.other, { tags: [options[0].id] });
            await checkShellDensity(win, { js, wait, shot, mouse, key }, capture);
        }
        if (shellOnly) {
            await shellDensity(output);
            return;
        }
        await checkButtonStates(narrow ? undefined : output);
        if (output && process.env.LABLOOM_VISUAL_ONLY) {
            mkdirSync(join(output, "visual", narrow ? "narrow" : ""), { recursive: true });
            await captureVisual({ js, wait, shot, mouse, key }, narrow);
            return;
        }

        await mouse(".search-trigger");
        await wait("find('.search-popup [data-result]') && !find('.search-popup .pending')");
        assert.equal(await js("getComputedStyle(get('.search-popup')).animationName"), "none");
        assert.equal(await js("getComputedStyle(get('.search-scopes button')).transitionProperty"), "none");
        const emptySearch = ".search-popup .quick-open > [data-paragraph]";
        await mouse(".search-scopes button:nth-child(3)");
        await wait(`find('${emptySearch}') && !find('.search-popup .pending')`);
        const emptyHeight = await js<number>("get('.search-popup').offsetHeight");
        const recent = Promise.withResolvers<void>();
        recentGate = recent.promise;
        try {
            await mouse(".search-scopes button:nth-child(4)");
            await wait("find('.search-popup .pending')");
            assert.equal(await js("document.activeElement === get('.search-popup input')"), true);
            assert.equal(await js(`get('${emptySearch}').textContent`), "没有匹配的页面");
            assert.equal(await js("get('.search-popup').offsetHeight"), emptyHeight);
        }
        finally {
            recentGate = undefined;
            recent.resolve();
        }
        await wait("!find('.search-popup .pending')");
        await key("Escape");
        await wait("!find('.search-popup')");
        console.log("Quick open stays opaque and preserves the empty state during a scope change");

        await mouse("[data-block-id='" + fixture.body + "'] [data-body]");
        const original = await js<string>("body().innerText");
        await insert("X");
        assert.equal(await js("dirty()"), false);
        await wait("cached().dirty === false && cached().history.canUndo");
        assert.equal(await js("dirty()"), false);
        const changed = await js<string>("body().innerText");
        assert.notEqual(changed, original);
        const textIs = (text: string): Promise<void> => wait("body().innerText === " + JSON.stringify(text));
        for (const [letter, modifiers, text] of [["z", 2, original], ["y", 2, changed], ["z", 2, original], ["Z", 10, changed]] as const) {
            await key(letter, modifiers);
            await textIs(text);
        }
        await shot("04-history");
        console.log("Page history: undo and both redo shortcuts update the committed body");

        await mouse("[data-block-id='" + fixture.body + "'] [data-body]", 2);
        assert.equal(await js("!!edit().querySelector('.ProseMirror-selectednode[data-block-id],.range-single')"), false);
        assert.equal(await js("window.getSelection().isCollapsed"), true);
        await mouse("a.web-link", 2);
        assert.deepEqual(opened, [url]);
        await mouse(".inline-reference", 2);
        await wait("tab()?.view.params.page?.id === f.other");
        await shot("05-reference");
        assert.equal(await js("tabState.groups.length"), 2);
        await js("click('.group-header.focused [data-group-close]')");
        await wait("tabState.groups.length === 1");
        console.log("Modified click: caret, external URL, and internal page reference");

        const undoWorkspaceEdit = async (destination: string, selector: string): Promise<void> => {
            await js(`void nav.openDestination(${JSON.stringify(destination)})`);
            await wait(`find(${JSON.stringify(selector)}, pane())`);
            await js(`window.api.pages.commitEdit({ pageId: f.other, batch: 0, blocks: [], attributes: { pinned: true } }, { kind: "workspace" })`);
            await js(`find(${JSON.stringify(selector)}, pane()).focus()`);
            await key("z", 2);
            await wait("window.api.pages.get(f.other).then(p => !p.attributes.pinned)");
            await key("y", 2);
            await wait("window.api.pages.get(f.other).then(p => p.attributes.pinned)");
            await js("window.api.history.apply({ kind: 'workspace' }, 'undo')");
        };
        await undoWorkspaceEdit("library", ".library-grid");
        await undoWorkspaceEdit("calendar", ".calendar-toolbar button, [data-calendar-create]");
        for (const index of [0, 2]) {
            await js(`nav.openViewBlock(f.page, f.views[${index}])`);
            await wait("find('[data-table-filters]', pane())");
            await js(`(async () => {
                const { blocks } = await window.api.pages.readObjects(f.page, [f.views[${index}]]);
                const block = blocks.find(b => b.id === f.views[${index}]);
                await window.api.pages.commitEdit({ pageId: f.page, batch: 0, blocks: [{...block,
                    payload: {...block.payload, view: {...block.payload.view, name: "历史测试"}}}] }, { kind: "page", id: f.page });
            })()`);
            await wait("pane()?.innerText.includes('历史测试')");
            await js("find('[data-table-filters]', pane()).focus()");
            await key("z", 2);
            await wait("!pane().innerText.includes('历史测试')");
            await key("y", 2);
            await wait("pane().innerText.includes('历史测试')");
        }
        console.log("History: table, calendar, and table/calendar view-block tabs");

        await js("nav.openPage(f.page)");
        await wait("edit()?.isContentEditable && body()");
        await mouse("[data-block-id='" + fixture.body + "'] [data-body]");
        saveMode = "slow";
        const beforeSlow = commits;
        await insert("S");
        assert.equal(await js("dirty()"), false);
        await wait("cached().saving === true");
        assert.ok(commits > beforeSlow);
        try {
            await wait("dirty()");
        }
        catch (error) {
            console.error("Tab marker state", await js("({cached: cached()?.showUnsaved(), focus: group()?.id, tab: tab()?.id, dots: document.querySelectorAll('.dirty-dot').length})"));
            throw error;
        }
        await shot("06-slow-save");
        await wait("!dirty() && !cached().dirty");

        saveMode = "fail";
        await insert("F");
        await wait("dirty() && !!cached().error");
        const firstGroup = await js<string>("group().id");
        const failedTab = await js<string>("tab().id");
        const otherGroup = await js<string>("tabsApi.splitGroup(group().id, 'horizontal')");
        await js("void nav.openDestination('settings')");
        await js(`tabsApi.focusGroup(${JSON.stringify(firstGroup)})`);
        const groupSelector = (id: string): string => `[data-group-id="${id}"]`;
        const first = groupSelector(firstGroup), second = groupSelector(otherGroup);
        const order = (): Promise<string[]> => js(`tabState.groups.find(g => g.id === ${JSON.stringify(firstGroup)}).tabs.map(t => t.id)`);
        const before = await order();
        const dragged = first + " .tab";
        await js(`drag('dragstart', ${JSON.stringify(dragged)}); drag('dragover', ${JSON.stringify(first + " .group-content")}); drag('drop', ${JSON.stringify(first + " .group-content")})`);
        assert.deepEqual(await order(), before);
        const bar = first + " .tab-list";
        await js(`(() => { const list = get(${JSON.stringify(bar)}); list.scrollLeft = list.scrollWidth; })()`);
        await js(`drag('dragstart', ${JSON.stringify(dragged)}); drag('dragover', ${JSON.stringify(bar)}, true)`);
        await wait("find('.drop-after')");
        await shot("03-tab-insertion");
        await js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', code:'Escape', bubbles:true, cancelable:true}))");
        await wait("!find('.drop-after')");
        await js(`drag('dragover', ${JSON.stringify(bar)}, true); drag('dragleave', ${JSON.stringify(bar)}, true)`);
        await wait("!find('.drop-after')");
        await js(`drag('dragstart', ${JSON.stringify(dragged)}); drag('dragover', ${JSON.stringify(bar)}, true); drag('drop', ${JSON.stringify(bar)}, true)`);
        assert.deepEqual(await order(), [...before.slice(1), before[0]]);
        const moved = before.find(id => id !== failedTab)!;
        const crossDrag = first + ` .tab:has([data-value="${moved}"])`;
        await js(`drag('dragstart', ${JSON.stringify(crossDrag)}); drag('drop', ${JSON.stringify(second + " .group-content")})`);
        assert.ok(!(await order()).includes(moved));
        await wait(`tabState.groups.find(g => g.id === ${JSON.stringify(otherGroup)})?.tabs.some(t => t.id === ${JSON.stringify(moved)})`);
        console.log("Tab drag: same content is unchanged, tab bar reorders, Escape clears, other content moves");

        const closeButton = first + " .group-header [data-group-close]";
        const closeOrder = await order();
        const remaining = closeOrder.slice(closeOrder.indexOf(failedTab));
        await js(`click(${JSON.stringify(closeButton)})`);
        await wait(`tabState.groups.find(g => g.id === ${JSON.stringify(firstGroup)})?.tabs.map(t => t.id).join() === ${JSON.stringify(remaining.join())}`);
        await wait("all('.ui-dialog button').some(b => b.textContent.trim() === '返回')");
        await shot("01-tab-group-refused");
        await js("all('.ui-dialog button').find(b => b.textContent.trim() === '返回').click()");
        await wait("!find('.ui-dialog')");
        saveMode = "normal";
        await js(`click(${JSON.stringify(closeButton)})`);
        await wait("tabState.groups.length === 1 && !find('.group-header [data-group-close]')");
        assert.equal(await js("group().id"), otherGroup);
        console.log("Group close removes clean tabs, retains the failed tab, then removes the group when the save succeeds");

        await js("click('.activity button:has([data-icon=trash])')");
        await wait("tab()?.view.type === 'trash'");
        await shot("02-trash");
        await js("void nav.openDestination('library')");
        await wait("find('.view-picker', pane())?.textContent.includes('视图：全部')");
        await js(`window.api.workspace.createSavedView({name: "筛选示例", source: "library", columns: [{id: "title"}],
            query: {conditions: [{field: {kind: "attribute", id: "independent"}, operator: "equals", values: [true]}], sort: []}})`);
        await js("get('.view-picker').focus(); click('.view-picker')");
        await wait("find('.ui-popover .choices')?.innerText.includes('筛选示例')");
        await js("all('.choices button').find(btn => btn.textContent.includes('筛选示例')).click()");
        try {
            await wait("all('.view-picker').some(el => el.textContent.includes('视图：筛选示例'))");
        }
        catch (error) {
            console.error("Saved-view state", await js("JSON.stringify({tab: tab()?.view, buttons: [...document.querySelectorAll('.view-picker')].map(b => ({text: b.textContent, visible: all('.view-picker').includes(b), hidden: !!b.closest('[hidden]')}))})"));
            await shot("error-saved-view");
            throw error;
        }
        await wait("find('[data-table-filter-chip]', pane())?.textContent.includes('独立保留：是')");
        await js("click('[data-table-filters]')");
        await wait("find('[data-filter-row]')");
        assert.equal(await js("get('[data-filter-row]').querySelectorAll('.ui-select').length"), 2);
        await shot("10-boolean-filter");
        await mouse("[data-filter-row] .ui-select");
        await wait("find('.combobox-popup') && find('[data-filter-row]')");
        await js("find('[data-table-sort]', pane()).click()");
        await wait("find('.ui-popover .sort-list') || find('[data-table-sort]')?.dataset.state === 'open'");
        await wait("!find('.combobox-popup') && !find('[data-filter-row]')");
        await shot("09-single-popover");
        await js("click('[data-tab-actions]')");
        await wait("find('.ui-menu .ui-menu-item') && !find('.ui-popover')");
        await key("Escape");
        await js(`(() => {
            const calendar = nav.openDestination("calendar");
            tabsApi.setViewParams(calendar.id, {...calendar.view.params, conditions: [
                {field: {kind:"attribute", id:"independent"}, operator:"equals", values:[false]}
            ]});
        })()`);
        await wait("find('[data-table-filter-chip]', pane())?.textContent.includes('独立保留：否')");
        await js("find('[data-table-filters]', pane()).click()");
        await wait("find('[data-filter-row]')");
        assert.equal(await js("get('[data-filter-row]').querySelectorAll('.ui-select').length"), 2);
        await shot("10-calendar-boolean-filter");
        await key("Escape");
        console.log("Saved views, Boolean condition and nested/exclusive popovers");

        await js("void nav.openDestination('help')");
        await wait("all('.chapter-link').some(btn => btn.textContent.trim() === '视图')");
        await js("all('.chapter-link').find(btn => btn.textContent.trim() === '视图').click()");
        await shot("08-views-help");
        await js("nav.openPage(f.page)");
        await wait("edit()?.isContentEditable");
        await mouse("[data-block-id='" + fixture.body + "'] [data-body]", 0, "right");
        await wait("find('.ui-menu-group')");
        assert.equal(await js("get('.ui-menu-group').tabIndex"), -1);
        assert.equal(await js("getComputedStyle(get('.ui-menu-separator')).marginBlockStart"), "4px");
        await shot("07-menu-groups");
        console.log("Help and noninteractive menu headings");
        await key("Escape");
        await checkVisualCorrections({ js, wait, shot, mouse, key });
        assert.equal(windowScale().titleHeight, 40);
        await js("window.api.settings.update({ appearance: { zoom: 130 } })");
        assert.equal(windowScale().titleHeight, 52);
        await js("window.api.settings.update({ appearance: { zoom: 100 } })");
        const tags = [{ id: "rag-retrievers", name: "检索器" }, { id: "rag-evaluation", name: "评测" }];
        const attributes = attributeServices(), definition = attributes.definition("tags");
        assert.equal(attributes.applyDefinition("tags", { ...definition, metadata: { ...definition.metadata, options: tags } }), null);
        attributes.write(fixture.other, { tags: [tags[0].id] });
        attributes.write(fixture.page, { tags: tags.map(tag => tag.id) });
        const { query, columns } = defaultTable("library");
        const viewId = await js<string>(`(async () => {
            const { navigationState } = await import('/components/Tab/persistence.svelte.ts');
            const { shell } = await import('/components/layout/shell.svelte.ts');
            navigationState.expandedGroups = [];
            shell.collapsed = false;
            const view = await window.api.workspace.createSavedView(${JSON.stringify({ name: "RAG 文献视图", source: "library", query, columns })});
            await window.api.workspace.pinSavedView(view.id, true);
            return view.id;
        })()`);
        const groupKeys = ["pinned", "tag:rag-retrievers", "tag:rag-evaluation", "untagged", "independent"];
        const sidebarGroups = "all('.left-panel [data-panel-node=group]')";
        const sidebarRows = "all('.left-panel .ui-row-title').map(row => row.textContent)";
        const groupHeader = (key: string): string => `.left-panel [data-panel-key='${key}']`;
        const filter = (...values: string[]): Promise<void> => js(`(() => {
            const input = get('.left-panel input');
            for (const value of ${JSON.stringify(values)}) {
                input.value = value;
                input.dispatchEvent(new Event('input', { bubbles: true }));
            }
        })()`);
        const expectGroups = (keys: string[]): Promise<void> => wait(`JSON.stringify(${sidebarGroups}.map(header => header.dataset.panelKey)) === ${JSON.stringify(JSON.stringify(keys))}`);
        await expectGroups(groupKeys);
        assert.deepEqual(await js(sidebarRows), []);
        await filter("参考");
        await expectGroups(["tag:rag-retrievers", "independent"]);
        assert.deepEqual(await js(sidebarRows), ["参考页面", "参考页面"]);
        await mouse(groupHeader("tag:rag-retrievers"));
        await wait(`${sidebarRows}.length === 1`);
        await filter("无匹配");
        await expectGroups([]);
        await filter("参考页");
        await expectGroups(["tag:rag-retrievers", "independent"]);
        assert.deepEqual(await js(sidebarRows), ["参考页面"]);
        await filter("");
        await expectGroups(groupKeys);
        assert.deepEqual(await js(sidebarRows), []);

        const stale = Promise.withResolvers<void>();
        let requests = 0;
        sidebarListGate = () => {
            requests++;
            return requests <= groupKeys.length ? stale.promise : Promise.resolve();
        };
        try {
            await filter("参", "参考", "参考页面");
            const deadline = Date.now() + 12000;
            while (requests < groupKeys.length && Date.now() < deadline) await pause(25);
            assert.equal(requests, groupKeys.length);
            assert.equal(await js("find('.left-panel .empty')?.textContent"), undefined);
            await filter("不存在的词");
            await wait("find('.left-panel .empty')?.textContent === '没有匹配的页面'");
            await expectGroups([]);
            stale.resolve();
            await pause(100);
            await expectGroups([]);
            assert.equal(await js("find('.left-panel .empty')?.textContent"), "没有匹配的页面");
            assert.equal(requests, groupKeys.length * 2);
        }
        finally {
            sidebarListGate = undefined;
            stale.resolve();
        }

        await filter("rag 文献");
        await expectGroups(["pinned"]);
        assert.deepEqual(await js(sidebarRows), ["RAG 文献视图"]);
        await filter("");
        await expectGroups(groupKeys);
        await mouse(groupHeader("tag:rag-retrievers"));
        await wait(`${sidebarRows}.includes('参考页面')`);
        await filter("参考");
        await expectGroups(["tag:rag-retrievers", "independent"]);
        assert.deepEqual(await js(sidebarRows), ["参考页面", "参考页面"]);
        await filter("");
        await expectGroups(groupKeys);
        await wait(`${sidebarRows}.includes('参考页面') && ${sidebarRows}.includes('项目笔记')`);
        assert.deepEqual(await js(`${sidebarGroups}.filter(header => header.classList.contains('expanded')).map(header => header.dataset.panelKey)`), ["tag:rag-retrievers"]);
        await js(`window.api.workspace.deleteSavedView(${JSON.stringify(viewId)})`);
        attributes.write(fixture.other, { tags: [] });
        attributes.write(fixture.page, { tags: [] });
        console.log("Sidebar filtering expands matching groups, preserves saved expansion and ignores stale results");

        await shellDensity();
        await js("window.api.settings.update({ appearance: { theme: 'light', motion: true } })");
        await seedIconViews(fixture.paper);
        seedIconAudit(fixture.page);
        await checkAddBlockBelow({ js, wait }, root);
        await checkCommandIcons({ js, wait, shot, mouse, key, insert }, getInfo().id);
        await checkSyncedEdits({ js, wait, insert }, root);
        await checkPaperPDF({ js, wait });
        await checkTestFindings({ js, wait }, root);
        await js("nav.openPage(f.page)");
        await wait("edit()?.isContentEditable && body()");
        const target = await js<string>("tab().id");
        await js("nav.openPage(f.page, { duplicate: true })");
        await wait("tab().id !== " + JSON.stringify(target) + " && edit()?.isContentEditable");
        const duplicate = await js<string>("tab().id");
        saveMode = "fail";
        const input = async (id: string, value: string): Promise<void> => {
            await js(`(async () => {
                const { mountedSession } = await import('/components/Knowledge/pageSessions.ts');
                mountedSession(${JSON.stringify(id)}, f.page).attr('priority', ${JSON.stringify(value)});
            })()`);
        };
        await input(target, "high");
        await input(duplicate, "low");
        const trailing = await js<string>("nav.openDestination('settings').id");
        const batch = JSON.stringify([target, trailing]);
        await js(`void tabsApi.closeTabs(${batch})`);
        await wait("all('.ui-dialog button').some(b => b.textContent.trim() === '放弃并关闭标签页')");
        assert.deepEqual(await js("all('.ui-dialog li').map(e => e.textContent)"), ["项目笔记"]);
        const copyDir = join(root, "unsaved");
        mkdirSync(copyDir);
        const choose = dialog.showOpenDialog;
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [copyDir] });
        try {
            await js("all('.ui-dialog button').find(b => b.textContent.includes('保存副本')).click()");
            await wait("find('.ui-dialog')?.innerText.includes('副本保存位置')");
        }
        finally {
            dialog.showOpenDialog = choose;
        }
        await key("Escape");
        await wait("!all('.ui-dialog button').some(b => b.textContent.trim() === '放弃并关闭标签页')");
        assert.ok(await js(`group().tabs.some(t => t.id === ${JSON.stringify(trailing)})`));
        await js(`void tabsApi.closeTabs(${batch})`);
        await wait("all('.ui-dialog button').some(b => b.textContent.trim() === '放弃并关闭标签页')");
        await js("all('.ui-dialog button').find(b => b.textContent.trim() === '放弃并关闭标签页').click()");
        await wait(`group().tabs.every(t => !${batch}.includes(t.id))`);
        assert.equal(await js(`import('/components/Knowledge/pageSessions.ts').then(m =>
            m.unsavedPages(${JSON.stringify(duplicate)})[0]?.batches.at(-1)?.attributes?.priority)`), "low");
        assert.notEqual(knowledgeServices().get(fixture.page).attributes.priority, "high");
        saveMode = "normal";
        await js(`void tabsApi.removeTab(${JSON.stringify(duplicate)})`);
        await wait(`group().tabs.every(t => t.id !== ${JSON.stringify(duplicate)})`);
        console.log("Failed tab close keeps duplicate edits and stops a batch on Escape");
    }
    finally {
        win.destroy();
        startup.close();
    }
}

app.whenReady().then(run).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
});