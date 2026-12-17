import { extname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { LabloomError } from "../../shared/failure";
import { type PaperAcquisition } from "../../shared/papers/import";

export function readBibTeX(path: string, signal: AbortSignal): Promise<PaperAcquisition> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
        const worker = new Worker(join(__dirname, "bibTeX" + extname(__filename)), { workerData: path });
        const cancel = (): void => {
            void worker.terminate().then(() => reject(signal.reason), reject);
        };
        signal.addEventListener("abort", cancel, { once: true });
        worker.once("message", (value: PaperAcquisition) => {
            if (!signal.aborted) {
                signal.removeEventListener("abort", cancel);
                resolve(value);
            }
        });
        worker.once("error", error => {
            if (!signal.aborted) reject(error);
        });
        worker.once("exit", code => {
            signal.removeEventListener("abort", cancel);
            if (!signal.aborted) reject(new LabloomError({
                kind: "import-failed", diagnostic: "BibTeX parser exited without a result (" + code + ")."
            }));
        });
    });
}