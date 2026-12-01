import { app, BrowserWindow } from "electron";
import { dirname, join } from "node:path";
import { writeFileSync } from "node:fs";
import { nowSeconds, secondsPerDay } from "../../shared/content/time";
import { registerIPCs } from "../../main/register";
import * as settings from "../../main/settings/store";
import { attach } from "../../main/ui/windowFrame";
import { session, startupServices } from "../support/session";
import { fixture } from "./fixture";
import { seedEmbeddedViews, seedViews } from "./view-fixture";
import { viewBlocks } from "./view-block-check";
import { checkBoard } from "./board-check";

const root = process.env.LABLOOM_TEST_ROOT!;
app.setPath("userData", join(root, "chromium"));
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.on("window-all-closed", () => {});

const percentile = (samples: number[], p: number): number => +samples.toSorted((a, b) => a - b)[Math.ceil(samples.length * p) - 1].toFixed(1);
async function run(): Promise<void> {
    const watchdog = setTimeout(() => {
        console.error("The isolated view benchmark timed out");
        app.exit(1);
    }, 240000);
    console.log("VIEW BENCHMARK STARTED");
    const data = fixture();
    seedViews(data.sql, Math.floor(nowSeconds() / secondsPerDay) * secondsPerDay);
    const ids = seedEmbeddedViews(data), directory = dirname(data.sql.name);
    console.log("VIEW FIXTURE READY");
    session.close();
    const startup = startupServices(join(root, "profile"));
    startup.restore();
    if (startup.choose(directory, "open").status !== "ready") throw Error("View benchmark workspace unavailable");
    settings.update({ appearance: { theme: "light", language: "en", timeZone: "UTC" } });
    const win = new BrowserWindow({ show: false, width: 1440, height: 900, titleBarStyle: "hidden", titleBarOverlay: true,
        webPreferences: { preload: join(root, "preload.cjs"), offscreen: true, backgroundThrottling: false, sandbox: true } });
    try {
        const wc = win.webContents, errors: string[] = [];
        wc.setFrameRate(60);
        wc.on("console-message", event => {
            if (event.level === "error") errors.push(event.message);
            if (event.level === "error" || event.message.startsWith("VIEW") || event.message.startsWith("EDITOR")) console.log(event.message);
        });
        registerIPCs(win, attach(win));
        try {
            await win.loadURL(process.env.LABLOOM_BENCH_URL!);
        }
        catch (error) {
            if (!(error instanceof Error) || !("code" in error) || error.code !== "ERR_FAILED") throw error;
            await win.loadURL(process.env.LABLOOM_BENCH_URL!);
        }
        wc.debugger.attach();
        await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
        await wc.executeJavaScript(`(async () => {
            const until = performance.now() + 20000;
            while (!document.querySelector(".activity [data-icon=library]")) {
                if (performance.now() > until) throw Error("The isolated workspace did not reach the activity bar");
                await new Promise(resolve => setTimeout(resolve, 10));
            }
        })()`);
        console.log("VIEW RENDERER LOADED");
        const cpu = (): number => app.getAppMetrics().filter(metric => metric.pid === process.pid || metric.pid === wc.getOSProcessId())
            .reduce((time, metric) => time + (metric.cpu.cumulativeCPUUsage ?? 0), 0);
        const baseline = process.env.LABLOOM_VIEW_BLOCK_BASELINE === "yes";
        const boardOnly = process.env.LABLOOM_VIEW_BOARD_ONLY === "yes";
        const runs = Number(process.env.LABLOOM_VIEW_BLOCK_RUNS ?? 20), before = cpu();
        const result: Awaited<ReturnType<typeof viewBlocks>> = boardOnly ? {} : await wc.executeJavaScript(`(${viewBlocks.toString()})(${JSON.stringify(ids)}, ${runs}, ${baseline})`);
        if (!baseline) Object.assign(result, await checkBoard(wc, ids.panel, ids.blocks[1], runs));
        const capture = process.env.LABLOOM_VIEW_BLOCK_CAPTURE;
        if (capture && !baseline) {
            async function captureTheme(name: string): Promise<void> {
                for (const theme of ["light", "dark"] as const) {
                    settings.update({ appearance: { theme, language: theme === "light" ? "zh-CN" : "en" } });
                    await wc.executeJavaScript(`(async () => {
                        await new Promise(resolve => setTimeout(resolve, 300));
                        if (document.documentElement.dataset.theme !== "${theme}") throw Error("Theme didn't apply");
                    })()`);
                    writeFileSync(join(capture!, `${name}-${theme}.png`), (await wc.capturePage()).toPNG());
                }
            }
            await captureTheme("views");
            await wc.executeJavaScript(`(async () => {
                const navigation = await import("/components/layout/navigation.ts");
                navigation.openPage(${JSON.stringify(ids.panel)}, { currentGroup: true });
                const until = performance.now() + 10000;
                while (!document.querySelector("[data-tabs-content]:not([hidden]) .view-block .library-grid[aria-busy=false]")) {
                    if (performance.now() > until) throw Error("Inline view did not load for capture");
                    await new Promise(resolve => setTimeout(resolve, 20));
                }
            })()`);
            await captureTheme("inline");
        }
        if (errors.length) throw Error(errors.join("\n"));
        const metrics = Object.fromEntries(Object.entries(result).map(([name, values]) => [name, {
            median: percentile(values, .5), p95: percentile(values, .95), samples: values.length
        }]));
        console.log("VIEW BLOCKS", JSON.stringify({ metrics, cpuSeconds: cpu() - before }));
        if (runs >= 20 && !baseline) {
            const thresholds: Record<string, number> = { panel: 300, board: 200, table: 200, filter: 300, search: 300, edit: 150, sync: 150,
                vertical: 20, horizontal: 20, drag: 20, moveOne: 150, moveMany: 300 };
            if (Object.entries(thresholds).some(([key, ceiling]) => metrics[key]?.p95 > ceiling) ||
                metrics.large && metrics.large.median > metrics.plain.median * 1.1) throw Error("View block performance threshold exceeded");
        }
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