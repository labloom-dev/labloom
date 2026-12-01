import { type BlockView } from "../../shared/workspace/viewBlock";
import { type Editor } from "@tiptap/core";

type Fixture = {
    plain: string;
    large: string;
    panel: string;
    blocks: string[];
};

export async function viewBlocks(data: Fixture, runs: number, baseline: boolean): Promise<Record<string, number[]>> {
    const apiPath = "/components/Tab/api.ts", statePath = "/components/Tab/state.svelte.ts";
    const { addTab, getTabID, removeTab } = await import(apiPath) as typeof import("../../renderer/components/Tab/api");
    const { tabState } = await import(statePath) as typeof import("../../renderer/components/Tab/state.svelte");
    const pause = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    const paint = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const pane = "[data-tabs-content]:not([hidden])";
    const find = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
    async function until<T>(test: () => T | null | undefined | false, label: string): Promise<T> {
        const end = performance.now() + 20000;
        for (;;) {
            const match = test();
            if (match) return match;
            if (performance.now() > end) throw Error(label + " / " + document.body.innerText.slice(-700));
            await pause(4);
        }
    }
    let tab: ReturnType<typeof getTabID>;
    function openPage(id: string): void {
        tab = getTabID();
        addTab(tabState.focusedGroupId, { id: tab, view: { type: "page", params: { page: { kind: "page", id } } } });
    }
    function openBlock(id: string): void {
        tab = getTabID();
        addTab(tabState.focusedGroupId, { id: tab, view: { type: "view-block", params: { pageId: data.panel, blockId: id, showProperties: false } } });
    }
    async function close(): Promise<void> {
        removeTab(tab);
        await until(() => !tabState.groups.some(group => group.tabs.some(item => item.id === tab)), "close tab");
    }
    const output: Record<string, number[]> = { plain: [] };
    await until(() => find(".activity [data-icon=library]"), "start renderer");
    for (const kind of baseline ? ["plain"] as const : ["plain", "large"] as const) {
        const times = output[kind] ??= [];
        for (let i = 0; i <= Math.min(runs, 10); i++) {
            await pause(450);
            openPage(data[kind]);
            const rows = kind === "plain" ? 10000 : 10003;
            const editor = await until(() => {
                const item = find<HTMLElement & { editor: { view: { focus(): void; hasFocus(): boolean } } }>(pane + " .tiptap");
                return item?.children.length === rows && item.isContentEditable && item;
            }, "mount editable " + kind);
            const read = performance.getEntriesByName("labloom:page-read").at(-1)!;
            editor.editor.view.focus();
            void editor.offsetHeight;
            await paint();
            if (!editor.editor.view.hasFocus()) throw Error("Editor not focused");
            if (i) times.push(performance.now() - read.startTime);
            await close();
        }
    }
    if (baseline) return output;
    console.info("EDITOR OPEN", JSON.stringify(output));
    const prefix = pane + " [data-block-id=\"" + data.blocks[0] + "\"] ";
    const table = (): HTMLElement | null => find(prefix + ".library-grid");
    const board = (): HTMLElement | null => find(pane + " .board");
    output.panel = [];
    output.table = [];
    output.board = [];
    for (let i = 0; i <= runs; i++) {
        const start = performance.now();
        openPage(data.panel);
        await until(() => table()?.ariaBusy === "false" && find(prefix + ".library-row[data-kind]"), "inline table results");
        await paint();
        if (i) output.table.push(performance.now() - start);
        await until(() => {
            const bounds = find(pane)!.getBoundingClientRect();
            const shown = [...document.querySelectorAll(pane + " .view-block")].filter(node => node.getBoundingClientRect().top < bounds.bottom);
            return shown.length > 1 && shown.every(node => node.querySelector("[role=grid]")?.ariaBusy === "false");
        }, "visible views");
        await paint();
        if (i) output.panel.push(performance.now() - start);
        await close();
        const at = performance.now();
        openBlock(data.blocks[1]);
        await until(() => board()?.ariaBusy === "false" && find(pane + " .board-card[data-draggable]"), "board first viewport");
        await paint();
        if (i) output.board.push(performance.now() - at);
        await close();
    }
    console.info("VIEW OPEN", JSON.stringify(output));
    openPage(data.panel);
    await until(() => table()?.ariaBusy === "false", "inline settings");
    find(prefix + "[data-table-filters]")!.click();
    const text = await until(() => find<HTMLInputElement>(".filter-row .operand input[type=text]"), "filter field");
    const input = (field: HTMLInputElement, value: string): void => {
        field.value = value;
        field.dispatchEvent(new InputEvent("input", { bubbles: true, data: value.at(-1) }));
    };
    async function changed(action: () => void, label: string): Promise<number> {
        const element = table()!;
        let busy = false;
        const observer = new MutationObserver(events => {
            busy ||= element.ariaBusy === "true" || events.some(event => event.oldValue === "true");
        });
        observer.observe(element, { attributes: true, attributeOldValue: true, attributeFilter: ["aria-busy"] });
        try {
            const start = performance.now();
            action();
            await until(() => busy && element.ariaBusy === "false", label);
            await paint();
            return performance.now() - start;
        }
        finally {
            observer.disconnect();
        }
    }
    output.filter = [];
    for (let i = 0; i < runs; i++) output.filter.push(await changed(() => input(text, i % 2 ? "study" : "protocol"), "edit inline filter"));
    find(prefix + "[data-table-filters]")!.click();
    output.search = [];
    const search = find<HTMLInputElement>(prefix + ".library-toolbar input[type=search]")!;
    for (const word of ["Coastal", "海洋观测", "Sampling", "10.1234"].slice(0, runs === 1 ? 1 : 4)) {
        for (let i = 1; i <= word.length; i++) output.search.push(await changed(() => input(search, word.slice(0, i)), "search inline") - 200);
        await changed(() => input(search, ""), "clear search");
    }
    console.info("VIEW FILTER", JSON.stringify({ filter: output.filter, search: output.search }));
    const source = { kind: "page", id: data.panel } as const;
    let block = (await window.api.pages.viewBlock(data.panel, data.blocks[0]))!;
    const view = block.payload.view!, textField = view.query.conditions[1].field;
    const conditions = view.query.conditions.map((condition, i) => i === 1 ? { ...condition, values: ["study"] } : condition);
    const saved: BlockView = { ...view, query: { conditions, sort: [{ field: textField, direction: "asc" }] } };
    block = { ...block, payload: { ...block.payload, view: saved } };
    if (textField.kind !== "attribute") throw Error("Missing edit field");
    const editColumn = "[data-column=\"" + CSS.escape(textField.id) + "\"]";
    await window.api.pages.commitEdit({ pageId: data.panel, batch: 0, blocks: [block] }, source);
    await until(() => table()?.ariaBusy === "false" && find(prefix + editColumn + "[aria-sort=ascending]") &&
        !find(prefix + ".group-row"), "set inline reorder sort");
    await paint();
    output.edit = [];
    for (let i = 0; i < runs; i++) {
        find(prefix + "[data-library-keyboard]")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
        await paint();
        const row = document.querySelectorAll<HTMLElement>(prefix + ".library-row")[3];
        const id = row.dataset.pageId!, cell = row.querySelector<HTMLElement>(editColumn)!;
        cell.click();
        cell.click();
        const editor = await until(() => {
            const field = cell.querySelector<HTMLInputElement>("input");
            return field === document.activeElement && field;
        }, "cell edit");
        const value = "Study " + (1000 - i);
        input(editor, value);
        const start = performance.now();
        editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
        try {
            await until(() => table()?.ariaBusy === "false" && find(prefix + ".library-row")?.dataset.pageId === id &&
                find(prefix + ".library-row " + editColumn)?.textContent?.trim() === value, "edited inline row moved");
        }
        catch (error) {
            const actual = await window.api.pages.get(id);
            const sample = [...document.querySelectorAll(prefix + ".library-row " + editColumn)].slice(0, 6).map(cell => cell.textContent);
            throw Error(JSON.stringify({ iteration: i, id, expected: value, stored: actual.attributes[textField.id], sample }), { cause: error });
        }
        await paint();
        output.edit.push(performance.now() - start);
    }
    const expanded = find<HTMLButtonElement>(prefix + "button[data-icon=link-external], " + prefix + "button:has([data-icon=link-external])");
    if (expanded) expanded.click();
    else openBlock(data.blocks[0]);
    const bound = await until(() => tabState.groups.flatMap(group => group.tabs).find(item => item.view.type === "view-block"), "bound tab");
    const { splitGroup, activateTab, moveTab } = await import(apiPath) as typeof import("../../renderer/components/Tab/api");
    const split = splitGroup(tabState.focusedGroupId, "horizontal")!;
    moveTab(bound.id, split, 0);
    activateTab(bound.id);
    const owner = tabState.groups.flatMap(group => group.tabs).find(item => item.view.type === "page" && item.view.params.page.id === data.panel)!;
    activateTab(owner.id);
    const boundPane = "[data-tabs-content][data-value=\"" + bound.id + "\"]";
    await until(() => find(boundPane + " .library-grid")?.ariaBusy === "false", "bound table ready");
    find(prefix + "[data-table-filters]")!.click();
    const again = await until(() => find<HTMLInputElement>(".filter-row .operand input[type=text]"), "inline cross-tab filter");
    output.sync = [];
    for (let i = 0; i < runs; i++) {
        const word = again.value === "study" ? "protocol" : "study";
        const start = performance.now();
        input(again, word);
        await until(() => find(boundPane + " .condition-strip")?.textContent?.includes(word), "bound filter synchronized");
        await paint();
        output.sync.push(performance.now() - start);
    }
    find(prefix + "[data-table-filters]")!.click();
    if (runs === 1) {
        const element = find<HTMLElement & { editor: Editor }>(pane + " .tiptap")!, editor = element.editor;
        const end = editor.state.doc.content.size;
        editor.commands.insertContentAt(end, { type: "pageBlock", attrs: { kind: "paragraph" }, content: [{ type: "blockBody" }] });
        editor.commands.setTextSelection(end + 2);
        editor.view.focus();
        editor.commands.insertContent("/");
        await until(() => find(".suggestion-menu"), "slash insert menu");
        editor.commands.insertContent("Board");
        const item = await until(() => [...document.querySelectorAll<HTMLButtonElement>(".suggestion-menu button")]
            .find(button => button.textContent?.trim() === "Board view"), "board insertion choice");
        item.click();
        const add = await until(() => {
            const active = document.activeElement;
            return active instanceof HTMLButtonElement && active.textContent?.trim() === "Add condition" && active;
        }, "inserted board focuses Add condition");
        const key = (target: Element, name: string): void => {
            target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
        };
        key(add, "Escape");
        await until(() => !find(".filter-list"), "Escape closes the filter");
        const last = [...element.querySelectorAll<HTMLElement>(".view-block")].at(-1)!;
        const sink = last.querySelector<HTMLInputElement>("[data-library-keyboard]")!;
        sink.focus();
        key(sink, "Escape");
        await until(() => element === document.activeElement && editor.state.selection.toJSON().type === "workspaceBlocks", "Escape selects the view block");
        key(element, "Enter");
        await until(() => sink === document.activeElement, "Enter focuses the view grid");
    }
    return output;
}