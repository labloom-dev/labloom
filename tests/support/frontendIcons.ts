import assert from "node:assert/strict";
import { commandIds, commandMenus } from "../../shared/content/commands";
import { actionIcons, commandIcon } from "../../renderer/components/utils/commandIcons";
import { type Probe } from "./frontendVisual";

type Use = { label: string; icon?: string; glyph?: string };
type MenuBranch = Use & { items?: MenuBranch[] };

function assertDistinct(surface: string, items: Use[]): void {
    const seen = new Map<string, Use>();
    for (const item of items) {
        if (!item.icon) continue;
        const key = item.glyph ?? item.icon;
        const first = seen.get(key);
        assert.ok(!first, surface + ": " + first?.label + " and " + item.label + " share " + item.icon);
        seen.set(key, item);
    }
}

export async function checkCommandIcons({ js, wait, mouse, key, shot, insert }: Probe & { insert: (text: string) => Promise<unknown> }, workspaceId: string): Promise<void> {
    assertDistinct("Command palette, including all searchable commands", commandIds.map(id => ({ label: id, icon: commandIcon(id) })));

    await js(`void (window.iconAudit = {
        menus: ".ui-menu[data-state=open]",
        use(label, art) {
            const glyph = art?.querySelector(".codicon");
            return { label, icon: art?.dataset.icon, glyph: glyph ? getComputedStyle(glyph, "::before").content : undefined };
        },
        rows(menu) {
            return all(".ui-menu-item", menu).filter(row => row.closest(".ui-menu") === menu);
        },
        readMenu(menu) {
            return this.rows(menu).map(row => {
                const leading = row.querySelector(".ui-menu-leading");
                if (!leading) throw Error("Missing menu icon slot");
                const mark = leading.querySelector("[data-icon]");
                const tick = mark?.dataset.icon === "check" && row.dataset.state === "checked" &&
                    row.matches("[data-dropdown-menu-checkbox-item],[data-context-menu-checkbox-item]") && !row.querySelector(":scope > [data-icon=check]");
                return this.use(row.querySelector(".ui-menu-label").textContent, tick ? undefined : mark);
            });
        },
        context(selector) {
            const target = get(selector), { x, y } = point(selector);
            target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
        }
    })`);

    let surfaces = 0;
    const check = (name: string, items: Use[]): void => {
        assert.ok(items.length, "No commands found in " + name);
        assertDistinct(name, items);
        surfaces++;
        console.log("Icon audit", name);
    };
    function checkBranches(name: string, items: MenuBranch[]): void {
        check(name, items);
        for (const item of items) if (item.items?.length) checkBranches(name + " / " + item.label, item.items);
    }
    for (const title of commandMenus("win")) {
        checkBranches("Title menu data / " + title.id, title.items.flatMap<MenuBranch>(item => {
            if (typeof item === "string") return [{ label: item, icon: commandIcon(item) }];
            if ("separator" in item) return [];
            return [{ label: item.submenu, icon: actionIcons.convert, items: item.items.map(id => ({ label: id, icon: commandIcon(id) })) }];
        }));
    }
    async function menu(name: string, open: () => Promise<unknown>, screenshot?: string): Promise<void> {
        try {
            await open();
            await wait("find(iconAudit.menus) && iconAudit.rows(get(iconAudit.menus)).length");
            check(name, await js<Use[]>("iconAudit.readMenu(get(iconAudit.menus))"));
            if (screenshot) await shot(screenshot);
            if (await js<boolean>("!!find(iconAudit.menus)")) await key("Escape");
            await wait("!find(iconAudit.menus)");
        }
        catch (cause) {
            throw Error("Icon audit failed in " + name, { cause });
        }
    }
    const context = (name: string, selector: string, screenshot?: string): Promise<void> =>
        menu(name, async () => {
            await wait(`find(${JSON.stringify(selector)})`);
            await js(`iconAudit.context(${JSON.stringify(selector)})`);
        }, screenshot);
    const dropdown = (name: string, selector: string): Promise<void> =>
        menu(name, async () => {
            await wait(`find(${JSON.stringify(selector)}) && !get(${JSON.stringify(selector)}).disabled`);
            await js(`click(${JSON.stringify(selector)})`);
        });
    async function buttons(name: string, selector: string, controls = "button", mounted = false): Promise<void> {
        const root = mounted ? "pane()?.querySelector(" + JSON.stringify(selector) + ")" : "find(" + JSON.stringify(selector) + ")";
        await wait(root);
        const uses = await js<Use[]>(`Array.from((${root}).querySelectorAll(${JSON.stringify(controls)})).flatMap((button, index) => {
            if (button.matches(".ui-select")) return [];
            const icon = button.querySelector(":scope > [data-icon]");
            return icon ? [iconAudit.use(button.textContent.trim() || "button " + (index + 1), icon)] : [];
        })`);
        check(name, uses);
    }
    async function open(code: string, ready: string): Promise<void> {
        await js(`void (${code})`);
        await wait(`pane() && find(${JSON.stringify(ready)}, pane())`);
    }
    async function checkMenuData(name: string, expression: string): Promise<void> {
        const entries = await js<MenuBranch[]>(`(async () => {
            const describe = items => items.filter(item => "label" in item).map(({ label, icon, items }) => ({
                label, icon, items: items?.length ? describe(items) : undefined
            }));
            return describe(await (${expression}));
        })()`);
        checkBranches(name, entries);
    }
    const checkViewSubmenus = (name: string): Promise<void> =>
        checkMenuData(name, "import(\"/components/Tab/viewMenu.ts\").then(({ viewMenu }) => viewMenu(tab().id))");

    await buttons("Activity bar", ".activity");
    await buttons("Title-bar controls", ".workspace-titlebar");
    await open("nav.openPage(f.page)", ".tiptap[data-page-editor]");
    const body = "[data-block-id='" + await js<string>("f.body") + "'] [data-body]";
    await wait("edit()?.isContentEditable && body()");
    const focusBody = (): Promise<void> => js(`(async () => {
        const field = body();
        edit().focus();
        getSelection().collapse(field.firstChild, 0);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    })()`);
    for (const [index, name] of ["File", "Edit", "Format", "View", "Go", "Help"].entries()) {
        await focusBody();
        await menu("Title bar / " + name, async () => {
            const selector = `.menubar .menu-trigger:nth-child(${index + 1} of .menu-trigger)`;
            await wait("find(" + JSON.stringify(selector) + ")");
            await mouse(selector);
        }, name === "File" ? "icon-check-file-menu" : undefined);
    }
    await context("Editor context", body);
    await focusBody();
    await menu("Block menu", () => js("runCommand('blockMenu')"));
    await checkMenuData("Block menu, shared reference", `import("/components/Editor/menus.ts").then(({ block }) =>
        block({ kind: "blocked_reference", shared: true, folded: true, children: true,
            reference: { target: { kind: "page", id: f.other }, display: {} } }, () => {}, () => {}, () => {}, () => {}))`);
    await buttons("Editor formatting toolbar", ".toolbar.ui-popup", "button", true);

    await context("Tab context", ".group-header.focused .tab.active", "icon-check-tab-menu");
    await dropdown("Page actions", ".group-header.focused [data-tab-actions]");
    await buttons("Tab group toolbar", ".group-header.focused", ":scope > button");
    await context("Sidebar page", "[data-panel-node=page]");
    await js(`(async () => {
        const saved = await window.api.workspace.createSavedView({name: "图标检查", source: "library", columns: [{id: "title"}], query: {conditions: [], sort: []}});
        await window.api.workspace.pinSavedView(saved.id, true);
    })()`);
    await context("Pinned saved view", "[data-panel-node=view]");

    async function pasteMenu(name: string, type: string, data: string): Promise<void> {
        await focusBody();
        await menu(name, () => js(`(() => {
            const clipboardData = new DataTransfer();
            clipboardData.setData(${JSON.stringify(type)}, ${data});
            edit().dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
        })()`));
    }
    await pasteMenu("Paste link or image", "text/plain", JSON.stringify("https://example.invalid/icon-audit"));
    await pasteMenu("Paste or sync block", "application/x-labloom-blocks", `JSON.stringify({
        workspaceId: ${JSON.stringify(workspaceId)},
        slice: { content: [{ type: "pageBlock", attrs: { blockId: f.body, kind: "paragraph" },
            content: [{ type: "blockBody", content: [{ type: "text", text: "Copy sample" }] }] }] }
    })`);

    await focusBody();
    await insert("/");
    await wait("find('.suggestion-menu:popover-open')");
    check("Editor insertion suggestions", await js<Use[]>("iconAudit.readMenu(get('.suggestion-menu:popover-open'))"));
    await key("Escape");
    await key("z", 2);

    await open("nav.openDestination('library')", ".library-row");
    await buttons("Library toolbar", ".library-toolbar");
    await context("Table row", ".library-row[data-kind=editable]");
    await context("Table headers", ".column-heads");
    await dropdown("Library import options", ".library-toolbar .import-actions button:has([data-icon=chevron-down])");
    await dropdown("Library view options", ".group-header.focused [data-tab-actions]");
    await open("nav.openViewBlock(f.page, f.views[0])", ".library-row");
    await buttons("Table block toolbar", ".library-toolbar:has([data-view-options])");
    await dropdown("Table block options", "[data-view-options]");
    await open("nav.openViewBlock(f.page, f.views[1])", ".board-card");
    await buttons("Board toolbar", ".library-toolbar:has([data-view-options])");
    await dropdown("Board options", "[data-view-options]");
    await context("Board card", ".board-card");

    await open("nav.openViewBlock(f.page, f.views[2])", ".calendar");
    await buttons("Calendar block toolbar", ".calendar .library-toolbar");
    await dropdown("Calendar block options", "[data-view-options]");
    await open("nav.openDestination('calendar')", ".calendar");
    await js("tabsApi.setViewParams(tab().id, { ...tab().view.params, conditions: [] })");
    await buttons("Calendar toolbar", ".calendar .library-toolbar");
    await context("Calendar entry", ".calendar [data-calendar-page].month");
    // The calendar block and calendar tab share the same dynamic field submenus.
    await checkViewSubmenus("Calendar fields");
    await dropdown("Calendar view options", ".group-header.focused [data-tab-actions]");

    await open("nav.openDestination('papers')", ".library-row[data-kind=paper]");
    await buttons("Papers toolbar", ".library-toolbar");
    await context("Paper row", ".library-row[data-kind=paper]");
    await dropdown("Paper import options", ".library-toolbar .import-actions button:has([data-icon=chevron-down])");
    await dropdown("Papers view options", ".group-header.focused [data-tab-actions]");
    await open("nav.openPage(f.paper)", ".pdfViewer .page[data-loaded]");
    await buttons("PDF toolbar", ".reader .toolbar");
    await dropdown("Paper information", "[data-paper-options]");
    await context("Attachment", ".paper-sidebar .library-info .file-name");
    await js("tabsApi.setViewParams(tab().id, { ...tab().view.params, paperSidebar: 'annotations' })");
    await context("Annotation", ".annotation-row");

    await open("nav.openDestination('feed')", ".feed-sources [data-scope]");
    await buttons("Feed toolbar", ".feed-toolbar");
    await context("All feeds", ".feed-sources [data-scope=all]");
    await context("Feed source", ".feed-sources .source-row:nth-child(3) button");
    await context("Feed item", ".list-pane .virtual-row");
    await js("click('.list-pane .virtual-row')");
    await buttons("Feed reader toolbar", ".reader-pane .reader-toolbar");
    await dropdown("Feed view options", ".group-header.focused [data-tab-actions]");
    await js("click(\"[data-feed-add]\")");
    await dropdown("Feed refresh presets", ".ui-dialog .interval button:has([data-icon=chevron-down])");
    await key("Escape");

    await open("nav.openDestination('overview')", ".overview");
    await buttons("Overview toolbar", ".overview-actions");
    await context("Overview row", ".overview .virtual-row");
    await checkViewSubmenus("Overview fields");
    await dropdown("Overview view options", ".group-header.focused [data-tab-actions]");

    await open("nav.openDestination('trash')", ".library-row");
    await buttons("Trash toolbar", ".library-toolbar");
    await context("Trash row", ".library-row");
    await context("Related page in Trash", ".library aside .related-pages .ui-row-main");
    await open("nav.openDestination('keybindings')", "[data-keybinding-row]");
    await buttons("Keybindings toolbar", ".keybindings-toolbar");
    await dropdown("Keybindings options", ".keybindings-toolbar button:has([data-icon=ellipsis])");
    await context("Keybindings row", "[data-keybinding-row]");

    await js("click('.activity .notification-toggle')");
    await context("Notification", ".notice-popup .virtual-row");
    await key("Escape");
    console.log("Command palette and " + surfaces + " rendered menu and toolbar surfaces use distinct icons");
}