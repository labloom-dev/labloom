type Probe = {
    js: <T>(code: string) => Promise<T>;
    wait: (test: string) => Promise<void>;
    shot: (name: string) => Promise<void>;
    mouse: (selector: string, modifiers?: number, button?: string) => Promise<void>;
    key: (key: string, modifiers?: number) => Promise<void>;
};

export async function captureVisual({ js, wait, shot, mouse, key }: Probe): Promise<void> {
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
    for (const theme of ["light", "dark"]) {
        await js(`window.api.settings.update({appearance:{language:"zh-CN",theme:"${theme}"}})`);
        await wait(`document.documentElement.dataset.theme === "${theme}"`);
        const capture = async (name: string): Promise<void> => {
            await sleep();
            await shot(`visual/${theme}-${name}`);
        };
        await js("nav.openPage(f.page)");
        await wait("edit()?.isContentEditable && body()");
        await capture("shell-editor");
        await mouse(".menubar .menu-trigger");
        await wait("find('.ui-menu-group')");
        await capture("title-menu");
        await key("Escape");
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
        }
        await js("void nav.openDestination('library')");
        await wait("pane() && find('.view-picker', pane())");
        await js("click('.view-picker')");
        await wait("find('.ui-popover .actions')");
        await capture("saved-views");
        await js("all('.ui-popover .actions button').find(btn => btn.textContent.includes('保存视图')).click()");
        await wait("find('.ui-dialog .name-form')");
        await capture("dialog");
        await key("Escape");
        const view = await js<{ id: string }>(`window.api.workspace.createSavedView({name:"视觉检查", source:"library",
            columns:[{id:"title"}], query:{conditions:[],sort:[]}})`);
        await js("click('.view-picker')");
        await wait("find('.ui-popover .choices')?.innerText.includes('视觉检查')");
        await js("all('.choices button').find(btn => btn.textContent.includes('视觉检查')).click()");
        await wait("all('.view-picker').some(el => el.textContent.includes('视觉检查'))");
        await js("click('.view-picker')");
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