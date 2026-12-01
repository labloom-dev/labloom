import { app, BrowserWindow } from "electron";
import { dirname, join } from "node:path";
import { writeFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { nowSeconds, secondsPerDay } from "../../shared/content/time";
import { registerIPCs } from "../../main/register";
import * as settings from "../../main/settings/store";
import { attach } from "../../main/ui/windowFrame";
import { session, startupServices } from "../support/session";
import { fixture } from "./fixture";
import { seedCalendarViews, seedViews } from "./view-fixture";
import { type Tab } from "../../renderer/components/Tab/defs";

type Data = ReturnType<typeof seedCalendarViews>;
type Mode = "month" | "week" | "timeline";
type Point = { x: number; y: number };
type Move = {
    from: Point;
    to: Point;
    day: number;
    id: string;
};
type Resize = {
    from: Point;
    to: Point;
    start: number;
    end: number;
};

async function connect(data: Data): Promise<void> {
    const tabAPI = "/components/Tab/api.ts", tabs = "/components/Tab/state.svelte.ts";
    const { addTab, removeTab, getTabID, setViewParams } = await import(tabAPI) as typeof import("../../renderer/components/Tab/api");
    const { tabState } = await import(tabs) as typeof import("../../renderer/components/Tab/state.svelte");
    let id = "";
    const paint = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const pane = (): HTMLElement | null => document.querySelector(`[data-tabs-content][data-value="${id}"]:not([hidden])`);
    const calendar = (): HTMLElement | null => pane()?.querySelector(".calendar") ?? null;
    async function until(test: () => boolean, label: string): Promise<void> {
        const end = performance.now() + 12000;
        while (!test()) {
            if (performance.now() > end) throw Error(label + "\n" + pane()?.innerText.slice(0, 260));
            await new Promise(resolve => setTimeout(resolve, 4));
        }
    }
    async function close(): Promise<void> {
        if (!id) return;
        removeTab(id);
        await until(() => !tabState.groups[0].tabs.some(tab => tab.id === id), "Previous benchmark tab did not close");
    }
    async function ready(): Promise<void> {
        await until(() => calendar()?.getAttribute("aria-busy") === "false", "Calendar did not display its rows");
        await paint();
    }
    async function open(mode: Mode): Promise<number> {
        await close();
        id = getTabID();
        const start = performance.now();
        addTab(tabState.focusedGroupId, { id, view: { type: "calendar", params: data[mode] } });
        await ready();
        if (calendar()?.dataset.calendarLayout !== mode) throw Error("Unexpected calendar layout");
        if (!calendar()?.querySelector("[data-calendar-page]")) throw Error("The calendar fixture displayed no pages in " + mode);
        return performance.now() - start;
    }
    async function flip(next: boolean): Promise<number> {
        const icon = next ? "chevron-right" : "chevron-left";
        const button = calendar()?.querySelector<HTMLElement>(`header [data-icon="${icon}"]`)?.closest("button");
        const stamp = calendar()?.querySelector("h2")?.textContent;
        if (!button) throw Error("Calendar navigator missing");
        const start = performance.now();
        button.click();
        await until(() => calendar()?.querySelector("h2")?.textContent !== stamp, "Calendar navigator did not move");
        await ready();
        return performance.now() - start;
    }
    async function filter(restrict: boolean): Promise<number> {
        const view = tabState.groups[0].tabs.find(tab => tab.id === id)?.view;
        if (view?.type !== "calendar") throw Error("Calendar tab missing");
        const conditions = [{ ...data.month.conditions[0], values: restrict ? ["done"] : ["todo", "doing"] }, data.month.conditions[1]];
        const start = performance.now();
        setViewParams(id, { ...view.params, conditions });
        await paint();
        await ready();
        return performance.now() - start;
    }
    async function panel(): Promise<number> {
        await close();
        id = getTabID();
        const start = performance.now();
        addTab(tabState.focusedGroupId, { id, view: { type: "page", params: { page: { kind: "page", id: data.panel } } } });
        await until(() => {
            const active = pane(), editor = active?.querySelector<HTMLElement>(".tiptap");
            if (!active || !editor) return false;
            const box = active.getBoundingClientRect();
            const visible = [...editor.querySelectorAll<HTMLElement>(".view-block[data-block-id]")].filter(block => {
                const rect = block.getBoundingClientRect();
                return rect.height && rect.top < box.bottom && rect.bottom > box.top;
            });
            return visible.length >= 3 && visible.every(block => !!block.querySelector(".calendar[aria-busy=false], .library-grid[aria-busy=false], .board[aria-busy=false]"));
        }, "Visible calendar blocks did not render");
        await paint();
        return performance.now() - start;
    }
    function move(timed: boolean): Move {
        const root = calendar()!, id = timed ? data.timedEvent : data.monthEvent, selector = `[data-calendar-page="${id}"]`;
        const entry = root.querySelector<HTMLElement>(`${timed ? ".calendar-week" : ".month-grid"} ${selector}`);
        const cell = entry?.closest<HTMLElement>("[data-day]");
        if (!entry || !cell) throw Error("The designated draggable event is not visible");
        const next = cell.nextElementSibling as HTMLElement | null, previous = cell.previousElementSibling as HTMLElement | null;
        const forward = timed ? Number(cell.dataset.day) === data.monday : !!next && !cell.classList.contains("benchmarkMoved");
        const target = forward ? next : previous;
        if (!target?.dataset.day) throw Error("The target date is missing");
        if (!timed) target.classList.toggle("benchmarkMoved", forward);
        const source = entry.getBoundingClientRect(), into = target.getBoundingClientRect();
        const halfHour = root.querySelector(".hour-height")?.getBoundingClientRect().height ?? 0;
        return { from: { x: source.x + Math.max(1, source.width - 8), y: source.y + 9 },
            to: { x: into.x + into.width / 2, y: timed ? source.y + 9 + (forward ? halfHour / 2 : -halfHour / 2) : into.y + 10 }, day: Number(target.dataset.day), id };
    }
    async function moved(plan: Move): Promise<void> {
        await until(() => !!calendar()?.querySelector(`[data-day="${plan.day}"] [data-calendar-page="${plan.id}"]`), "Calendar item did not reach its new position");
        await paint();
    }
    async function resize(): Promise<Resize> {
        await open("timeline");
        const entry = calendar()?.querySelector(`[data-calendar-page="${data.timedEvent}"] [data-calendar-resize]`);
        if (!entry) throw Error("Timeline resize handle missing");
        const box = entry.getBoundingClientRect(), hour = calendar()?.querySelector(".hour-height")?.getBoundingClientRect().height ?? 0;
        const { attributes } = await window.api.pages.get(data.timedEvent);
        const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        return { from, to: { x: from.x, y: from.y + hour / 2 }, start: Number(attributes.schedule_start), end: Number(attributes.schedule_end) + 1800 };
    }
    async function resized(plan: Resize): Promise<void> {
        const stop = performance.now() + 5000;
        for (;;) {
            const { attributes } = await window.api.pages.get(data.timedEvent);
            if (attributes.schedule_start !== plan.start) throw Error("Resizing changed the start time");
            if (attributes.schedule_end === plan.end) return;
            if (performance.now() > stop) throw Error("Resizing did not reach the snapped end time");
            await paint();
        }
    }
    const scrollTarget = (): HTMLElement => calendar()?.querySelector(".calendar-week") as HTMLElement;
    async function frames(count: number, wheel = false): Promise<number[]> {
        let low = 0, high = 0;
        const viewport = scrollTarget();
        const frame = (): Promise<number> => new Promise(resolve => requestAnimationFrame(resolve));
        const times: number[] = [];
        let at = await frame();
        if (wheel) low = high = viewport.scrollTop;
        for (let i = 0; i < count; i++) {
            const next = await frame();
            times.push(next - at);
            at = next;
            if (wheel) {
                low = Math.min(low, viewport.scrollTop);
                high = Math.max(high, viewport.scrollTop);
            }
        }
        if (wheel && high - low < 100) throw Error("Insufficient calendar wheel travel: " + (high - low));
        return times;
    }
    function wheelPoint(): Point {
        const box = scrollTarget().getBoundingClientRect();
        return { x: box.left + 140, y: box.top + 140 };
    }
    async function workflow(): Promise<void> {
        const tab = (): Tab | undefined => tabState.groups[0].tabs.find(tab => tab.id === id);
        const content = (): HTMLElement => calendar()!;
        const press = (host: Element, key: string, options: KeyboardEventInit = {}): void => {
            host.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));
        };
        await open("month");
        const button = (text: string): HTMLButtonElement | undefined => [...content().querySelectorAll("header button")].find(item => item.textContent?.trim() === text) as HTMLButtonElement;
        button("Week")?.click();
        await until(() => content().dataset.calendarLayout === "week", "Month could not switch to week");
        await ready();
        const menuModule = "/components/Tab/viewMenu.ts";
        const { viewMenu } = await import(menuModule) as typeof import("../../renderer/components/Tab/viewMenu");
        function dateOption(group: string, index = 0): void {
            const menu = viewMenu(id)[0];
            const list = menu && "items" in menu ? menu.items.find(item => "label" in item && item.label === group) : undefined;
            const item = list && "items" in list ? list.items[index] : undefined;
            if (!item || !("onselect" in item)) throw Error("Date property group missing: " + group);
            item.onselect();
        }
        const definitions = await window.api.attributes.definitions();
        dateOption("Date and minute", definitions.filter(def => !def.hidden && def.type === "minute").findIndex(def => def.id === data.timeline.date.id));
        await until(() => content().dataset.calendarLayout === "timeline", "Minute property did not open the timeline");
        await ready();
        dateOption("Date", definitions.filter(def => !def.hidden && def.type === "day").findIndex(def => def.id === data.month.date.id));
        await until(() => content().dataset.calendarLayout === "week", "Day property did not recover the saved week layout");
        await ready();
        button("Month")?.click();
        await until(() => content().dataset.calendarLayout === "month", "Week could not return to month");

        for (const mode of ["week", "timeline"] as const) {
            await open(mode);
            const grid = content().querySelector<HTMLElement>(".calendar-week")!;
            const cards = [...grid.querySelectorAll<HTMLElement>("[data-calendar-page]")];
            const first = cards[0], next = cards.find(item => item.dataset.calendarPage !== first.dataset.calendarPage)!;
            first.click();
            next.dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));
            await until(() => new Set([...grid.querySelectorAll<HTMLElement>("[data-calendar-page][aria-selected=true]")].map(item => item.dataset.calendarPage)).size === 2,
                "Ctrl-click did not add a calendar page to the selection");
            press(grid, "Enter", { isComposing: true });
            await paint();
            if (tab()?.id !== tabState.groups[0].activeTabId) throw Error("IME composition opened a calendar page");
            grid.querySelector<HTMLElement>("[data-day]")?.click();
            content().querySelector<HTMLButtonElement>("[data-calendar-create]")?.click();
            await until(() => document.activeElement instanceof HTMLInputElement && !!document.activeElement.closest("[data-cell-editor]"), "New title editor did not receive focus");
            const field = document.activeElement as HTMLInputElement;
            if (field.getBoundingClientRect().width < 50) throw Error("New title editor did not fit the lane");
            const created = field.closest<HTMLElement>("[data-calendar-page]")!.dataset.calendarPage!, title = `0000 Calendar ${mode} created`;
            field.value = title;
            field.dispatchEvent(new InputEvent("input", { bubbles: true }));
            press(field, "Enter");
            const stop = performance.now() + 5000;
            for (;;) {
                const page = await window.api.pages.get(created);
                if (page?.title === title) {
                    if (mode === "week" && page.attributes[data.week.date.id] !== data.monday) throw Error("Week creation used the wrong date");
                    if (mode === "timeline" && Number(page.attributes.schedule_end) - Number(page.attributes.schedule_start) !== 1800)
                        throw Error("Timeline creation used the wrong end");
                    break;
                }
                if (performance.now() > stop) throw Error("Inline calendar title was not saved");
                await paint();
            }
        }
        await close();
        id = getTabID();
        addTab(tabState.focusedGroupId, { id, view: { type: "view-block", params: { pageId: data.panel, blockId: data.blocks[1], calendar: { day: data.monday } } } });
        await ready();
        if (content().dataset.calendarLayout !== "week" || !content().querySelector("[data-day][aria-selected=true]"))
            throw Error("Bound calendar did not recover its date and layout");
        await close();
    }
    async function narrow(): Promise<void> {
        await panel();
        const root = pane()!, month = root.querySelector(".calendar-layout");
        const weeks = [...root.querySelectorAll<HTMLElement>(".calendar-week")];
        const search = [...root.querySelectorAll<HTMLInputElement>(".calendar .library-toolbar input[type=search]")];
        if (!month || getComputedStyle(month).flexDirection !== "column" || weeks.length !== 2 || weeks.some(week => week.scrollWidth <= week.clientWidth))
            throw Error("Calendar blocks did not adapt to a narrow page");
        if (search.length !== 3 || search.some(input => input.getBoundingClientRect().width < 50)) throw Error("A narrow calendar search field could not fit text");
    }
    Object.assign(window, { calendarBench: { open, flip, filter, panel, move, moved, resize, resized, frames, wheelPoint, workflow, narrow } });
}

const root = process.env.LABLOOM_TEST_ROOT!;
app.setPath("userData", join(root, "chromium"));
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.on("window-all-closed", () => {});

async function run(): Promise<void> {
    const watchdog = setTimeout(() => app.exit(1), 240000);
    const fixtures = fixture(), today = Math.floor(nowSeconds() / secondsPerDay) * secondsPerDay;
    seedViews(fixtures.sql, today);
    const data = seedCalendarViews(fixtures, today), directory = dirname(fixtures.sql.name);
    session.close();
    const startup = startupServices(join(root, "profile"));
    startup.restore();
    if (startup.choose(directory, "open").status !== "ready") throw Error("Calendar workspace unavailable");
    settings.update({ appearance: { theme: "light", language: "en", timeZone: "UTC" } });
    const win = new BrowserWindow({ show: false, width: 1440, height: 900, titleBarStyle: "hidden", titleBarOverlay: true,
        webPreferences: { preload: join(root, "preload.cjs"), offscreen: true, backgroundThrottling: false, sandbox: true } });
    try {
        const wc = win.webContents, errors: string[] = [];
        wc.setFrameRate(60);
        wc.on("render-process-gone", (_event, detail) => console.error("Calendar renderer exited", detail));
        wc.on("preload-error", (_event, _path, error) => console.error(error));
        wc.on("console-message", event => {
            if (event.level === "error") {
                errors.push(event.message);
                console.error(event.message);
            }
        });
        registerIPCs(win, attach(win));
        const url = process.env.LABLOOM_BENCH_URL!;
        try {
            await win.loadURL(url);
        }
        catch (error) {
            if (!(error instanceof Error) || !("code" in error) || error.code !== "ERR_FAILED") throw error;
            await win.loadURL(url);
        }
        wc.debugger.attach();
        await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
        await wc.debugger.sendCommand("Performance.enable");
        await wc.executeJavaScript(`(async () => {
            const end = performance.now() + 20000;
            while (!document.querySelector(".activity [data-icon=calendar]")) {
                if (performance.now() > end) throw Error("The isolated workspace did not reach the calendar entry");
                await new Promise(resolve => setTimeout(resolve, 10));
            }
        })()`);
        await wc.executeJavaScript(`(${connect.toString()})(${JSON.stringify(data)})`);
        const run = <T>(code: string): Promise<T> => wc.executeJavaScript("calendarBench." + code);
        const samples: Record<string, number[]> = {};
        const runs = Number(process.env.LABLOOM_CALENDAR_RUNS ?? 20);
        const cpu = (): number => app.getAppMetrics().filter(metric => metric.pid === process.pid || metric.pid === wc.getOSProcessId())
            .reduce((total, metric) => total + (metric.cpu.cumulativeCPUUsage ?? 0), 0);
        const initialCPU = cpu();
        const track = (name: string, value: number): void => {
            (samples[name] ??= []).push(value);
        };
        const mouse = (type: "mousePressed" | "mouseMoved" | "mouseReleased", point: Point): Promise<unknown> => wc.debugger.sendCommand("Input.dispatchMouseEvent", {
            type, x: point.x, y: point.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1
        });
        const scrollCPU: Record<string, Record<string, number>> = {};
        async function browserMetrics(): Promise<Record<string, number>> {
            const { metrics } = await wc.debugger.sendCommand("Performance.getMetrics") as { metrics: { name: string; value: number }[] };
            return Object.fromEntries(metrics.filter(({ name }) => ["LayoutDuration", "RecalcStyleDuration", "ScriptDuration", "TaskDuration"].includes(name)).map(({ name, value }) => [name, value]));
        }
        for (const mode of ["month", "week", "timeline"] as const) {
            console.log("CALENDAR", mode);
            for (let i = 0; i <= runs; i++) {
                const value = await run<number>(`open("${mode}")`);
                if (i) track(mode + "Open", value);
            }
            for (let i = 0; i <= runs + 1; i++) {
                const value = await run<number>(`flip(${i % 2 === 0})`);
                if (i > 1) track(mode + "Flip", value);
            }
            await run(`open("${mode}")`);
            if (mode === "month") {
                for (let i = 0; i <= runs + 1; i++) {
                    const value = await run<number>(`filter(${i % 2 === 0})`);
                    if (i > 1) track("monthFilter", value);
                }
                await run("filter(false)");
            }
            else if (runs > 1) {
                const before = await browserMetrics();
                const point = await run<Point>("wheelPoint()");
                const frames = run<number[]>("frames(150, true)");
                for (let i = 0; i < 140; i++) {
                    await wc.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: 0, deltaY: i % 44 < 22 ? 76 : -76 });
                    await pause(13);
                }
                samples[mode + "Scroll"] = await frames;
                const after = await browserMetrics();
                scrollCPU[mode] = Object.fromEntries(Object.entries(after).map(([name, value]) => [name, +(1000 * (value - before[name])).toFixed(1)]));
                await run(`open("${mode}")`);
            }
            if (mode !== "week") for (let i = 0; i <= runs; i++) {
                const plan = await run<Move>(`move(${mode === "timeline"})`);
                await mouse("mousePressed", plan.from);
                await mouse("mouseMoved", { ...plan.from, x: plan.from.x + (plan.to.x >= plan.from.x ? 8 : -8) });
                if (!i && mode === "timeline" && runs > 1) {
                    const frames = run<number[]>("frames(150)");
                    for (let j = 0; j < 140; j++) {
                        const fraction = (j % 31) / 31;
                        await mouse("mouseMoved", { x: plan.from.x + (plan.to.x - plan.from.x) * fraction, y: plan.from.y + 32 * fraction });
                        await pause(13);
                    }
                    samples.timelineDrag = await frames;
                }
                await mouse("mouseMoved", plan.to);
                await pause(25);
                const start = performance.now();
                await mouse("mouseReleased", plan.to);
                await run(`moved(${JSON.stringify(plan)})`);
                if (i) track(mode + "Drop", performance.now() - start);
            }
        }
        for (let i = 0; i <= runs; i++) {
            const value = await run<number>("panel()");
            if (i) track("panel", value);
        }
        const cpuSeconds = cpu() - initialCPU;
        if (process.env.LABLOOM_CALENDAR_WORKFLOW) {
            await run("workflow()");
            const plan = await run<Resize>("resize()");
            await mouse("mousePressed", plan.from);
            await mouse("mouseMoved", plan.to);
            await pause(25);
            await mouse("mouseReleased", plan.to);
            await run(`resized(${JSON.stringify(plan)})`);
            console.log("CALENDAR WORKFLOW PASSED");
        }
        const capture = process.env.LABLOOM_CALENDAR_CAPTURE;
        if (capture) for (const theme of ["light", "dark"] as const) {
            settings.update({ appearance: { theme, language: theme === "light" ? "zh-CN" : "en" } });
            await pause(250);
            for (const mode of ["month", "week", "timeline", "panel"] as const) {
                await run(mode === "panel" ? "panel()" : `open("${mode}")`);
                writeFileSync(join(capture, `${mode}-${theme}.png`), (await wc.capturePage()).toPNG());
            }
            win.setSize(920, 900);
            await pause(80);
            await run("narrow()");
            writeFileSync(join(capture, `narrow-${theme}.png`), (await wc.capturePage()).toPNG());
            win.setSize(1440, 900);
        }
        if (errors.length) throw Error(errors.join("\n"));
        const metrics = Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, +values.toSorted((a, b) => a - b)[Math.ceil(values.length * .95) - 1].toFixed(1)]));
        console.log("CALENDAR VIEWS", JSON.stringify({ runs, metrics, cpuSeconds, scrollCPU }));
        const ceilings: Record<string, number> = { monthOpen: 200, monthFilter: 300, monthFlip: 150, monthDrop: 150, weekOpen: 200, weekFlip: 200,
            weekScroll: 20, timelineOpen: 200, timelineScroll: 20, timelineDrag: 20, timelineDrop: 150, timelineFlip: 150, panel: 300 };
        if (runs >= 20 && Object.entries(ceilings).some(([name, limit]) => !(metrics[name] <= limit))) throw Error("Calendar view performance threshold exceeded");
    }
    finally {
        clearTimeout(watchdog);
        win.destroy();
        session.close();
    }
}
app.whenReady().then(run).then(() => app.exit(0), error => {
    console.error(error);
    app.exit(1);
});