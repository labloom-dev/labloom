import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";
import { bibTeXCandidates } from "../../main/papers/bibtex";
import { knownCoordinatePdf } from "../fixtures/pdf-text";
import { type Probe } from "./frontendVisual";
import { knowledgeServices } from "./session";

export async function checkPaperPDF({ js, wait }: Pick<Probe, "js" | "wait">): Promise<void> {
    let landing: ServerResponse | undefined, retryAvailable = false;
    const requests: string[] = [], pdf = Buffer.from(knownCoordinatePdf());
    const withPDF = (response: ServerResponse): void => {
        response.writeHead(200, { "Content-Type": "text/html" }).end("<head><meta content=/article.pdf name=citation_pdf_url></head>");
    };
    const server = createServer((request, response) => {
        const path = request.url ?? "";
        requests.push(path);
        if (path === "/manual") landing = response;
        else if (path === "/article.pdf") response.writeHead(200, { "Content-Type": "application/pdf" }).end(pdf);
        else if (path === "/auto" || path === "/retry" && retryAvailable) withPDF(response);
        else response.writeHead(200, { "Content-Type": "text/html" }).end("<head><title>No PDF</title></head>");
    });
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
    try {
        const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
        const knowledge = knowledgeServices();
        const manual = knowledge.create("paper", "手动查找 PDF", { paper_url: origin + "/manual" }).id;
        const missing = knowledge.create("paper", "重试查找 PDF", { paper_url: origin + "/retry" }).id;
        const attachments = "find('.library-attachments', pane())";
        const button = (label: string): string =>
            "[...(" + attachments + "?.querySelectorAll('button') ?? [])].find(button => button.textContent.trim() === " + JSON.stringify(label) + ")";
        const download = button("下载 PDF"), retry = button("重试");

        await js("nav.openPage(" + JSON.stringify(manual) + ")");
        await wait(download);
        assert.deepEqual(requests, []);
        await js(download + ".click()");
        await wait(attachments + "?.textContent.includes('正在获取 PDF')");
        const deadline = Date.now() + 3000;
        while (!landing && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
        assert.ok(landing);
        withPDF(landing);
        await wait(attachments + "?.querySelector('.file-name') && !(" + download + ")");
        assert.equal((knowledge.get(manual).attributes.paper_files as string[]).length, 1);

        await js("nav.openPage(" + JSON.stringify(missing) + ")");
        await wait(download);
        await js(download + ".click()");
        await wait(attachments + "?.textContent.includes('没有找到可下载的 PDF') && " + retry);
        assert.deepEqual(knowledge.get(missing).attributes.paper_files, []);
        retryAvailable = true;
        await js(retry + ".click()");
        await wait(attachments + "?.querySelector('.file-name') && !(" + download + ")");
        assert.equal((knowledge.get(missing).attributes.paper_files as string[]).length, 1);
        assert.deepEqual(requests, ["/manual", "/article.pdf", "/retry", "/retry", "/article.pdf"]);

        const { candidates } = bibTeXCandidates(
            "@article{missing, title={Automatic PDF missing}, url={" + origin + "/missing}}\n" +
            "@article{available, title={Automatic PDF available}, url={" + origin + "/auto}}", "full-text.bib");
        const batch = await js<string[]>(`(async () => {
            const { confirmImport, finishImport } = await import("/components/Knowledge/paperImport.ts");
            const { operations } = await import("/components/layout/operations.svelte.ts");
            const { values } = await import("/components/layout/preferences.svelte.ts");
            await window.api.settings.update({ papers: { downloadPDF: true } });
            await eventually(() => values.papers.downloadPDF, "automatic PDF preference");
            const candidates = ${JSON.stringify(candidates)}, source = { kind: "workspace" };
            const result = await confirmImport(candidates, source);
            await finishImport({ candidates, reports: [] }, result, source, async () => {});
            const [missing, available] = result.created.map(item => item.pageId);
            const status = (id, value) => operations.local.some(row => row.pageId === id && row.kind === "fullText" && row.status === value);
            await eventually(() => status(missing, "unprocessed") && status(available, "completed"), "automatic PDF tasks complete");
            return [missing, available];
        })()`);
        assert.deepEqual(knowledge.get(batch[0]).attributes.paper_files, []);
        assert.equal((knowledge.get(batch[1]).attributes.paper_files as string[]).length, 1);
        assert.deepEqual(requests.slice(-3), ["/missing", "/auto", "/article.pdf"]);
        console.log("Paper PDF lookup downloads, reports unavailable PDFs, retries, and skips missing PDFs during import");
    }
    finally {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
}