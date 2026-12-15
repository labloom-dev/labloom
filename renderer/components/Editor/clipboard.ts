import { omit } from "../../../shared/utils/omit";
import { DOMParser as DocumentParser, Fragment, Slice, type Node as DocNode, type Schema } from "@tiptap/pm/model";
import { type EditorState, type Transaction } from "@tiptap/pm/state";
import { record, validUUID } from "../../../shared/attrs/values";
import { LabloomError } from "../../../shared/failure";
import { type MediaFile } from "../../../shared/content/media";
import { type BlockMedia, type ContentBlock, type InlineNode } from "../../../shared/types/content";
import { blockText, validFormulaSource } from "../../../shared/content/blocks";
import { blankBlock, blockData, codeLines, documentEdit, kindOf, subtree, type DocumentEdit } from "./document";
import { clipboardRows, copyBlocks, insertClipboardRows, located, syncInsert, wholeBlocks } from "./transactions";

export type BlockClipboard = {
    workspaceId: string;
    slice: Slice;
    ids: string[];
    files?: Record<string, MediaFile>;
};

export function formulaClipboardText(slice: Slice): string | undefined {
    let containsFormula = false;
    slice.content.descendants(node => {
        if (node.type.name === "formula" || node.type.name === "formulaBlock") containsFormula = true;
        return !containsFormula;
    });
    if (!containsFormula) return;
    function serialize(node: DocNode, standalone: boolean): string {
        if (node.type.name === "formulaBlock") {
            const text = blockText(blockData(node));
            return standalone ? text : "$$\n" + text + "\n$$";
        }
        if (node.type.name === "formula") return `$${node.attrs.source}$`;
        if (node.type.name === "hardBreak") return "\n";
        if (node.isText) return node.text!;
        return node.content.content.map(child => serialize(child, false)).join(node.inlineContent ? "" : "\n");
    }
    return slice.content.content.map(node => serialize(node, slice.content.childCount === 1)).join("\n");
}

type FormulaMode = "display" | "inline" | "literal";
const displaySelector = "[data-kind=formula]";
const ignoredHTML = "title,script,style,iframe,object,embed,template,[hidden]";
const preformattedHTML = "pre,[data-code-line]";
const whiteSpaceValues = new Set(["pre", "pre-wrap", "pre-line", "break-spaces"]);

export function cleanClipboardHTML(root: ParentNode): boolean {
    root.querySelectorAll(ignoredHTML).forEach(element => element.remove());
    let removed = false;
    for (const table of root.querySelectorAll("table")) {
        for (const row of Array.from(table.rows)) {
            if (row.cells.length) continue;
            row.remove();
            removed = true;
        }
        if (!table.rows.length) {
            table.replaceWith(...Array.from(table.caption?.childNodes ?? []));
            removed = true;
        }
    }
    return removed;
}

function preservesWhitespace(element: Element | null, inherited = false): boolean {
    for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor.matches(preformattedHTML)) return true;
        if (ancestor instanceof HTMLElement && ancestor.style.whiteSpace) return whiteSpaceValues.has(ancestor.style.whiteSpace);
    }
    return inherited;
}

function isPreformattedSelection(root: HTMLElement): boolean {
    // Documents such as Google Docs also style ordinary text as preformatted, so block structure takes precedence.
    if (root.querySelector("table,img,math,li,p,h1,h2,h3,h4,h5,h6,blockquote,[data-formula-source]," + displaySelector)) return false;
    if (!preservesWhitespace(root) && !Array.from(root.querySelectorAll(preformattedHTML + ",[style]")).some(element => preservesWhitespace(element))) return false;
    const text = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (text.nextNode()) {
        const node = text.currentNode;
        if (node.textContent?.trim() && !preservesWhitespace(node.parentElement)) return false;
    }
    return true;
}

export function normalizeFormulaHTML(root: HTMLElement | DocumentFragment, mode: FormulaMode): boolean {
    const doc = root.ownerDocument;
    let hasFormula = !!root.querySelector("[data-formula-source]," + displaySelector);
    function formulaMode(element: Element | null): FormulaMode {
        if (mode === "literal" || element?.closest("pre")) return "literal";
        return element?.closest("table") ? "inline" : mode;
    }
    function replace(element: Element, source: string, display: boolean): void {
        const current = formulaMode(element), literal = current === "literal", displayAllowed = current === "display";
        if (literal || (!display || !displayAllowed) && !validFormulaSource(source)) {
            element.replaceWith(doc.createTextNode(`$${source}$`));
            return;
        }
        if (display && displayAllowed) {
            const block = doc.createElement("div");
            block.dataset.kind = "formula";
            for (const sourceLine of source.split(/\r\n?|\n/u)) {
                const line = doc.createElement("div");
                line.dataset.codeLine = "";
                line.textContent = sourceLine;
                block.append(line);
            }
            element.replaceWith(block);
        }
        else {
            const inline = doc.createElement("span");
            inline.dataset.formulaSource = source;
            inline.textContent = `$${source}$`;
            element.replaceWith(inline);
        }
    }
    for (const element of root.querySelectorAll<HTMLElement>(displaySelector)) {
        if (formulaMode(element) !== "display")
            replace(element, [...element.querySelectorAll("[data-code-line]")].map(line => line.textContent).join("\n"), true);
    }
    for (const element of root.querySelectorAll<HTMLElement>("[data-formula-source]")) {
        if (formulaMode(element) === "literal") replace(element, element.dataset.formulaSource!, false);
    }
    for (const annotation of root.querySelectorAll("annotation[encoding=\"application/x-tex\"]")) {
        const math = annotation.closest("math"), source = annotation.textContent;
        if (!math || !root.contains(math) || !source) continue;
        const outer = math.closest(".katex-display,mjx-container,.MathJax_Display") ?? math.closest(".katex") ?? math;
        const display = math.getAttribute("display") === "block" || outer.matches(".katex-display,.MathJax_Display,mjx-container[display=true]");
        replace(outer, source, display);
        hasFormula = true;
    }
    if (mode === "literal" || !root.textContent?.includes("$")) return hasFormula;
    const walk = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const text: Text[] = [];
    while (walk.nextNode()) text.push(walk.currentNode as Text);
    for (const node of text) {
        if (node.parentElement?.closest("code,style,script,math,[data-formula-source]," + displaySelector) || preservesWhitespace(node.parentElement)) continue;
        const matches = node.data.matchAll(/(?<![\\$])(?:\$\$([\s\S]+?)\$\$(?!\$)|\$(?![\s$])([^$\r\n]+?)(?<![\s\\])\$(?!\$))/gu);
        let start = 0;
        for (const match of matches) {
            const source = match[1] ?? match[2];
            if (match[1] === undefined && !validFormulaSource(source)) continue;
            const placeholder = doc.createElement("span");
            node.before(node.data.slice(start, match.index), placeholder);
            replace(placeholder, source, match[1] !== undefined);
            start = match.index + match[0].length;
            hasFormula = true;
        }
        if (start) node.data = node.data.slice(start);
    }
    return hasFormula;
}

type RowKind = "paragraph" | "blockquote" | "ordered_list" | "unordered_list";
type TextRow = { kind: RowKind; content: DocumentFragment; preserve: boolean; insideBlock: boolean };
type HTMLRow = TextRow
    | { kind: "formula" | "code" | "table"; element: Element }
    | { kind: "image"; url: string };
const htmlSections = "address,article,aside,blockquote,center,dd,details,dialog,div,dl,dt,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hgroup,hr,li,main,menu,nav,ol,p,section,summary,ul";

function rowElements(root: HTMLElement | DocumentFragment, images?: ReadonlyMap<Element, string>): HTMLRow[] {
    const rows: HTMLRow[] = [];
    function split(container: Element | DocumentFragment, kind: RowKind): void {
        const range = container.ownerDocument.createRange();
        const preserve = container instanceof Element && preservesWhitespace(container);
        range.selectNodeContents(container);
        function append(): void {
            const insideBlock = container !== root && range.startContainer === container && range.startOffset === 0
                && range.endContainer === container && range.endOffset === container.childNodes.length;
            if (range.collapsed && !(preserve && insideBlock)) return;
            const content = range.cloneContents();
            for (let ancestor: Node | null = range.commonAncestorContainer; ancestor && ancestor !== container; ancestor = ancestor.parentNode) {
                // A range wholly inside an inline wrapper does not clone that wrapper.
                if (!(ancestor instanceof Element)) continue;
                const wrapper = ancestor.cloneNode(false) as Element;
                wrapper.append(content);
                content.append(wrapper);
            }
            rows.push({ kind, content, preserve, insideBlock });
        }
        function visit(element: Element): void {
            const url = images?.get(element);
            const formula = element.matches(displaySelector);
            const tag = element.tagName;
            if (!url && !formula && tag !== "TABLE" && tag !== "PRE" && !element.matches(htmlSections)) {
                for (const child of element.children) visit(child);
                return;
            }
            range.setEndBefore(element);
            append();
            if (url) rows.push({ kind: "image", url });
            else if (formula) rows.push({ kind: "formula", element });
            else if (tag === "PRE") rows.push({ kind: "code", element });
            else if (tag === "TABLE") appendTable(element);
            else {
                const next = tag === "LI" ? element.closest("ol,ul,menu")?.tagName === "OL" ? "ordered_list" : "unordered_list"
                    : tag === "BLOCKQUOTE" ? "blockquote" : kind;
                split(element, next);
            }
            range.setEnd(container, container.childNodes.length);
            range.setStartAfter(element);
        }
        for (const element of container.children) visit(element);
        append();
    }
    function appendTable(table: Element): void {
        const caption = table.querySelector(":scope > caption");
        if (caption) split(caption, "paragraph");
        rows.push({ kind: "table", element: table });
        // Cells accept text and math. Keep nested tables and imported images beside their containing table.
        for (const element of table.querySelectorAll("table,img")) {
            if (caption?.contains(element) || element.parentElement?.closest("table") !== table) continue;
            const url = images?.get(element);
            if (url) rows.push({ kind: "image", url });
            else if (element.tagName === "TABLE") appendTable(element);
        }
    }
    split(root, "paragraph");
    return rows;
}

export type WebPart = { row: DocNode } | { url: string };

function textRows(schema: Schema, parser: DocumentParser, row: TextRow): DocNode[] {
    const { content, preserve, insideBlock } = row;
    const doc = content.ownerDocument;
    const held: string[] = [];
    let marker = "\ue000";
    const original = content.textContent ?? "";
    while (original.includes(marker)) marker += "\ue001";
    // Keep literal text through the inline parser without changing how it handles neighboring HTML.
    const walker = doc.createTreeWalker(content, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    const literal: (Text | HTMLBRElement)[] = [];
    const preformattedStyles: CSSStyleDeclaration[] = [];
    while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node instanceof HTMLElement && whiteSpaceValues.has(node.style.whiteSpace)) preformattedStyles.push(node.style);
        if (node instanceof Text && preservesWhitespace(node.parentElement, preserve)
            || node instanceof HTMLBRElement && preservesWhitespace(node, preserve)) literal.push(node);
    }
    for (const style of preformattedStyles) style.removeProperty("white-space");
    for (const node of literal) {
        held.push(node instanceof Text ? node.data : "\n");
        node.replaceWith(doc.createTextNode(marker + (held.length - 1) + "\ue002"));
    }
    const field = parser.parse(content, { topNode: schema.nodes.blockBody.create() });
    if (!insideBlock && !held.length && field.content.content.every(node => node.type.name === "hardBreak")) return [];
    const lines: DocNode[][] = [[]];
    const token = new RegExp(marker + "(\\d+)\ue002", "gu");
    for (const node of field.content.content) {
        if (!node.isText) {
            lines.at(-1)!.push(node.type.name === "formula" ? node.mark([]) : node);
            continue;
        }
        const text = held.length ? node.text!.replace(token, (_, index) => held[Number(index)]) : node.text!;
        for (const [index, line] of text.split(/\r\n?|\n/u).entries()) {
            if (index) lines.push([]);
            if (line) lines.at(-1)!.push(schema.text(line, node.marks));
        }
    }
    if (lines.length > 1 && lines.every(line => !line.length)) lines.pop();
    if (!field.content.size && !(insideBlock && preserve)) return [];
    const block = blankBlock(schema, row.kind);
    return lines.map(line => block.copy(Fragment.from(block.firstChild!.copy(Fragment.fromArray(line)))));
}

export function htmlRows(schema: Schema, root: HTMLElement | DocumentFragment, images?: ReadonlyMap<Element, string>): WebPart[] {
    const parts: WebPart[] = [], parser = DocumentParser.fromSchema(schema);
    function unmarkFormulas(node: DocNode): DocNode {
        if (node.type.name === "formula") return node.mark([]);
        return node.childCount ? node.copy(Fragment.fromArray(node.content.content.map(unmarkFormulas))) : node;
    }
    for (const row of rowElements(root, images)) {
        if (row.kind === "image") parts.push({ url: row.url });
        else if ("content" in row) for (const node of textRows(schema, parser, row)) parts.push({ row: node });
        else if (row.kind === "formula") {
            const source = [...row.element.querySelectorAll("[data-code-line]")].map(line => line.textContent).join("\n");
            parts.push({ row: blankBlock(schema, "formula", source) });
        }
        else if (row.kind === "code") {
            const field = parser.parse(row.element, { topNode: schema.nodes.blockBody.create(), preserveWhitespace: "full" });
            parts.push({ row: blankBlock(schema, "code", field.textBetween(0, field.content.size, "", "\n")) });
        }
        else {
            const container = root.ownerDocument.createDocumentFragment(), table = row.element.cloneNode(true) as Element;
            table.querySelectorAll("table,caption,img").forEach(element => element.remove());
            container.append(table);
            // A bounded top node prevents the parser from opening a table or fitting its cells into the page.
            parts.push({ row: unmarkFormulas(parser.parse(container, { topNode: schema.nodes.pageTable.create() })) });
        }
    }
    return parts;
}

export function pasteHTML(state: EditorState, html: string, plain: string): Transaction | undefined {
    const plainRows = (): Transaction => clipboardRows(state, plain.replace(/\r\n?/gu, "\n").split("\n").map(text => ({ text, kind: "paragraph" })));
    if (!html) return located(state)?.node.type.name !== "pageTable" && /[\r\n]/u.test(plain) ? plainRows() : undefined;
    const root = new DOMParser().parseFromString(html, "text/html").body, loc = located(state);
    const removedEmptyTables = cleanClipboardHTML(root);
    const kind = loc && kindOf(loc.node), field = state.selection.$from.parent;
    if (kind === "paragraph" && /[\r\n]/u.test(plain) && isPreformattedSelection(root)) return plainRows();
    const table = !!root.querySelector("table"), media = loc?.node.type.name === "mediaBlock";
    if (removedEmptyTables && !root.firstElementChild && !root.textContent?.trim()) return state.tr;
    const confined = kind === "table" || !table && (kind === "title" || media);
    const formula = normalizeFormulaHTML(root, confined ? kind === "title" ? "literal" : "inline" : "display");
    if (kind === "table" && (!formula || table)) return formula || removedEmptyTables ? state.tr.replaceSelection(DocumentParser.fromSchema(state.schema)
        .parseSlice(root, { context: state.selection.$from })).scrollIntoView() : undefined;
    const rows = htmlRows(state.schema, root).flatMap(part => "row" in part ? [part.row] : []);
    if (!rows.length) {
        if (removedEmptyTables) return state.tr;
        return root.textContent?.trim() && /[\r\n]/u.test(plain) ? plainRows() : undefined;
    }
    const multiple = rows.length > 1 || rows.some(row => ["ordered_list", "unordered_list"].includes(kindOf(row))) || /[\r\n]/u.test(plain);
    if (field.inlineContent && (formula && confined || !multiple && kindOf(rows[0]) === "paragraph")) {
        const inline = Fragment.fromArray(rows.flatMap((row, index) => {
            const start = index ? [state.schema.nodes.hardBreak.create()] : [];
            if (row.type.name === "pageBlock") return start.concat(row.firstChild!.content.content);
            const text = row.textBetween(0, row.content.size, "\n");
            return text ? start.concat(state.schema.text(text)) : start;
        }));
        return state.tr.replaceSelection(new Slice(inline, 0, 0)).scrollIntoView();
    }
    if (media && !table) {
        return clipboardRows(state, rows.map(row => ({ text: row.textContent, kind: "paragraph" })));
    }
    if (media && loc) return state.tr.insert(loc.pos + loc.node.nodeSize, rows).scrollIntoView();
    const blocks = multiple ? rows.map(row => {
        if (row.type.name !== "pageBlock") return row;
        const body = row.firstChild!, text = Fragment.fromArray(body.content.content.map(node => node.mark([])));
        return row.copy(Fragment.from(body.copy(text)));
    }) : rows;
    return insertClipboardRows(state, blocks);
}

export function clipboardMedia(slice: Slice): string[] {
    const ids = new Set<string>();
    slice.content.descendants(node => {
        if (node.type.name === "mediaBlock" && validUUID(node.attrs.media?.fileId)) ids.add(node.attrs.media.fileId);
        return node.type.name === "pageBlock";
    });
    return [...ids];
}

export function writeClipboard(workspaceId: string, slice: Slice, media?: Record<string, MediaFile>): string | null {
    if (!wholeBlocks(slice)) return null;
    const files = media && clipboardMedia(slice).flatMap(id => media[id] ? [[id, media[id]]] : []);
    return JSON.stringify({ workspaceId, slice: slice.toJSON(), ...(files?.length ? { files: Object.fromEntries(files) } : {}) });
}

export function readClipboard(schema: Schema, text: string): BlockClipboard | null {
    try {
        const value: unknown = JSON.parse(text);
        if (!record(value) || typeof value.workspaceId !== "string") return null;
        // Clipboard payloads from older versions stored code in a generic pageBlock.
        function upgrade(node: unknown): void {
            if (!record(node)) return;
            if (node.type === "pageBlock" && record(node.attrs) && node.attrs.kind === "code") {
                node.type = "codeBlock";
                const body = Array.isArray(node.content) && node.content[0];
                node.content = codeLines((body?.content ?? []) as InlineNode[]);
            }
            if (Array.isArray(node.content)) node.content.forEach(upgrade);
        }
        upgrade(value.slice);
        const slice = Slice.fromJSON(schema, value.slice);
        if (!wholeBlocks(slice)) return null;
        const ids = slice.content.content.map(node => node.attrs.blockId as string);
        const files = record(value.files) ? Object.fromEntries(Object.entries(value.files).filter(([id, file]) => validUUID(id)
            && record(file) && file.id === id && typeof file.path === "string" && typeof file.originalName === "string"
            && typeof file.mediaType === "string" && typeof file.size === "number")) as Record<string, MediaFile> : undefined;
        return ids.every(validUUID) ? { workspaceId: value.workspaceId, slice, ids, files } : null;
    }
    catch {
        return null;
    }
}

export function remapClipboardMedia(slice: Slice, files: Map<string, BlockMedia>): Slice {
    function remap(content: Fragment): Fragment {
        return Fragment.fromArray(content.content.map(node => {
            if (node.type.name === "pageBlock") return node.copy(remap(node.content));
            const media = node.type.name === "mediaBlock" && files.get(node.attrs.media?.fileId);
            if (!media) return node;
            const display = omit(node.attrs.media, "fileId", "name");
            return node.type.create({ ...node.attrs, media: { ...display, ...media } }, node.content, node.marks);
        }));
    }
    return new Slice(remap(slice.content), slice.openStart, slice.openEnd);
}

/** Plan one atomic paste; only containers are written for a synchronous paste. */
export function pasteBlocks(state: EditorState, clipboard: BlockClipboard, current?: ContentBlock[]): { edit: DocumentEdit; selection: number } {
    const blocks = new Map(current?.map(block => [block.id, block]));
    const tree = Object.fromEntries(blocks);
    const slice = current
        ? new Slice(Fragment.fromArray(clipboard.ids.map(id => state.schema.nodeFromJSON(subtree(id, tree)))), 0, 0)
        : copyBlocks(clipboard.slice);
    const transaction = state.tr.replaceSelection(slice).setMeta("workspace.paste", true);
    if (current) transaction.setMeta(syncInsert, [...blocks.keys()]);
    const next = state.applyTransaction(transaction).state;
    const edit = documentEdit(state.doc, next.doc);
    if (current) {
        for (const block of edit.blocks) {
            const original = blocks.get(block.id);
            if (original && JSON.stringify(original.children) !== JSON.stringify(block.children)) throw new LabloomError({ kind: "block-cycle" });
        }
        edit.blocks = edit.blocks.filter(block => !blocks.has(block.id));
    }
    return { edit, selection: next.selection.from };
}