import { type InvokeKeys } from "../shared/ipc/contract";
import { LabloomError } from "../shared/failure";
import { type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from "electron";
import { toFailureInfo } from "../shared/failure";
import { activeWorkspace, observeDatabaseFailure } from "./workspaceState";

// Handlers live on one window's webContents and only answer its top-level page.
function fromMainFrame(contents: WebContents, event: IpcMainEvent | IpcMainInvokeEvent): boolean {
    return event.senderFrame === contents.mainFrame;
}

type RendererDocument = { active?: string; retiring: boolean; retired: Set<string> };
const token = Symbol("rendererDocument");
type DocumentContents = WebContents & { [token]?: RendererDocument };

export function trackRendererDocuments(contents: WebContents): void {
    const document: RendererDocument = { retiring: false, retired: new Set() };
    (contents as DocumentContents)[token] = document;
    contents.on("did-start-navigation", (_event, _url, inPlace, mainFrame) => {
        if (!mainFrame || inPlace) return;
        retireRendererDocument(contents);
        document.retiring = false;
    });
}

export function retireRendererDocument(contents: WebContents): void {
    const document = (contents as DocumentContents)[token];
    if (!document) return;
    if (document.active) document.retired.add(document.active);
    document.active = undefined;
    document.retiring = true;
}

function documentArguments(contents: WebContents, args: unknown[]): unknown[] {
    const document = (contents as DocumentContents)[token];
    if (!document) return args;
    const id = args.shift();
    if (document.retiring || typeof id !== "string" || document.retired.has(id) || document.active !== undefined && document.active !== id) {
        throw new LabloomError({ kind: "ipc-stale-document" });
    }
    document.active = id;
    return args;
}

export function handle(contents: WebContents, channel: string, listener: (...args: unknown[]) => unknown): void {
    contents.ipc.handle(channel, async (event, ...args: unknown[]) => {
        const workspace = activeWorkspace();
        try {
            if (!fromMainFrame(contents, event)) throw new LabloomError({ kind: "ipc-not-main-frame" });
            return { ok: true, value: await listener(...documentArguments(contents, args)) };
        }
        catch (error) {
            const failure = toFailureInfo(observeDatabaseFailure(workspace, error));
            if (failure.diagnostic) console.error(channel, failure);
            return { ok: false, failure };
        }
    });
}

export function on(contents: WebContents, channel: string, listener: (...args: unknown[]) => void): void {
    contents.ipc.on(channel, (event, ...args: unknown[]) => {
        if (!fromMainFrame(contents, event)) return;
        try {
            listener(...documentArguments(contents, args));
        }
        catch (error) {
            console.error(channel, toFailureInfo(error));
        }
    });
}

export function invalid({ path, expected }: { path?: string; expected: string }): LabloomError {
    return new LabloomError({ kind: "invalid-argument", diagnostic: `${path ?? "$input"}: expected ${expected}` });
}
export function route<Args extends unknown[], Result>(check: (input: unknown) => Args, run: (...args: NoInfer<Args>) => Result): ((...raw: unknown[]) => Result) & { check(input: unknown): Args } {
    return Object.assign((...raw: unknown[]) => run(...check(raw)), { check });
}
type Route<Method> = Method extends (...args: infer Args) => infer Result
    ? ((...raw: unknown[]) => Awaited<Result> | Result) & { check(input: unknown): Args } : never;
export type Routes<API> = { [Key in InvokeKeys<API>]: Route<API[Key]> };
export type Messages<API> = { [Key in keyof API]: Route<API[Key]> };
export function register<Key extends string>(contents: WebContents, channels: Record<Key, string>, routes: Record<NoInfer<Key>, (...args: unknown[]) => unknown>, bind = handle): void {
    for (const key in channels) bind(contents, channels[key], routes[key]);
}