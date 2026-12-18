import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { createServer } from "vite";
import typia from "@typia/unplugin/vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { buildTestMain } from "./run-workspace.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const local = join(root, ".local");
mkdirSync(local, { recursive: true });
const directory = mkdtempSync(join(local, "frontend-test-"));
const require = createRequire(import.meta.url);
const pdf = dirname(require.resolve("pdfjs-dist/package.json")).replaceAll("\\", "/");
const server = await createServer({
    root: join(root, "renderer"),
    configFile: false,
    cacheDir: join(directory, "vite"),
    plugins: [
        typia({ include: [/[/\\]Tab[/\\]restore\.ts$/], tsconfig: join(root, "configs/tsconfig.web.json") }),
        svelte({ configFile: join(root, "configs/svelte.config.js") }),
        viteStaticCopy({
            targets: ["cmaps", "iccs", "standard_fonts", "wasm"].map(folder => ({
                src: pdf + "/" + folder + "/*", dest: "pdfjs/" + folder, rename: { stripBase: true }
            }))
        })
    ],
    optimizeDeps: {
        entries: ["index.html", "components/Editor/codeWorker.ts"],
        exclude: ["svelte/elements"],
        include: ["typia/lib/internal/_accessExpressionAsString", "typia/lib/internal/_isTypeUint32"]
    },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null, fs: { allow: [root] } }
});
try {
    const options = {
        absWorkingDir: root, bundle: true, platform: "node", format: "cjs",
        packages: "external", outdir: directory, outExtension: { ".js": ".cjs" },
        logOverride: { "empty-import-meta": "silent" }
    };
    await buildTestMain({ ...options, entryPoints: { main: "tests/frontend-main.ts" } });
    await build({ ...options, entryPoints: { preload: "preload/index.ts" } });
    await server.listen();
    const env = {
        ...process.env, LABLOOM_TEST_ROOT: directory, LABLOOM_BENCH_URL: server.resolvedUrls.local[0]
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const test = spawn(require("electron"), [join(directory, "main.cjs")], { cwd: root, env, stdio: "inherit", windowsHide: true });
    process.exitCode = await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => test.kill(), 180000);
        test.once("error", reject);
        test.once("exit", (code, signal) => {
            clearTimeout(timeout);
            if (code !== 0) console.error("Frontend Electron process exited", { code, signal });
            resolve(code ?? 1);
        });
    });
}
finally {
    await server.close();
    rmSync(directory, { recursive: true, force: true, maxRetries: 4 });
}