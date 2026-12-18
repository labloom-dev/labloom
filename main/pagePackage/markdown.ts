import { libraryText } from "../../shared/attrs/format";
import { isEmpty, record } from "../../shared/attrs/values";
import { resolveTimeZone } from "../../shared/content/time";
import { blockText } from "../../shared/content/blocks";
import { pastedURL } from "../../shared/content/media";
import { type PackageFile, type PackagePage } from "../../shared/pagePackage/types";
import { type ContentBlock, type InlineNode, type RichNode, type Target } from "../../shared/types/content";
import { get } from "../settings/store";
import { t } from "../ui/i18n";
import { timeZone } from "../workspaceState";

function escapeText(value: string): string {
    return html(value).replace(/[\\`*_[\]{}()#+!|~$.>-]/g, "\\$&");
}
function html(value: string): string {
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;");
}
function lines(value: string): string[] {
    return value.split(/\r\n|[\r\n\u2028\u2029]/u);
}
function singleLine(value: string): string {
    return value.replace(/(?:\r\n|[\r\n\u2028\u2029])+/gu, " ");
}
function prefixLines(value: string, prefix: string): string {
    return value.split("\n").map(line => line ? prefix + line : prefix.trimEnd()).join("\n");
}
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
function fitFilename(base: string, suffix: string, extension: string): string {
    // The UTF-8 limit also bounds the UTF-16 length used by Windows.
    let remaining = 255 - Buffer.byteLength(suffix + extension), end = 0;
    for (const { segment } of graphemes.segment(base)) {
        remaining -= Buffer.byteLength(segment);
        if (remaining < 0) break;
        end += segment.length;
    }
    return base.slice(0, end).replace(/[. ]+$/, "");
}
function filename(title: string, used: Set<string>): string {
    const fallback = t("shell.untitled"), extension = ".md";
    const base = title.replace(/[<>:"/\\|?*\p{Cc}\p{Cs}]/gu, "").trim().replace(/[. ]+$/, "") || fallback;
    const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]|conin\$|conout\$) *(?:\.|$)/i;
    for (let index = 1; ; index++) {
        const suffix = index === 1 ? "" : " (" + index + ")";
        const stem = fitFilename(base, suffix, extension) || fallback;
        const name = stem.replace(/^([^.]*)/, "$1" + suffix) + extension;
        const key = name.normalize("NFC").toLowerCase();
        if (reserved.test(name) || used.has(key)) continue;
        used.add(key);
        return name;
    }
}
function ticks(text: string, min: number): string {
    let length = min;
    for (const match of text.matchAll(/`+/g)) length = Math.max(length, match[0].length + 1);
    return "`".repeat(length);
}
function address(value: string): string {
    return value.replace(/[()<>\s\\"]/g, char => encodeURIComponent(char).replace("(", "%28").replace(")", "%29"));
}
function webAddress(value: unknown): string | undefined {
    const url = typeof value === "string" ? pastedURL(value) : undefined;
    return url && /^https?:\/\//u.test(url) ? url : undefined;
}
const colors = new Set(["gray", "light-gray", "red", "yellow", "orange", "green", "lime", "blue", "purple", "brown", "cyan", "pink", "magenta"]);
type TextMark = NonNullable<RichNode["marks"]>[number];
function decoration(text: string, mark: TextMark): string {
    if (mark.type === "underline") return "<u>" + text + "</u>";
    if (mark.type !== "fgColor" && mark.type !== "bgColor") return text;
    const color = mark.attrs?.[mark.type];
    if (typeof color !== "string" || !colors.has(color)) return text;
    const property = mark.type === "fgColor" ? "color" : "background-color";
    return "<span style=\"" + property + ":" + (color === "light-gray" ? "lightgray" : color) + "\">" + text + "</span>";
}
function tableText(node: RichNode): string {
    let text = lines(node.text ?? "").map(html).join("<br>");
    const tags: Record<string, string> = { bold: "strong", italic: "em", strike: "s", code: "code" };
    for (const mark of Array.isArray(node.marks) ? node.marks : []) {
        if (!mark || typeof mark.type !== "string") continue;
        if (Object.hasOwn(tags, mark.type)) {
            const tag = tags[mark.type];
            text = "<" + tag + ">" + text + "</" + tag + ">";
        }
        else if (mark.type === "webLink") {
            const url = webAddress(mark.attrs?.href);
            if (url) text = "<a href=\"" + html(url) + "\">" + text + "</a>";
        }
        else text = decoration(text, mark);
    }
    return text;
}
function table(node: RichNode): string {
    if (node.type === "text") return tableText(node);
    if (node.type === "hardBreak") return "<br>";
    if (node.type === "formula") return "$" + html(String(node.attrs?.source ?? "")) + "$";
    const tags: Record<string, string> = { table: "table", tableRow: "tr", tableCell: "td", tableHeader: "th", paragraph: "p" };
    const tag = tags[node.type], body = node.content?.map(table).join("") ?? "";
    let spans = "";
    if (tag === "td" || tag === "th") for (const key of ["colspan", "rowspan"]) {
        const value = node.attrs?.[key];
        if (typeof value === "number" && Number.isSafeInteger(value) && value > 1) spans += " " + key + "=\"" + value + "\"";
    }
    return tag ? "<" + tag + spans + ">" + body + "</" + tag + ">" : body;
}
function anchor(id: string): string {
    return "<a id=\"block-" + html(id) + "\"></a>";
}

export function readingCopies(file: PackageFile, results: Map<string, string[]>, files: Map<string, string>): Map<string, string> {
    const { data, manifest } = file;
    const names = new Map<string, string>(), used = new Set<string>(), owners = new Map<string, string>();
    const pages = new Map(data.pages.map(page => [page.id, page])), blocks = new Map(data.blocks.map(block => [block.id, block]));
    const attachments = new Map(data.attachments.map(item => [item.id, item]));
    const external = new Map(manifest.external.map(link => [link.kind + ":" + link.id, link]));
    const language = get().settings.appearance.language, zone = resolveTimeZone(timeZone());
    const copies = new Map<string, string>();
    for (const page of pages.values()) {
        names.set(page.id, filename(page.title, used));
        const pending = [page.titleBlockId, ...page.children];
        for (const id of pending) {
            if (owners.has(id)) continue;
            owners.set(id, page.id);
            for (const child of blocks.get(id)?.children ?? []) pending.push(child);
        }
    }

    function reference(target: Target, label?: string): string {
        const { kind, id } = target, pageId = kind === "page" ? id : owners.get(id);
        const path = pageId && names.get(pageId);
        if (path) {
            const text = singleLine(label || (kind === "page" ? pages.get(id)!.title : blockText(blocks.get(id)!))).trim();
            return "[" + escapeText(text || t("shell.untitled")) + "](" + address(encodeURIComponent(path)) +
                (kind === "block" ? "#block-" + encodeURIComponent(id) : "") + ")";
        }
        const other = external.get(kind + ":" + id);
        const name = escapeText(singleLine(other?.name || label || id).trim());
        return other?.url ? "[" + name + "](" + address(other.url) + ")" : name + t("packageReading.outside");
    }

    function media(id: string, type = "file"): string {
        const item = attachments.get(id), name = singleLine(item?.originalName ?? id);
        if (!item || !files.has(id)) return escapeText(name) + " (" + t("packageReading.missing") + ")";
        const path = "../" + item.path.split("/").map(segment => address(encodeURIComponent(segment))).join("/");
        if (type === "video") return "<video controls src=\"" + html(path) + "\">" + html(name) + "</video>";
        return (type === "image" ? "!" : "") + "[" + escapeText(name) + "](" + path + ")";
    }

    function inline(node: InlineNode, flat = false): string {
        if (node.type === "hardBreak") return flat ? " " : "  \n";
        if (node.type === "formula") return "$" + node.attrs.source + "$";
        if (node.type === "inlineReference") return reference(node.attrs.target, node.attrs.label);
        const marks = node.marks ?? [];
        const source = flat || marks.some(mark => mark.type === "webLink") ? singleLine(node.text) : lines(node.text).join("\n");
        const emphasis = marks.some(mark => mark.type === "bold" || mark.type === "italic" || mark.type === "strike");
        const inner = emphasis ? source.trim() : source;
        if (!inner) return escapeText(source);
        const leading = source.length - source.trimStart().length, trailing = source.trimEnd().length;
        let text = escapeText(inner);
        if (marks.some(mark => mark.type === "code")) {
            const fence = ticks(inner, 1);
            text = fence + " " + inner + " " + fence;
        }
        for (const mark of marks) {
            const tag = mark.type;
            if (tag === "bold") text = "**" + text + "**";
            else if (tag === "italic") text = "*" + text + "*";
            else if (tag === "strike") text = "~~" + text + "~~";
            else if (tag === "webLink") {
                const url = webAddress(mark.attrs?.href);
                if (url) text = "[" + text + "](" + address(url) + ")";
            }
            else text = decoration(text, mark);
        }
        return emphasis ? escapeText(source.slice(0, leading)) + text + escapeText(source.slice(trailing)) : text;
    }

    function render(block: ContentBlock, page: PackagePage): string {
        const { type, payload } = block;
        if (type === "code") {
            const text = blockText(block), fence = ticks(text, 3);
            return fence + (payload.language ?? "") + "\n" + text + "\n" + fence;
        }
        if (type === "formula") return "$$\n" + blockText(block) + "\n$$";
        if (type === "table" && payload.table) return table(payload.table);
        if (type === "hr") return "---";
        if (type === "blocked_reference" && payload.target) return reference(payload.target, payload.referenceLabel);
        if (type === "view") {
            const title = payload.view?.name || t("packageReading.view");
            const list = results.get(page.id + ":" + block.id) ?? [];
            return ["**" + escapeText(title) + "**", ...list.filter(id => pages.has(id)).map(id => "- " + reference({ kind: "page", id }))].join("\n");
        }
        const prefix: Partial<Record<ContentBlock["type"], string>> = {
            heading_1: "## ", heading_2: "### ", heading_3: "#### "
        };
        const text = payload.inline.map(node => inline(node, prefix[type] !== undefined)).join("");
        if (payload.media) {
            const link = payload.media.fileId !== null ? media(payload.media.fileId, type)
                : escapeText(singleLine(payload.media.name)) + " (" + t("packageReading.missing") + ")";
            return text ? link + "\n\n" + text : link;
        }
        return (prefix[type] ?? "") + text;
    }

    function body(page: PackagePage, anchors: boolean): string {
        const output: string[] = [], seen = new Set<string>();
        type Frame = { ids: string[]; index: number; prefix: string; ordered: number; close?: string };
        const stack: Frame[] = [{ ids: page.children, index: 0, prefix: "", ordered: 0 }];
        while (stack.length) {
            const frame = stack[stack.length - 1], { prefix } = frame;
            if (frame.index >= frame.ids.length) {
                if (frame.close) output.push(prefix.trimEnd(), prefix + frame.close);
                stack.pop();
                continue;
            }
            const id = frame.ids[frame.index++], block = blocks.get(id)!;
            const target = anchors && !seen.has(id) ? anchor(id) : "";
            seen.add(id);
            const quote = block.type === "blockquote" || block.type === "callout";
            frame.ordered = block.type === "ordered_list" ? frame.ordered + 1 : 0;
            const marker = frame.ordered ? frame.ordered + ". " : block.type === "unordered_list" ? "- " : "";
            const content = render(block, page);
            let childPrefix = prefix, close: string | undefined;
            if (output.length) output.push(prefix.trimEnd());
            if (marker) {
                childPrefix += " ".repeat(marker.length);
                const [first, ...rest] = content.split("\n");
                output.push(prefix + marker + (target ? target + " " : "") + first);
                if (rest.length) output.push(prefixLines(rest.join("\n"), childPrefix));
            }
            else {
                if (target) output.push(prefix + target, prefix.trimEnd());
                if (quote) childPrefix += "> ";
                output.push(prefixLines((block.type === "callout" ? "**!** " : "") + content, childPrefix));
                if (!quote && block.children.length) {
                    output.push(prefix.trimEnd(), prefix + "<div style=\"margin-left: 2em\">");
                    close = "</div>";
                }
            }
            if (block.children.length) stack.push({ ids: block.children, index: 0, prefix: childPrefix, ordered: 0, close });
        }
        return output.join("\n");
    }

    for (const page of pages.values()) {
        const attrs = page.attributes;
        const title = singleLine(page.title).trim() || t("shell.untitled");
        const sections = ["# " + escapeText(title), anchor(page.titleBlockId)];
        const properties: string[] = [];
        for (const definition of data.definitions) {
            const { id, type, hidden, name } = definition, value = attrs[id];
            if (hidden || value == null || isEmpty(type, value) || id === "paper_files") continue;
            const list = Array.isArray(value) ? value : [value];
            const text = type === "page-link" || type === "page-links"
                ? list.map(id => reference({ kind: "page", id: String(id) })).join(", ")
                : type === "file" || type === "files" ? list.map(id => media(String(id))).join(", ")
                    : escapeText(libraryText(definition, value, language, zone, t, {}));
            if (text) properties.push("- **" + escapeText(singleLine(name).trim()) + "** " + text);
        }
        if (properties.length) sections.push(properties.join("\n"));
        if (page.kind === "paper") {
            if (Array.isArray(attrs.paper_files)) for (const id of attrs.paper_files) sections.push(media(String(id)));
            if (Array.isArray(attrs.paper_annotations) && attrs.paper_annotations.length) {
                sections.push("## " + t("packageReading.annotations"));
                for (const id of attrs.paper_annotations) {
                    const note = pages.get(String(id));
                    if (!note) continue;
                    const position = note.attributes.annotation_position;
                    if (record(position)) sections.push(t("packageReading.page", { page: String(position.page) }));
                    if (note.attributes.annotation_quote) sections.push(prefixLines(lines(String(note.attributes.annotation_quote)).map(escapeText).join("\n"), "> "));
                    sections.push("### " + reference({ kind: "page", id: note.id }));
                    if (note.children.length) sections.push(body(note, false));
                }
            }
        }
        if (page.children.length) sections.push(body(page, true));
        copies.set("reading/" + names.get(page.id), sections.join("\n\n"));
    }
    return copies;
}