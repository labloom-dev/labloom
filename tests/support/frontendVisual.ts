import assert from "node:assert/strict";
import { BrowserWindow } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Probe = {
    js: <T>(code: string) => Promise<T>;
    wait: (test: string) => Promise<void>;
    shot: (name: string) => Promise<void>;
    mouse: (selector: string, modifiers?: number, button?: string) => Promise<void>;
    key: (key: string, modifiers?: number) => Promise<void>;
};

export async function checkButtonStates(output?: string): Promise<void> {
    const width = 720, height = 352;
    const win = new BrowserWindow({ width, height, show: false, useContentSize: true,
        webPreferences: { offscreen: true, backgroundThrottling: false, sandbox: true } });
    try {
        for (const theme of ["light", "dark"]) {
            const url = new URL("preview/components/index.html", process.env.LABLOOM_BENCH_URL);
            url.searchParams.set("sample", "button-states");
            url.searchParams.set("theme", theme);
            url.searchParams.set("motion", "off");
            await win.loadURL(url.toString());
            const samples: { name: string; normal: string[]; disabled: string[]; opacity: string; cursor: string }[] = await win.webContents.executeJavaScript(`(async () => {
                await document.fonts.load("16px codicon");
                await document.fonts.ready;
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const geometry = button => {
                    const css = getComputedStyle(button), box = button.getBoundingClientRect();
                    return [css.borderWidth, css.borderColor, css.backgroundColor, css.borderRadius, css.boxShadow, box.width, box.height];
                };
                return [...document.querySelectorAll(".button-pairs tbody tr")].map(row => {
                    const [normal, disabled] = row.querySelectorAll("button");
                    return { name: row.querySelector("th").textContent, normal: geometry(normal), disabled: geometry(disabled),
                        opacity: getComputedStyle(disabled).opacity, cursor: getComputedStyle(disabled).cursor };
                });
            })()`);
            assert.equal(samples.length, 5);
            for (const sample of samples) {
                assert.deepEqual(sample.disabled, sample.normal, theme + ": " + sample.name);
                assert.equal(sample.opacity, "0.4", theme + ": " + sample.name);
                assert.equal(sample.cursor, "default", theme + ": " + sample.name);
            }
            if (output) {
                mkdirSync(join(output, "visual"), { recursive: true });
                const frame = await win.webContents.capturePage({ x: 0, y: 0, width, height });
                writeFileSync(join(output, "visual", theme + "-button-states.png"), frame.toPNG());
            }
        }
        console.log("Button variants preserve geometry, borders and backgrounds when disabled in both themes");
    }
    finally {
        win.destroy();
    }
}

async function contrast(js: Probe["js"], theme: string): Promise<void> {
    const ratios = await js<Record<string, number>>(`(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        const sample = document.createElement("span");
        document.body.append(sample);
        const rgb = (token, background, opacity = 1) => {
            context.clearRect(0, 0, 1, 1);
            if (background) {
                context.fillStyle = "rgb(" + background.join(",") + ")";
                context.fillRect(0, 0, 1, 1);
            }
            sample.style.color = "var(" + token + ")";
            context.fillStyle = getComputedStyle(sample).color;
            context.globalAlpha = opacity;
            context.fillRect(0, 0, 1, 1);
            context.globalAlpha = 1;
            return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const linear = value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        const luminance = ([r,g,b]) => 0.2126 * linear(r / 255) + 0.7152 * linear(g / 255) + 0.0722 * linear(b / 255);
        const ratio = (first, second) => {
            const a = luminance(first), b = luminance(second);
            return (Math.max(a,b) + 0.05) / (Math.min(a,b) + 0.05);
        };
        const backgrounds = ["frame","panel","tabs","window","popup"].map(layer => rgb("--ui-surface-" + layer));
        const minimum = check => Math.min(...backgrounds.map(check));
        const result = {
            body: minimum(background => ratio(rgb("--ui-text"), background)),
            secondary: minimum(background => ratio(rgb("--ui-text-secondary"), background)),
            active: minimum(background => ratio(rgb("--ui-active-text"), rgb("--ui-active-surface", background))),
            disabled: minimum(background => ratio(rgb("--ui-text", background, 0.4), background))
        };
        sample.remove();
        return result;
    })()`);
    assert.ok(ratios.body >= 4.5 && ratios.secondary >= 4.5 && ratios.active >= 4.5, theme + ": " + JSON.stringify(ratios));
    console.log("WCAG", theme, JSON.stringify(ratios));
}

export async function captureVisual({ js, wait, shot, mouse, key }: Probe, narrow: boolean): Promise<void> {
    const sleep = (ms = 250): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    const views = [
        ["table", "nav.openDestination('library')", ".library-grid"],
        ["board", "nav.openViewBlock(f.page, f.views[1])", ".board"],
        ["calendar", "nav.openDestination('calendar')", ".calendar"],
        ["papers", "nav.openDestination('papers')", ".library-grid"],
        ["reader", "nav.openPage(f.paper)", ".pdfViewer .page[data-loaded]"],
        ["feed", "nav.openDestination('feed')", ".feed-view,.feed-sources,.feed"],
        ["overview", "nav.openDestination('overview')", ".overview"],
        ["settings", "nav.openDestination('settings')", ".settings"],
        ["trash", "nav.openDestination('trash')", ".library-grid"]
    ] as const;
    for (const theme of narrow ? ["light"] : ["light", "dark"]) {
        await js(`window.api.settings.update({appearance:{language:"zh-CN",theme:"${theme}"}})`);
        await wait(`document.documentElement.dataset.theme === "${theme}"`);
        await contrast(js, theme);
        const capture = async (name: string): Promise<void> => {
            await sleep();
            assert.equal(await js("document.documentElement.scrollWidth <= innerWidth"), true, theme + ": " + name);
            await shot(`visual/${narrow ? "narrow/" : ""}${theme}-${name}`);
        };
        const captureMenu = async (name: string, selector: string, button = "left"): Promise<void> => {
            if (button === "right") {
                await js(`(() => {
                    const target = get(${JSON.stringify(selector)});
                    const { x, y } = point(${JSON.stringify(selector)});
                    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
                })()`);
            }
            else if (selector.includes(".menubar") || selector === "[data-view-options]") await mouse(selector);
            else {
                await wait(`find(${JSON.stringify(selector)}) && !get(${JSON.stringify(selector)}).disabled`);
                await js(`get(${JSON.stringify(selector)}).focus()`);
                await key("Enter");
            }
            try {
                await wait("find('.ui-menu .ui-menu-item')");
            }
            catch (error) {
                throw Error("Could not open " + name + " menu in " + theme, { cause: error });
            }
            await capture("menus-" + name);
            console.log("Menu screenshot", theme, name);
            await key("Escape");
            await wait("!find('.ui-menu')");
        };
        await js("nav.openPage(f.page)");
        await wait("edit()?.isContentEditable && body()");
        await capture("shell-editor");
        await mouse(".menubar .menu-trigger");
        await wait("find('.ui-menu-group')");
        await capture("title-menu");
        await key("Escape");
        await wait("!find('.ui-menu')");
        if (!narrow) {
            for (const [index, menu] of ["file", "edit", "format", "view", "go", "help"].entries()) {
                await captureMenu("title-" + menu, ".menubar .menu-trigger:nth-child(" + (index + 1) + ")");
            }
        }
        await mouse("[data-block-id='"+ await js<string>("f.body") + "'] [data-body]", 0, "right");
        await wait("all('.ui-menu-group').some(el => el.textContent === '剪贴板')");
        await capture("editor-menu");
        await key("Escape");
        for (const [name, open, ready] of views) {
            await js(`void (${open})`);
            try {
                await wait(`pane() && find(${JSON.stringify(ready)}, pane())`);
            }
            catch (error) {
                console.error("Visual check did not reach expected state", name, theme, error);
            }
            await capture(name);
            if (name === "board") {
                await wait("find('.board-card', pane()) && find('.library aside', pane())");
                await capture("board-properties");
                if (!narrow) {
                    await captureMenu("view-options", "[data-view-options]");
                    await captureMenu("board-card", ".board-card", "right");
                }
            }
            if (name === "trash") await capture("active-destination");
            if (narrow) continue;
            if (name === "table") {
                await wait("find('.library-row', pane())");
                await captureMenu("table-row", ".library-row", "right");
                await captureMenu("sidebar-page", "[data-panel-node=page]", "right");
                await captureMenu("import-options", ".import-actions button:has([data-icon=chevron-down])");
            }
            if (name === "papers") {
                await wait("find('.library-row[data-kind=paper]', pane())");
                await captureMenu("paper-row", ".library-row[data-kind=paper]", "right");
            }
            if (name === "calendar") {
                await wait("find('[data-calendar-page]', pane())");
                await captureMenu("calendar-item", ".calendar [data-calendar-page].month", "right");
            }
            if (name === "reader") {
                await wait("find('[data-paper-options]', pane())");
                await captureMenu("reader-paper", "[data-paper-options]");
                await js("tabsApi.setViewParams(tab().id, { ...tab().view.params, paperSidebar: 'annotations' })");
                await wait("find('.annotation-row', pane())");
                await captureMenu("annotation", ".annotation-row", "right");
                await js("tabsApi.setViewParams(tab().id, { ...tab().view.params, paperSidebar: 'info' })");
            }
            if (name === "feed") {
                await wait("find('.feed-sources [data-scope]', pane()) && find('.list-pane .virtual-row', pane())");
                await captureMenu("feed-sources", ".feed-sources .source-row:nth-child(3) button", "right");
                await captureMenu("feed-item", ".list-pane .virtual-row", "right");
            }
        }
        await js("void nav.openDestination('library')");
        await wait("pane() && find('.view-picker', pane())");
        await js("get('.view-picker').focus(); click('.view-picker')");
        await wait("find('.ui-popover .actions')");
        await capture("saved-views");
        await js("all('.ui-popover .actions button').find(btn => btn.textContent.includes('保存视图')).click()");
        await wait("find('.ui-dialog .name-form')");
        await capture("dialog");
        await key("Escape");
        const view = await js<{ id: string }>(`window.api.workspace.createSavedView({name:"视觉检查", source:"library",
            columns:[{id:"title"}], query:{conditions:[],sort:[]}})`);
        await js("get('.view-picker').focus(); click('.view-picker')");
        await wait("find('.ui-popover .choices')?.innerText.includes('视觉检查')");
        await js("all('.choices button').find(btn => btn.textContent.includes('视觉检查')).click()");
        await wait("all('.view-picker').some(el => el.textContent.includes('视觉检查'))");
        await js("get('.view-picker').focus(); click('.view-picker')");
        await wait("all('.ui-popover .actions button').some(btn => btn.textContent.includes('删除'))");
        await js("all('.ui-popover .actions button').find(btn => btn.textContent.includes('删除')).click()");
        await wait("find('.ui-dialog .ui-dialog-body')");
        await capture("confirm");
        await key("Escape");
        await js(`window.api.workspace.deleteSavedView(${JSON.stringify(view.id)})`);
        await wait("find('.view-picker', pane())?.textContent.includes('视图：全部')");
        await js("click('[data-table-filters]')");
        await wait("find('.filter-list')");
        await js("get('.filter-list > button').click()");
        await wait("find('[data-filter-row]')");
        await capture("filters");
        await key("Escape");
        await js("nav.openPage(f.page)");
        await wait("edit()?.isContentEditable && body()");
        await mouse("[data-block-id='"+ await js<string>("f.body") + "'] [data-body]");
        await js("runCommand('blockMenu')");
        await wait("all('.ui-menu-group').some(el => el.textContent === '块操作')");
        await capture("block-menu");
        await key("Escape");
        await wait("!find('.ui-menu')");
        await mouse(".group-header.focused .tab.active", 0, "right");
        await wait("all('.ui-menu-group').some(el => el.textContent === '标签组')");
        await capture("tab-menu");
        await key("Escape");
        await wait("!find('.ui-menu')");
        console.log("Visual screenshots captured", theme);
    }
}

export async function checkVisualCorrections({ js, wait, mouse, key }: Probe): Promise<void> {
    await js("void nav.openDestination('library')");
    await wait("find('.library-content', pane()) && find('.activity button:has([data-icon=library])')");
    await wait(`(() => {
        const active = getComputedStyle(get(".activity button:has([data-icon=library])"));
        const inactive = getComputedStyle(get(".activity button:has([data-icon=rss])"));
        return active.color !== inactive.color && active.backgroundColor !== inactive.backgroundColor;
    })()`);
    const activity = await js<{ borders: string; line: string; emphasized: boolean }>(`(() => {
        const active = get(".activity button:has([data-icon=library])");
        const control = get(".activity button:has([data-icon=rss])");
        const css = getComputedStyle(active), inactive = getComputedStyle(control);
        return { borders: css.borderWidth, line: getComputedStyle(active, "::before").content,
            emphasized: css.backgroundColor !== inactive.backgroundColor && css.color !== inactive.color };
    })()`);
    assert.deepEqual(activity, { borders: "0px", line: "none", emphasized: true });

    async function properties(view: string): Promise<void> {
        await wait("find('.library-content " + view + "', pane()) && find('.library-body > aside', pane()) && find('.library-content .condition-strip .total', pane())");
        const geometry = await js(`(() => {
            const view = find(".library", pane()), toolbar = view.querySelector(".library-toolbar");
            const content = view.querySelector(".library-content"), aside = view.querySelector(".library-body > aside");
            const rect = element => element.getBoundingClientRect();
            const left = getComputedStyle(content), right = getComputedStyle(aside);
            return { sameBackground: left.backgroundColor === right.backgroundColor, border: right.borderInlineStartWidth,
                solid: right.borderInlineStartStyle, alignTop: rect(aside).top === rect(content).top && rect(aside).top === rect(toolbar).bottom,
                alignBottom: rect(aside).bottom === rect(content).bottom && rect(aside).bottom === rect(view).bottom,
                countOnLeft: !!content.querySelector(".condition-strip .total") };
        })()`);
        assert.deepEqual(geometry, { sameBackground: true, border: "1px", solid: "solid", alignTop: true, alignBottom: true, countOnLeft: true }, view);
    }
    await properties(".library-grid");

    const toolbarIcon = await js<string>("find('[data-table-create] [data-icon]', pane()).dataset.icon");
    await mouse(".menubar .menu-trigger");
    await wait("find('.ui-menu-item[data-command=newPage] .ui-menu-leading [data-icon]')");
    assert.equal(await js("get('.ui-menu-item[data-command=newPage] .ui-menu-leading [data-icon]').dataset.icon"), toolbarIcon);
    await key("Escape");
    await wait("!find('.ui-menu')");
    await js("runCommand('commandPalette')");
    await wait("find('.quick-open input')");
    await js(`(() => {
        const input = get(".quick-open input");
        input.value = ">新建";
        input.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await wait("find('.quick-open [data-result=newPage] [data-icon]')");
    assert.equal(await js("get('.quick-open [data-result=newPage] [data-icon]').dataset.icon"), toolbarIcon);
    await key("Escape");

    await js("void nav.openViewBlock(f.page, f.views[1])");
    await properties(".board");
    console.log("Activity emphasis, table and board property separation, and shared menu, toolbar and palette icon");
}