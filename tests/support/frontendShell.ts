import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { type BrowserWindow } from "electron";
import { windowScale } from "../../main/settings/effects";
import { minWindowWidth } from "../../shared/settings/defaults";
import { type Probe } from "./frontendVisual";

const titlebar = ".workspace-titlebar";
const activity = ".activity";
const sidebar = ".left-panel";
const tabs = ".group-header.focused";
const firstMenu = ".menubar .menu-trigger";
const openMenu = ".ui-menu[data-menubar-content]";
const menuItem = `${openMenu} [data-command="importPDF"]`;
const group = (key: string): string => `.group-name[data-panel-key="${key}"]`;
const back = `${titlebar} button:has([data-icon="arrow-left"])`;
const activityButton = `${activity} button:has([data-icon="rss"])`;
const libraryButton = `${activity} button:has([data-icon="library"])`;
const inactiveTab = `${tabs} .tab:not(.active)`;
const editorRow = ".tiptap .library-grid .library-row";

export async function checkShellDensity(win: BrowserWindow, { js, wait, mouse, key }: Probe, output?: string): Promise<void> {
    const wc = win.webContents;
    const [width, height] = win.getContentSize();
    await wc.debugger.sendCommand("DOM.enable");
    await wc.debugger.sendCommand("CSS.enable");
    const resize = (width: number, viewportHeight = height): Promise<unknown> => {
        win.setContentSize(width, viewportHeight);
        return wc.debugger.sendCommand("Emulation.setDeviceMetricsOverride", {
            width, height: viewportHeight, deviceScaleFactor: 1, mobile: false
        });
    };
    const frame = (): Promise<void> => js("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))");
    const css = (selector: string): Promise<{ color: string; image: string }> => js(`(() => {
        const style = getComputedStyle(get(${JSON.stringify(selector)}));
        return { color: style.backgroundColor, image: style.backgroundImage };
    })()`);
    const color = (token: string): Promise<string> => js(`(() => {
        const sample = document.createElement('span');
        sample.style.backgroundColor = ${JSON.stringify(`var(${token})`)};
        document.body.append(sample);
        const value = getComputedStyle(sample).backgroundColor;
        sample.remove();
        return value;
    })()`);
    async function hover(selectors: string[], action: () => Promise<void>): Promise<void> {
        const { root } = await wc.debugger.sendCommand("DOM.getDocument");
        const nodes: number[] = [];
        for (const selector of selectors) {
            const { nodeId } = await wc.debugger.sendCommand("DOM.querySelector", { nodeId: root.nodeId, selector });
            assert.ok(nodeId, selector);
            await wc.debugger.sendCommand("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["hover"] });
            nodes.push(nodeId);
        }
        try {
            await frame();
            await action();
        }
        finally {
            for (const nodeId of nodes) await wc.debugger.sendCommand("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: [] });
        }
    }
    async function checkHover(selector: string, base: string, token: string, theme: string, ancestor?: string): Promise<void> {
        await wait(`find(${JSON.stringify(selector)})`);
        assert.equal((await css(base)).color, await color(token), base);
        const normal = await css(selector);
        await hover(ancestor ? [ancestor, selector] : [selector], async () => {
            const highlighted = await css(selector);
            assert.notDeepEqual(highlighted, normal, `${theme} ${selector}`);
            assert.equal(highlighted.color, await color("--ui-hover"), selector);
        });
    }
    async function capture(theme: string, name: string, selector: string, include?: string): Promise<void> {
        if (!output) return;
        await frame();
        const clip = await js<Electron.Rectangle>(`(() => {
            const box = get(${JSON.stringify(selector)}).getBoundingClientRect();
            const more = ${include ? `get(${JSON.stringify(include)}).getBoundingClientRect()` : "box"};
            const x = Math.floor(Math.min(box.left, more.left)), y = Math.floor(Math.min(box.top, more.top));
            return { x, y, width: Math.ceil(Math.max(box.right, more.right)) - x, height: Math.ceil(Math.max(box.bottom, more.bottom)) - y };
        })()`);
        const { data } = await wc.debugger.sendCommand("Page.captureScreenshot", {
            format: "png", clip: { ...clip, scale: 1 }
        });
        writeFileSync(join(output, `${theme}-${name}.png`), Buffer.from(data, "base64"));
    }
    async function checkTitlebar(gap: number, padding: number): Promise<void> {
        const metrics = await js(`(() => {
            const header = get(${JSON.stringify(titlebar)}), nav = get('.navigation-tools');
            const menu = find('.menubar'), search = get('.search-launcher');
            const boxes = all('button', header).map(el => el.getBoundingClientRect());
            const bar = header.getBoundingClientRect(), next = (menu ?? search).getBoundingClientRect();
            const spacing = el => parseFloat(getComputedStyle(el).columnGap);
            const searchBox = search.getBoundingClientRect();
            const status = header.querySelector('.shortcut-status').getBoundingClientRect();
            return { height: bar.height, top: [...new Set(boxes.map(box => box.top - bar.top))],
                bottom: [...new Set(boxes.map(box => bar.bottom - box.bottom))],
                navGap: spacing(nav), menuGap: menu ? spacing(menu) : 0,
                navToNext: next.left - nav.getBoundingClientRect().right,
                menuToSearch: menu ? searchBox.left - next.right : null,
                menuPadding: menu ? parseFloat(getComputedStyle(get('.menu-trigger')).paddingInlineStart) : null,
                fits: searchBox.width > 0 && searchBox.width <= 600 &&
                    searchBox.right + ${gap} === status.left && document.documentElement.scrollWidth === innerWidth };
        })()`);
        const menu = process.platform !== "darwin";
        assert.deepEqual(metrics, { height: 40, top: [6], bottom: [6], navGap: 4, menuGap: 0, navToNext: gap,
            menuToSearch: menu ? gap : null, menuPadding: menu ? padding : null, fits: true });
    }
    async function checkActivity(): Promise<void> {
        const sizes = await js(`(() => {
            const bar = get('.activity').getBoundingClientRect();
            const buttons = all('.activity > button');
            return buttons.map((button, i) => {
                const b = button.getBoundingClientRect(), icon = button.querySelector('[data-icon]').getBoundingClientRect();
                const style = getComputedStyle(button);
                const previous = buttons[i - 1]?.getBoundingClientRect();
                return [b.width, b.height, icon.width, icon.height, style.borderRadius, style.outlineOffset,
                    previous ? b.top - previous.bottom : b.top - bar.top, bar.bottom - b.bottom];
            });
        })()`);
        assert.ok(Array.isArray(sizes) && sizes.length === 9);
        for (const [i, size] of sizes.entries()) {
            assert.deepEqual(size.slice(0, 6), [40, 40, 22, 22, "4px", "-1px"]);
            if (i === 5) assert.ok(size[6] >= 4, "The bottom group stays against the lower edge");
            else assert.equal(size[6], 4);
        }
        assert.equal(sizes.at(-1)?.[7], 4);
    }
    async function checkGroupBorders(): Promise<void> {
        const borders = await js(`(() => {
            const heads = all('.groups .group-name');
            const line = head => getComputedStyle(head);
            const expanded = heads.filter(head => head.nextElementSibling?.matches('.panel-rows'));
            const folded = heads.filter(head => !expanded.includes(head));
            return { expanded: expanded.map(head => [line(head).borderTopWidth, line(head).borderBottomWidth]),
                folded: folded.map(head => [line(head).borderTopWidth, line(head).borderBottomWidth]),
                joined: folded[0].getBoundingClientRect().bottom === folded[1].getBoundingClientRect().top,
                divider: heads.every(head => line(head).borderTopColor === line(expanded[0]).borderBottomColor) };
        })()`);
        assert.deepEqual(borders, { expanded: [["1px", "1px"], ["1px", "1px"]],
            folded: [["1px", "0px"], ["1px", "0px"], ["1px", "0px"]], joined: true, divider: true });
        const selector = group("pinned");
        const normal = await css(selector);
        await hover([selector], async () => {
            const highlighted = await css(selector);
            assert.equal(highlighted.color, normal.color);
            assert.equal(highlighted.image, `linear-gradient(${await color("--ui-hover")}, ${await color("--ui-hover")})`);
        });

        await js("window.api.settings.update({ appearance: { motion: true } })");
        await wait("document.documentElement.dataset.motion === 'on'");
        const opening = await js(`(async () => {
            const head = get('${group("independent")}');
            const folded = getComputedStyle(head).borderBottomColor;
            head.click();
            await new Promise(resolve => requestAnimationFrame(resolve));
            const style = getComputedStyle(head);
            const firstFrame = { width: style.borderBottomWidth, color: style.borderBottomColor, folded,
                transitions: head.getAnimations().map(animation => animation.transitionProperty).filter(Boolean) };
            head.click();
            return firstFrame;
        })()`);
        await js("window.api.settings.update({ appearance: { motion: false } })");
        await wait("document.documentElement.dataset.motion === 'off'");
        const divider = await color("--ui-divider");
        assert.deepEqual(opening, { width: "1px", color: divider, folded: divider, transitions: [] });
    }

    await js(`(async () => {
        const { navigationState } = await import('/components/Tab/persistence.svelte.ts');
        const { shell } = await import('/components/layout/shell.svelte.ts');
        navigationState.expandedGroups = ['pinned', 'tag:shell-reading'];
        shell.collapsed = false;
        shell.noticesOpen = false;
        shell.operationsOpen = false;
        shell.search = false;
        await window.api.settings.update({ appearance: { motion: false } });
    })()`);
    await wait("all('.groups .group-name').length === 5 && find('.groups .ui-row')");
    for (const theme of ["light", "dark"]) {
        await js(`window.api.settings.update({ appearance: { theme: '${theme}' } })`);
        await wait(`document.documentElement.dataset.theme === '${theme}'`);
        await js("void nav.openDestination('library')");
        await wait("find('.library-content .library-row', pane())");
        if (!output) {
            await checkTitlebar(16, 8);
            await checkActivity();
            assert.equal((await css(libraryButton)).color, await color("--ui-active-surface"));
            await checkHover(activityButton, activity, "--ui-surface-frame", theme);
            await checkHover(back, titlebar, "--ui-surface-frame", theme);
        }
        await hover([activityButton], () => capture(theme, "activity", activity));
        await js("void nav.openPage(f.page)");
        const pinnedRow = `.groups section:has(${group("pinned")}) .ui-row`;
        const readingRow = `.groups section:has(${group("tag:shell-reading")}) .ui-row`;
        await wait(`edit()?.isContentEditable && find('${pinnedRow}[data-selected]') && find('${readingRow}')`);
        if (!output) {
            await checkHover(readingRow, sidebar, "--ui-surface-panel", theme);
            const tabTitle = `${inactiveTab} .tab-trigger`;
            const tabBackground = await css(tabTitle);
            await hover([inactiveTab, tabTitle], async () => {
                assert.deepEqual(await css(tabTitle), tabBackground, theme);
                assert.equal(await js(`getComputedStyle(get('${inactiveTab} .close-tab')).opacity`), "1");
            });
            await checkHover(editorRow, ".tiptap .library-grid", "--ui-surface-window", theme);
            await checkGroupBorders();
        }
        const sidebarHeaders = `${sidebar} header`;
        const lastGroup = group("independent");
        await hover([readingRow, `${readingRow} .ui-row-main`], () => capture(theme, "sidebar-row", sidebarHeaders, lastGroup));
        await hover([group("pinned")], () => capture(theme, "sidebar-group", sidebarHeaders, lastGroup));
        await hover([inactiveTab, `${inactiveTab} .tab-trigger`], () => capture(theme, "tabs", tabs));
        if (process.platform !== "darwin") {
            await mouse(firstMenu);
            await wait(`find('${menuItem}')`);
            await frame();
            await capture(theme, "titlebar-menu", titlebar, openMenu);
            if (output) {
                const target = await js<{ x: number; y: number }>(`point('${menuItem}')`);
                await wc.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mouseMoved", ...target });
                await wait(`get('${menuItem}').hasAttribute('data-highlighted')`);
                await capture(theme, "menu-highlight", openMenu);
            }
            else {
                await js(`get('${menuItem}').removeAttribute('data-highlighted')`);
                const normal = await css(menuItem);
                await js(`get('${menuItem}').setAttribute('data-highlighted', '')`);
                assert.notDeepEqual(await css(menuItem), normal, theme);
                assert.equal((await css(menuItem)).color, await color("--ui-hover"));
            }
            await key("Escape");
            await wait(`!find('${openMenu}')`);
            await js("document.activeElement?.blur()");
        }
        await resize(680);
        await frame();
        if (!output) await checkTitlebar(8, 4);
        await hover([back], () => capture(theme, "titlebar-narrow", titlebar));
        if (!output) {
            await resize(minWindowWidth, windowScale().minHeight);
            await frame();
            await checkTitlebar(8, 4);
            await checkActivity();
        }
        await resize(width);
        await frame();
    }
    console.log(output ? "Shell screenshots captured in both themes" : "Shell density, group dividers and hover overlays verified in both themes");
}