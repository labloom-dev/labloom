import { type MermaidConfig } from "mermaid";

export type DiagramImage = { src: string; width: number; height: number; title: string };
type Result = { image: DiagramImage } | { error: string } | { externalImage: true };
type Theme = { dark: boolean; font: string; size: number; text: string; surface: string; accent: string; border: string; secondary: string };
type Request = { source: string; theme: Theme; current: () => boolean; accept: (result: Result) => void };

const queue: Request[] = [];
const cache = new Map<string, Result>();
let running = false;
let id = 0;

export function diagramTheme(element: Element): Theme {
    const css = getComputedStyle(element);
    const color = (name: string): string => css.getPropertyValue("--ui-" + name).trim();
    return { dark: document.documentElement.dataset.theme === "dark", font: color("font-family"), size: parseFloat(css.fontSize),
        text: color("text"), surface: color("surface-panel"), accent: color("accent"), border: color("border-input"), secondary: color("surface-popup") };
}

const observers = new Set<() => void>();
const themeObserver = new MutationObserver(() => {
    for (const change of observers) change();
});
export function observeDiagramTheme(change: () => void): () => void {
    if (!observers.size) themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style"] });
    observers.add(change);
    return () => {
        observers.delete(change);
        if (!observers.size) themeObserver.disconnect();
    };
}

export function queueDiagram(request: Request): void {
    queue.push(request);
    if (running) return;
    running = true;
    requestAnimationFrame(() => void next());
}

async function next(): Promise<void> {
    let request = queue.shift();
    while (request && !request.current()) request = queue.shift();
    if (!request) {
        running = false;
        return;
    }
    try {
        const { source, theme } = request;
        const key = JSON.stringify([source, theme]);
        let result = cache.get(key);
        if (!result) {
            result = await render(source, theme);
            if (cache.size >= 96) cache.delete(cache.keys().next().value!);
            cache.set(key, result);
        }
        if (request.current()) request.accept(result);
    }
    finally {
        requestAnimationFrame(() => void next());
    }
}

function decodeResourceSyntax(source: string): string {
    const decoded = new DOMParser().parseFromString("<textarea>" + source.replace(/</gu, "&lt;").replace(/>/gu, "&gt;") + "</textarea>", "text/html")
        .querySelector("textarea")!.value;
    return decoded.replace(/\/\*[\s\S]*?\*\//gu, "")
        .replace(/\\(?:u([\da-f]{4})|U([\da-f]{8})|x([\da-f]{2}))/gu, (raw, short, long, byte) => {
            const point = parseInt(short ?? long ?? byte, 16);
            return point <= 0x10ffff ? String.fromCodePoint(point) : raw;
        }).replace(/\\([\da-f]{1,6})\s?|\\([^\r\n])|\\\r?\n/giu, (_match, hex, literal) => {
            const value = hex && parseInt(hex, 16);
            return value && value <= 0x10ffff ? String.fromCodePoint(value) : literal ?? "";
        });
}

const resource = /\b(?:img|image)\s*["']?\s*:|@import\b|\b(?:image-set|image|src)\s*\(|\burl\s*\((?!\s*["']?#)/iu;

function hasResource(text: string): boolean {
    return resource.test(text) || resource.test(decodeResourceSyntax(text));
}

function externalImages(source: string): boolean {
    const decoded = decodeResourceSyntax(source);
    return resourceRegions(source) || decoded !== source && resourceRegions(decoded);
}

function resourceRegions(text: string): boolean {
    if (/<(?:img|image|source|use|video|audio|object|link|iframe)\b/iu.test(text)) return true;
    for (const tag of text.matchAll(/<[a-z][\w:-]*\b(?:"[^"]*"|'[^']*'|[^'">])*?>/giu)) {
        const css = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/iu.exec(tag[0]);
        if (css && hasResource(css[1] ?? css[2] ?? css[3])) return true;
    }
    const frontmatter = /^\s*---[^\S\r\n]*\r?\n([\s\S]*?)^---[^\S\r\n]*$/mu.exec(text);
    if (frontmatter?.index === 0 && hasResource(frontmatter[1])) return true;
    for (const directive of text.matchAll(/%%\{([\s\S]*?)\}%%/gu)) {
        if (hasResource(directive[1])) return true;
    }
    // Inspect resource-bearing syntax while preserving quoted values and nested braces.
    const quoted = /"(?:\\[\s\S]|[^"\\])*"|(?<![\p{L}\p{N}])'(?:\\[^\r\n]|[^'\\\r\n])*'/gu;
    const syntax = text.replace(quoted, value => " ".repeat(value.length));
    for (const style of syntax.matchAll(/(?:^|[;\n])[^\S\r\n]*(?:style|classDef|linkStyle)\s+[^;\r\n]*/giu)) {
        if (hasResource(text.slice(style.index, style.index + style[0].length))) return true;
    }
    let covered = 0;
    for (const start of syntax.matchAll(/@\s*\{/gu)) {
        if (start.index < covered) continue;
        const offset = start.index + start[0].length;
        let end = offset, depth = 1;
        while (end < syntax.length && depth) {
            const char = syntax[end++];
            if (char === "{") depth++;
            if (char === "}") depth--;
        }
        const attributes = text.slice(offset, end);
        covered = end;
        if (hasResource(attributes) || /[&*][\w-]+\s*:|https?:|\/\//iu.test(attributes)) return true;
    }
    return false;
}

async function render(source: string, theme: Theme): Promise<Result> {
    if (externalImages(source)) return { externalImage: true };
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;inset:0;visibility:hidden;pointer-events:none;contain:layout style";
    const config: MermaidConfig = {
        startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, htmlLabels: false,
        maxTextSize: Number.MAX_SAFE_INTEGER, theme: "base", fontFamily: theme.font, fontSize: theme.size,
        themeVariables: { darkMode: theme.dark, fontFamily: theme.font, fontSize: `${theme.size}px`,
            background: theme.secondary, mainBkg: theme.surface, primaryColor: theme.surface, primaryTextColor: theme.text,
            primaryBorderColor: theme.border, textColor: theme.text, lineColor: theme.text, secondaryColor: theme.secondary,
            secondaryTextColor: theme.text, tertiaryColor: theme.secondary, tertiaryTextColor: theme.text,
            actorBkg: theme.surface, actorTextColor: theme.text, actorBorder: theme.border, signalColor: theme.text,
            signalTextColor: theme.text, labelTextColor: theme.text, titleColor: theme.text, taskTextColor: theme.text,
            taskTextOutsideColor: theme.text, activeTaskBkgColor: theme.accent, taskBkgColor: theme.surface, taskBorderColor: theme.accent },
        secure: ["secure", "startOnLoad", "securityLevel", "suppressErrorRendering", "maxTextSize", "maxEdges", "dompurifyConfig",
            "htmlLabels", "flowchart", "fontFamily", "fontSize", "theme", "themeCSS", "themeVariables"]
    };
    try {
        const { default: mermaid } = await import("mermaid");
        await document.fonts.ready;
        mermaid.initialize(config);
        document.body.append(host);
        const { svg } = await mermaid.render(`labloom-diagram-${++id}`, source, host);
        const documentSVG = new DOMParser().parseFromString(svg, "image/svg+xml");
        const element = documentSVG.documentElement as unknown as SVGSVGElement;
        const { width, height } = element.viewBox?.baseVal ?? {};
        if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height)) throw new Error("Missing diagram dimensions");
        element.setAttribute("width", String(width));
        element.setAttribute("height", String(height));
        element.style.removeProperty("max-width");
        element.style.removeProperty("background");
        element.style.removeProperty("background-color");
        const titleId = element.getAttribute("aria-labelledby");
        const title = (titleId ? documentSVG.getElementById(titleId)?.textContent : element.querySelector("title")?.textContent)?.trim() ?? "";
        const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(element));
        return { image: { src, width, height, title } };
    }
    catch (error) {
        return { error: (error instanceof Error ? error.message : String(error)).trim() };
    }
    finally {
        host.remove();
    }
}