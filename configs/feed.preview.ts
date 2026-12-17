import { svelte } from "@sveltejs/vite-plugin-svelte";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import * as feed from "../main/feed/service";
import * as papers from "../main/knowledge/papers";
import { workspaceHistory } from "../shared/history/ipc";
import * as events from "../main/knowledge/events";
import * as session from "../main/session";
import { LabloomError, toFailureInfo } from "../shared/failure";
import { type FeedQuery, type FeedSourceAction, type FeedSourceInput } from "../shared/types/feed";

const root = resolve(import.meta.dirname, "..");

export default defineConfig({
    root: resolve(root, "renderer"),
    optimizeDeps: { entries: ["feed-preview.html"], exclude: ["svelte/elements"] },
    plugins: [
        svelte({ configFile: resolve(root, "configs/svelte.config.js") }),
        {
            name: "feed-preview",
            async configureServer(server) {
                const folder = resolve(root, ".local/feed-preview");
                mkdirSync(folder, { recursive: true });
                const workspacePath = resolve(folder, "workspace");
                const exists = existsSync(resolve(workspacePath, "workspace.sqlite"));
                mkdirSync(workspacePath, { recursive: true });
                session.open(workspacePath, exists ? "open" : "create");
                // The page polls this counter in place of the desktop change notice.
                let version = 0;
                const unsubscribe = events.subscribe(event => {
                    if (event.type === "feed") version++;
                });
                server.httpServer?.once("close", () => {
                    unsubscribe();
                    session.close();
                });

                server.middlewares.use(async (req, res, next) => {
                    if (req.url === "/") {
                        req.url = "/feed-preview.html";
                        return next();
                    }
                    if (req.url !== "/__feed") return next();
                    res.setHeader("Content-Type", "application/json; charset=utf-8");
                    res.setHeader("Cache-Control", "no-store");
                    if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")
                        || (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)) {
                        res.writeHead(403).end(JSON.stringify({ error: { kind: "invalid-argument" } }));
                        return;
                    }
                    try {
                        let body = "";
                        for await (const chunk of req) {
                            body += chunk;
                            if (Buffer.byteLength(body) > 65536) throw new LabloomError({ kind: "invalid-argument" });
                        }
                        const { method, args } = JSON.parse(body) as { method: string; args: unknown[]; };
                        if (!Array.isArray(args)) throw new LabloomError({ kind: "invalid-argument" });
                        let result: unknown;
                        switch (method) {
                            case "version":
                                result = version;
                                break;
                            case "getState":
                                result = feed.getState(args[0] as FeedQuery, (args[1] ?? undefined) as string | undefined);
                                break;
                            case "getRows":
                                result = feed.getRows(args[0] as string[]);
                                break;
                            case "getItem":
                                result = feed.getItem(args[0] as string);
                                break;
                            case "resolveSource":
                                result = await feed.resolveSource(args[0] as FeedSourceInput);
                                break;
                            case "discardSource":
                                result = feed.discardSource(args[0] as string);
                                break;
                            case "saveSource":
                                result = feed.saveSource(args[0] as string);
                                break;
                            case "attachPDF":
                                result = papers.attachFile(args[0] as string, "paper_files", args[1] as string, workspaceHistory);
                                break;
                            case "setSourceStatus":
                                result = feed.setSourceStatus(args[0] as string, args[1] as FeedSourceAction, (args[2] ?? undefined) as number | undefined);
                                break;
                            case "refresh":
                                result = await feed.refresh((args[0] ?? undefined) as string | undefined);
                                break;
                            case "setRead":
                                result = feed.setRead(args[0] as string, args[1] as boolean);
                                break;
                            case "markAllRead":
                                result = feed.markAllRead((args[0] ?? undefined) as string | undefined);
                                break;
                            case "setPosition":
                                result = feed.setPosition(args[0] as string, args[1] as number);
                                break;
                            case "setKeywords":
                                result = feed.setKeywords(args[0] as string[]);
                                break;
                            case "importItem":
                                result = feed.importItem(args[0] as string, args[1] === true);
                                break;
                            case "fetchPDF":
                                result = await feed.fetchPDF(args[0] as string);
                                break;
                            case "openItem":
                                result = feed.itemURL(args[0] as string);
                                break;
                            default: throw new LabloomError({ kind: "invalid-argument" });
                        }
                        res.end(JSON.stringify(result ?? null));
                    }
                    catch (error) {
                        res.writeHead(400).end(JSON.stringify({ error: toFailureInfo(error) }));
                    }
                });
            }
        }
    ],
    server: { host: "127.0.0.1", port: 15174, strictPort: true }
});