import { type Node as DocNode, type Schema } from "@tiptap/pm/model";
import { pastedURL } from "../../../shared/content/media";
import { LabloomError } from "../../../shared/failure";
import { blankBlock } from "./document";
import { cleanClipboardHTML, htmlRows, normalizeFormulaHTML, type WebPart } from "./clipboard";
import { mediaNode, probeMedia, uploadImage, type MediaInsertions, type MediaJob } from "./mediaInsert";

export { type WebPart } from "./clipboard";
type WebContent = {
    fragment: DocumentFragment;
    images: { url: string; element: Element }[];
    imageCount: number;
    hasContent: boolean;
};

export function readWebContent(html: string, base?: string): WebContent {
    const template = document.createElement("template");
    template.innerHTML = html;
    const fragment = template.content;
    const declared = fragment.querySelector("base[href]")?.getAttribute("href");
    const origin = declared ? pastedURL(declared, base) : base;
    cleanClipboardHTML(fragment);
    const elements = [...fragment.querySelectorAll("img")];
    const images = elements.flatMap(element => {
        const src = element.getAttribute("src")?.trim(), url = src && pastedURL(src, origin);
        return url ? [{ url, element }] : [];
    });
    return { fragment, images, imageCount: elements.length, hasContent: !!fragment.textContent?.trim() || !!fragment.querySelector("table") };
}

export function uri(data: DataTransfer): string | undefined {
    const line = data.getData("text/uri-list").split(/\r?\n/u).find(value => value && !value.startsWith("#"));
    return line ? pastedURL(line.trim()) : undefined;
}

export function webParts(schema: Schema, { fragment, images }: WebContent): WebPart[] | undefined {
    if (!images.length) return;
    normalizeFormulaHTML(fragment, "display");
    return htmlRows(schema, fragment, new Map(images.map(({ element, url }) => [element, url])));
}

export function urlText(schema: Schema, url: string): DocNode {
    return schema.text(url, [schema.marks.webLink.create({ href: url })]);
}

export async function onlineNodes(schema: Schema, parts: WebPart[], job: MediaJob, transfers: MediaInsertions): Promise<DocNode[]> {
    const inputs = parts.flatMap(part => "url" in part ? [part.url] : []);
    const signal = job.cancel.signal;
    const images = await transfers.collect(job, inputs, url => url, async (url, id) => {
        const file = url.startsWith("data:")
            ? await uploadImage({ name: "", blob: await fetch(url, { signal }).then(response => response.blob()) },
                id, signal, (bytes, length) => transfers.progress(job, bytes, length))
            : await window.api.attachments.downloadImage(id, url);
        job.files.push(file.id);
        const media = await probeMedia(file, signal);
        if (media.kind !== "image") throw new LabloomError({ kind: "attachment-image-decode" });
        return mediaNode(schema, media.kind, media.data);
    });
    let index = 0;
    return parts.map(part => {
        if ("row" in part) return part.row;
        const node = images[index++];
        if (node) return node;
        const row = blankBlock(schema);
        return row.copy(row.content.replaceChild(0, schema.nodes.blockBody.create(null, urlText(schema, part.url))));
    });
}