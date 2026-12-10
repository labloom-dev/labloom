const accents: Record<string, string> = {
    "'": "\u0301", "\"": "\u0308", "\x60": "\u0300", "^": "\u0302", "~": "\u0303", "=": "\u0304", ".": "\u0307",
    u: "\u0306", v: "\u030c", H: "\u030b", c: "\u0327", k: "\u0328", r: "\u030a", b: "\u0331", d: "\u0323"
};
const commands: Record<string, string> = {
    textbackslash: "\\", textasciitilde: "~", textasciicircum: "^", textless: "<", textgreater: ">",
    textendash: "–", textemdash: "—", LaTeX: "LaTeX", TeX: "TeX",
    ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", ss: "ß", o: "ø", O: "Ø", l: "ł", L: "Ł", i: "ı", j: "ȷ",
    aa: "å", AA: "Å", "&": "&", "%": "%", "$": "$", "#": "#", "_": "_", "{": "{", "}": "}", "\\": "\\", " ": " "
};

export function latexText(value: string, verbatim = false): string {
    return value.replace(/\\(?:([uHvckrbd])(?![a-z])|(['"\x60^~=.]))\s*(?:\{\s*(\\?[a-z])\s*\}|(\\?[a-z]))|\\([a-z]+)(?:\{\}|[ \t]+)?|\\([^\r\n])|[{}]|---|--|~/gi,
        (match, letter: string, symbol: string, grouped: string, single: string, command: string, escaped: string) => {
            const accent = letter || symbol;
            if (accent && accents[accent]) {
                const base = grouped || single;
                return (base === "\\i" ? "i" : base === "\\j" ? "j" : base) + accents[accent];
            }
            if (command || escaped) return commands[command || escaped] ?? match;
            if (verbatim && match !== "{" && match !== "}") return match;
            return ({ "{": "", "}": "", "---": "—", "--": "–", "~": "\u00a0" })[match] ?? match;
        }).normalize("NFC").trim();
}

export function splitBibNames(value: string): string[] {
    const names: string[] = [];
    let depth = 0, start = 0;
    for (const match of value.matchAll(/\\.|[{}]|\s+and\s+/gi)) {
        const token = match[0];
        if (token === "{") depth++;
        else if (token === "}") depth--;
        else if (!depth && !token.startsWith("\\")) {
            names.push(value.slice(start, match.index).trim());
            start = match.index + token.length;
        }
    }
    names.push(value.slice(start).trim());
    return names.filter(Boolean);
}

export function bracedName(value: string): boolean {
    if (!value.startsWith("{") || !value.endsWith("}")) return false;
    let depth = 0;
    for (const match of value.matchAll(/\\.|[{}]/g)) {
        if (match[0] === "{") depth++;
        else if (match[0] === "}" && --depth === 0) return match.index === value.length - 1;
    }
    return false;
}