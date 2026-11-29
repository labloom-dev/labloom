import type { WebContents } from "electron";
import { setTimeout as pause } from "node:timers/promises";

async function prepareBoard(pageId: string, blockId: string): Promise<void> {
    const api = "/components/Tab/api.ts", state = "/components/Tab/state.svelte.ts";
    const { addTab, getTabID, removeTab } = await import(api) as typeof import("../../renderer/components/Tab/api");
    const { tabState } = await import(state) as typeof import("../../renderer/components/Tab/state.svelte");
    for (const group of tabState.groups) for (const tab of group.tabs)
        if (tab.view.type === "page" || tab.view.type === "view-block") removeTab(tab.id);
    const id = getTabID();
    addTab(tabState.focusedGroupId, { id, view: { type: "view-block", params: { pageId, blockId, showProperties: false } } });
    const until = performance.now() + 15000;
    const selector = `[data-tabs-content][data-value="${id}"] .board[aria-busy=false]`;
    for (;;) {
        const board = document.querySelector<HTMLElement>(selector);
        if (board?.querySelector(".board-card")) {
            board.dataset.benchmarkBoard = "";
            return;
        }
        if (performance.now() > until) throw Error("Board did not open for interaction checks");
        await new Promise(resolve => setTimeout(resolve, 8));
    }
}

type Point = { x: number; y: number };
type DragPlan = { origin: Point; target: Point; expected: number };
async function prepareMove(count: number): Promise<DragPlan> {
    const board = document.querySelector<HTMLElement>("[data-benchmark-board]")!;
    const columns = board.querySelectorAll<HTMLElement>(".board-column"), source = columns[0], target = columns[1];
    const list = source.querySelector<HTMLElement>(".virtual-list")!;
    const paint = (): Promise<void> => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    board.scrollLeft = 0;
    list.scrollTop = 0;
    await paint();
    let first: HTMLElement | null = null;
    for (let attempt = 0; attempt < 10 && !first; attempt++) {
        first = list.querySelector<HTMLElement>("[aria-posinset=\"1\"] .board-card");
        if (!first) await paint();
    }
    if (!first) throw Error("The initial card was not rendered: " + source.textContent?.slice(0, 180) + " at " + list.scrollTop);
    first.click();
    await paint();
    if (!first.classList.contains("chosen")) first.click();
    if (count > 1) {
        const height = first.parentElement!.getBoundingClientRect().height;
        list.scrollTop = (count - 1) * height;
        await paint();
        const last = list.querySelector<HTMLElement>(`[aria-posinset="${count}"] .board-card`);
        if (!last) throw Error("Card for range selection is outside the virtual window");
        last.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
        list.scrollTop = 0;
        await paint();
    }
    let grabbed = list.querySelector<HTMLElement>("[aria-posinset=\"1\"] .board-card.chosen");
    for (let attempt = 0; attempt < 8 && !grabbed; attempt++) {
        await paint();
        grabbed = list.querySelector<HTMLElement>("[aria-posinset=\"1\"] .board-card.chosen");
    }
    if (!grabbed) throw Error("Card selection did not survive scrolling: " + count + " cards, scroll " + list.scrollTop);
    const card = grabbed.getBoundingClientRect(), into = target.getBoundingClientRect();
    return { origin: { x: card.left + 28, y: card.top + card.height / 2 },
        target: { x: into.left + 44, y: card.top + card.height / 2 }, expected: Number(target.querySelector(".count")!.textContent) + count };
}

async function countFrames(count: number): Promise<number[]> {
    const times: number[] = [];
    const frame = (): Promise<number> => new Promise(resolve => requestAnimationFrame(resolve));
    let at = await frame();
    for (let i = 0; i < count; i++) {
        const next = await frame();
        times.push(next - at);
        at = next;
    }
    return times;
}

export async function checkBoard(wc: WebContents, pageId: string, blockId: string, runs: number): Promise<Record<string, number[]>> {
    await wc.executeJavaScript(`(${prepareBoard.toString()})(${JSON.stringify(pageId)}, ${JSON.stringify(blockId)})`);
    const points: { vertical: Point; horizontal: Point } = await wc.executeJavaScript(`(() => {
        const board = document.querySelector("[data-benchmark-board]");
        const list = board.querySelector(".virtual-list"), a = list.getBoundingClientRect(), b = board.getBoundingClientRect();
        return { vertical: { x: a.x + 50, y: a.y + 100 }, horizontal: { x: b.x + 140, y: b.y + 100 } };
    })()`);
    const output: Record<string, number[]> = { vertical: [], horizontal: [], drag: [], moveOne: [], moveMany: [] };
    async function wheel(axis: keyof typeof points): Promise<void> {
        if (axis === "horizontal") await wc.executeJavaScript(`document.querySelector("[data-benchmark-board]").style.maxWidth = "740px"`);
        const samples: Promise<{ frames: number[]; distance: number }> = wc.executeJavaScript(`(async () => {
            const board = document.querySelector("[data-benchmark-board]"), list = board.querySelector(".virtual-list");
            const scroll = () => ${axis === "horizontal" ? "board.scrollLeft" : "list.scrollTop"};
            let low = scroll(), high = low;
            const changed = () => { const at = scroll(); low = Math.min(low, at); high = Math.max(high, at); };
            board.addEventListener("scroll", changed, true);
            const frames = await (${countFrames.toString()})(150);
            board.removeEventListener("scroll", changed, true);
            return { frames, distance: high - low };
        })()`), point = points[axis];
        for (let i = 0; i < 140; i++) {
            const delta = Math.floor(i / 24) % 2 ? 56 : -112;
            if (axis === "horizontal") await wc.debugger.sendCommand("Input.dispatchMouseEvent", {
                type: "mouseWheel", x: point.x, y: point.y, deltaX: -delta, deltaY: 0
            });
            else wc.sendInputEvent({ type: "mouseWheel", x: Math.round(point.x), y: Math.round(point.y), canScroll: true, deltaY: delta });
            await pause(15);
        }
        const sample = await samples;
        if (sample.distance < 100) throw Error("Insufficient " + axis + " wheel travel: " + sample.distance);
        output[axis] = sample.frames;
        if (axis === "horizontal") await wc.executeJavaScript(`document.querySelector("[data-benchmark-board]").style.maxWidth = ""`);
    }
    if (runs > 1) {
        await wheel("vertical");
        await wheel("horizontal");
    }
    const mouse = (type: "mousePressed" | "mouseMoved" | "mouseReleased", point: Point): Promise<unknown> => wc.debugger.sendCommand("Input.dispatchMouseEvent",
        { type, x: point.x, y: point.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    for (const count of [1, 100]) for (let sample = 0; sample <= runs; sample++) {
        const plan: DragPlan = await wc.executeJavaScript(`(${prepareMove.toString()})(${count})`);
        await mouse("mousePressed", plan.origin);
        await mouse("mouseMoved", { x: plan.origin.x + 12, y: plan.origin.y });
        if (runs > 1 && count === 1 && sample === 0) {
            const frames = wc.executeJavaScript(`(${countFrames.toString()})(150)`);
            for (let i = 0; i < 140; i++) {
                const fraction = (i % 35) / 35;
                await mouse("mouseMoved", { x: plan.origin.x + 12 + (plan.target.x - plan.origin.x - 12) * fraction, y: plan.origin.y });
                await pause(12);
            }
            output.drag = await frames;
        }
        await mouse("mouseMoved", plan.target);
        await pause(25);
        if (!await wc.executeJavaScript(`!!document.querySelector("[data-benchmark-board] .board-column.drop")`))
            throw Error("The board did not highlight a drop column");
        const start = performance.now();
        await mouse("mouseReleased", plan.target);
        await wc.executeJavaScript(`(async () => {
            const end = performance.now() + 6000;
            for (;;) {
                const count = document.querySelectorAll("[data-benchmark-board] .count")[1];
                if (Number(count?.textContent) === ${plan.expected}) break;
                if (performance.now() > end) throw Error("Moved cards did not reach their destination: " + count?.textContent);
                await new Promise(resolve => setTimeout(resolve, 4));
            }
            await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
        })()`);
        if (sample) output[count === 1 ? "moveOne" : "moveMany"].push(performance.now() - start);
    }
    return Object.fromEntries(Object.entries(output).filter(([, values]) => values.length));
}