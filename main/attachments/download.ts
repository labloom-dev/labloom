import { randomUUID } from "node:crypto";
import { readdirSync, unlinkSync } from "node:fs";
import { open, rm } from "node:fs/promises";
import { join } from "node:path";
import { LabloomError, diagnostic } from "../../shared/failure";
import { httpURL } from "../../shared/utils/url";
import * as metadata from "./metadata";

export type DownloadOptions = {
    expectedType?: string;
    userAgent?: string;
    timeoutMs?: number;
    signal?: AbortSignal;
    progress?: (bytes: number, total?: number) => void;
    writing?: (originalName: string) => void;
};
type Request = DownloadOptions & { directory: string; fetcher: typeof fetch; signal: AbortSignal };

export const downloadTimeoutMs = 30_000;
export const pdfHeader = Buffer.from("%PDF-");
const active = new Set<string>();

// Only managed staging files are candidates. A previous session may still be closing its handle.
export function discardInterrupted(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (!entry.isFile() || !/^\.download-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.part$/.test(entry.name)) continue;
        const path = join(directory, entry.name);
        if (!active.has(path)) unlinkSync(path);
    }
}

export async function stageFile(directory: string, chunks: AsyncIterable<Uint8Array>): Promise<{ path: string; discard: () => Promise<void> }> {
    // The temporary file and its final name are on the same volume.
    const path = join(directory, ".download-" + randomUUID() + ".part");
    active.add(path);
    let owned = false;
    const discard = async (): Promise<void> => {
        try {
            if (owned) await rm(path, { force: true });
        }
        finally {
            active.delete(path);
        }
    };
    try {
        const file = await open(path, "wx");
        owned = true;
        try {
            for await (const chunk of chunks) await file.writeFile(chunk);
        }
        finally {
            await file.close();
        }
        return { path, discard };
    }
    catch (error) {
        await discard();
        throw error;
    }
}

export async function stage<T>(directory: string, chunks: AsyncIterable<Uint8Array>, publish: (path: string) => T): Promise<T> {
    const file = await stageFile(directory, chunks);
    try {
        return publish(file.path);
    }
    finally {
        await file.discard();
    }
}

export async function receive<T>(url: string, request: Request, save: (path: string, info: metadata.Metadata) => T): Promise<T> {
    const address = httpURL(url), expected = request.expectedType?.trim().toLowerCase();
    const controller = new AbortController(), signal = AbortSignal.any([request.signal, controller.signal]);
    let idle: ReturnType<typeof setTimeout> | undefined;
    const startWaiting = (): void => {
        idle = setTimeout(() => controller.abort(new LabloomError({ kind: "download-timeout" })), request.timeoutMs ?? downloadTimeoutMs);
    };
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let total: number | undefined;
    const cancel = (): void => {
        void reader?.cancel(signal.reason).catch(() => {});
    };
    function networkFailure(error: unknown): never {
        signal.throwIfAborted();
        throw new LabloomError({ kind: "download-failed", diagnostic: diagnostic(error) }, { cause: error });
    }

    async function* chunks(): AsyncGenerator<Uint8Array> {
        let checked = 0, bytes = 0;
        startWaiting();
        while (reader) {
            const { done, value } = await reader.read().catch(networkFailure);
            signal.throwIfAborted();
            if (done) break;
            if (!value.byteLength) continue;
            clearTimeout(idle);
            if (expected === "application/pdf" && checked < pdfHeader.length) {
                const prefix = value.subarray(0, pdfHeader.length - checked);
                if (!pdfHeader.subarray(checked, checked + prefix.length).equals(prefix)) throw new LabloomError({ kind: "pdf-invalid-response" });
                checked += prefix.length;
            }
            yield value;
            bytes += value.byteLength;
            request.progress?.(bytes, total);
            startWaiting();
        }
        clearTimeout(idle);
        if (expected === "application/pdf" && checked !== pdfHeader.length) throw new LabloomError({ kind: "pdf-invalid-response" });
    }

    signal.addEventListener("abort", cancel, { once: true });
    startWaiting();
    try {
        signal.throwIfAborted();
        const response = await request.fetcher(address, { credentials: "omit", headers: { Accept: expected ?? "*/*", ...(request.userAgent ? { "User-Agent": request.userAgent } : {}) }, signal }).catch(networkFailure);
        clearTimeout(idle);
        reader = response.body?.getReader();
        signal.throwIfAborted();
        if (!response.ok) throw new LabloomError({ kind: "download-http", status: response.status });
        const info = metadata.fromResponse(response, address);
        const length = response.headers.get("content-length");
        if (length !== null && /^\d+$/.test(length) && Number.isSafeInteger(Number(length))) total = Number(length);
        request.progress?.(0, total);
        if (expected === "application/pdf") info.mediaType = expected; // Verified from the bytes, including on extensionless URLs.
        else if (expected && (expected.endsWith("/*") ? !info.mediaType.startsWith(expected.slice(0, -1)) : expected !== info.mediaType))
            throw new LabloomError({ kind: "download-type-mismatch", expected, actual: info.mediaType });
        return await stage(request.directory, chunks(), path => {
            signal.throwIfAborted();
            request.writing?.(info.originalName);
            return save(path, info);
        });
    }
    finally {
        signal.removeEventListener("abort", cancel);
        clearTimeout(idle);
        if (reader) {
            await reader.cancel().catch(() => {});
            reader.releaseLock();
        }
    }
}