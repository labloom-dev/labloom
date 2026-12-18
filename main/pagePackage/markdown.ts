import { libraryText } from "../../shared/attrs/format";
import { isEmpty, record } from "../../shared/attrs/values";
import { resolveTimeZone } from "../../shared/content/time";
import { blockText } from "../../shared/content/blocks";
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
function filename(title: string, used: Set<string>): string {
    const base = title.replace(/[<>:"/\\|?*\p{Cc}]/gu, "").trim().replace(/[. ]+$/, "") || t("shell.untitled");
    const reserved = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;
    let name = base, index = 2;
    while (reserved.test(name) || used.has(name.toLowerCase())) {
        name = base.replace(/^([^.]*)/, "$1 (" + index++ + ")");
    }
    used.add(name.toLowerCase());
    return name + ".md";
}
function ticks(text: string, min: number): string {
    let length = min;
    for (const match of text.matchAll(/`+/g)) length = Math.max(length, match[0].length + 1);
    return "`".repeat(length);
}
function address(value: string): string {
    return value.replace(/[()<>\s\\"]/g, char => encodeURIComponent(char).replace("(", "%28").replace(")", "%29"));
}
function table(node: RichNode): string {
    if (node.type === "text") return html(node.text ?? "");
    if (node.type === "hardBreak") return "<br>";
    if (node.type === "formula") return "$" + html(String(node.attrs?.source ?? "")) + "$";
    const tags: Record<string, string> = { table: "table", tableRow: "tr", tableCell: "td", tableHeader: "th", paragraph: "p" };
    const tag = tags[node.type], body = node.content?.map(table).join("") ?? "";
    return tag ? "<" + tag + ">" + body + "</" + tag + ">" : body;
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
            const text = label || (kind === "page" ? pages.get(id)?.title : blockText(blocks.get(id)!)) || t("shell.untitled");
            return "[" + escapeText(text) + "](" + address(encodeURIComponent(path)) + (kind === "block" ? "#block-" + id : "") + ")";
        }
        const other = external.get(kind + ":" + id);
        const name = escapeText(other?.name || label || id);
        return other?.url ? "[" + name + "](" + address(other.url) + ")" : name + t("packageReading.outside");
    }

    function media(id: string, type = "file"): string {
        const item = attachments.get(id), name = item?.originalName ?? id;
        if (!item || !files.has(id)) return escapeText(name) + " (" + t("packageReading.missing") + ")";
        const path = "../" + item.path.split("/").map(segment => address(encodeURIComponent(segment))).join("/");
        if (type === "video") return "<video controls src=\"" + html(path) + "\">" + html(name) + "</video>";
        return (type === "image" ? "!" : "") + "[" + escapeText(name) + "](" + path + ")";
    }

    function inline(node: InlineNode): string {
        if (node.type === "hardBreak") return "  \n";
        if (node.type === "formula") return "$" + node.attrs.source + "$";
        if (node.type === "inlineReference") return reference(node.attrs.target, node.attrs.label);
        let text = escapeText(node.text);
        for (const mark of node.marks ?? []) {
            const tag = mark.type;
            if (tag === "code") {
                const fence = ticks(node.text, 1);
                text = fence + " " + node.text + " " + fence;
            }
            if (tag === "bold") text = "**" + text + "**";
            if (tag === "italic") text = "*" + text + "*";
            if (tag === "strike") text = "~~" + text + "~~";
            if (tag === "underline") text = "<u>" + text + "</u>";
            if (tag === "webLink") text = "[" + text + "](" + address(String(mark.attrs?.href)) + ")";
            if (tag === "fgColor" || tag === "bgColor") text = "<span style=\"" + (tag === "fgColor" ? "color" : "background-color") +
                ":" + html(String(mark.attrs?.[tag])) + "\">" + text + "</span>";
        }
        return text;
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
        if (payload.media) return payload.media.fileId !== null ? media(payload.media.fileId, type)
            : escapeText(payload.media.name) + " (" + t("packageReading.missing") + ")";
        const text = payload.inline.map(inline).join("");
        if (type === "blockquote" || type === "callout") return text.replace(/^/gm, type === "callout" ? "> **!** " : "> ");
        const prefix: Partial<Record<ContentBlock["type"], string>> = {
            heading_1: "## ", heading_2: "### ", heading_3: "#### ", ordered_list: "1. ", unordered_list: "- "
        };
        return (prefix[type] ?? "") + text;
    }

    function body(page: PackagePage, anchors: boolean): string[] {
        const output: string[] = [], seen = new Set<string>();
        const stack = page.children.map(id => ({ id, indent: "" })).reverse();
        while (stack.length) {
            const { id, indent } = stack.pop()!, block = blocks.get(id)!;
            if (anchors && !seen.has(id)) output.push(indent + "<a id=\"block-" + id + "\"></a>");
            seen.add(id);
            output.push(render(block, page).replace(/^/gm, indent));
            const next = block.type === "unordered_list" || block.type === "ordered_list" ? indent + "    " : indent;
            for (let i = block.children.length - 1; i >= 0; i--) stack.push({ id: block.children[i], indent: next });
        }
        return output;
    }

    for (const page of pages.values()) {
        const attrs = page.attributes;
        const lines = ["# " + escapeText(page.title || t("shell.untitled")), "<a id=\"block-" + page.titleBlockId + "\"></a>"];
        const properties: string[] = [];
        for (const definition of data.definitions) {
            const { id, type, hidden, name } = definition, value = attrs[id];
            if (hidden || value == null || isEmpty(type, value) || id === "paper_files") continue;
            const list = Array.isArray(value) ? value : [value];
            const text = type === "page-link" || type === "page-links"
                ? list.map(id => reference({ kind: "page", id: String(id) })).join(", ")
                : type === "file" || type === "files" ? list.map(id => media(String(id))).join(", ")
                    : escapeText(libraryText(definition, value, language, zone, t, {}));
            if (text) properties.push("- **" + escapeText(name) + "** " + text);
        }
        if (properties.length) lines.push(properties.join("\n"));
        if (page.kind === "paper") {
            if (Array.isArray(attrs.paper_files)) for (const id of attrs.paper_files) lines.push(media(String(id)));
            if (Array.isArray(attrs.paper_annotations) && attrs.paper_annotations.length) {
                lines.push("## " + t("packageReading.annotations"));
                for (const id of attrs.paper_annotations) {
                    const note = pages.get(String(id));
                    if (!note) continue;
                    const position = note.attributes.annotation_position;
                    if (record(position)) lines.push(t("packageReading.page", { page: String(position.page) }));
                    if (note.attributes.annotation_quote) lines.push("> " + escapeText(String(note.attributes.annotation_quote)));
                    lines.push("### " + reference({ kind: "page", id: note.id }));
                    for (const text of body(note, false)) lines.push(text);
                }
            }
        }
        for (const text of body(page, true)) lines.push(text);
        copies.set("reading/" + names.get(page.id), lines.join("\n\n"));
    }
    return copies;
}