import { resolve } from "node:path";
import typia from "@typia/unplugin/vite";
import { defineConfig } from "electron-vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { viteStaticCopy } from "vite-plugin-static-copy";
import { ipcValidators } from "./ipcValidators";

export default defineConfig({
    main: {
        plugins: [ipcValidators()],
        build: {
            outDir: "dist/main",
            rollupOptions: {
                input: {
                    index: resolve("main/index.ts"), workspaceCheck: resolve("main/storage/workspaceCheckWorker.ts"),
                    bibTeX: resolve("main/papers/bibTeXWorker.ts")
                }
            }
        }
    },
    preload: {
        oxc: {
            // Erase inline type imports so the sandbox does not try to require their modules.
            typescript: { onlyRemoveTypeImports: false }
        },
        build: {
            outDir: "dist/preload",
            rollupOptions: {
                input: resolve("preload/index.ts"),
                output: {
                    // Sandboxed preloads cannot load ES modules.
                    format: "cjs",
                    entryFileNames: "index.cjs"
                }
            }
        }
    },
    renderer: {
        root: "renderer",
        worker: { format: "es" },
        optimizeDeps: { entries: ["index.html", "components/Editor/codeWorker.ts"] },
        server: {
            port: 15173
        },
        build: {
            outDir: "dist/renderer",
            assetsInlineLimit: file => /[/\\]katex[/\\]dist[/\\]fonts[/\\]/u.test(file) ? false : undefined,
            rollupOptions: {
                input: resolve("renderer/index.html")
            }
        },
        plugins: [
            typia({ include: [/[/\\]Tab[/\\]restore\.ts$/], tsconfig: resolve("configs/tsconfig.web.json") }),
            svelte({ configFile: resolve("configs/svelte.config.js") }),
            // Serve PDF.js runtime assets and the licenses for bundled fonts and icons.
            viteStaticCopy({
                targets: [{
                    src: "../node_modules/pdfjs-dist/{cmaps,iccs,standard_fonts,wasm}/*",
                    dest: "pdfjs",
                    rename: { stripBase: 2 }
                }, {
                    src: "assets/fonts/*.txt",
                    dest: "licenses",
                    rename: { stripBase: true }
                }]
            })
        ]
    }
});