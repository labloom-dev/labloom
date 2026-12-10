const months = [
    "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"
];
export const monthMacros = months.map(month => month.slice(0, 3).toLowerCase());

export type BibTeXEntry = { type: string; key: string; raw: string; line: number; fields: Record<string, string> };
type BibTeXProblem = { key: string; line: number };

class Reader {
    constructor(readonly source: string, public position: number, readonly macros: Map<string, string>) {}

    skip(): void {
        const pattern = /(?:\s+|%[^\r\n]*)*/y;
        pattern.lastIndex = this.position;
        this.position += pattern.exec(this.source)?.[0].length ?? 0;
    }

    accept(value: string): boolean {
        this.skip();
        if (!this.source.startsWith(value, this.position)) return false;
        this.position += value.length;
        return true;
    }

    expect(value: string): void {
        if (!this.accept(value)) throw new SyntaxError("Expected " + value);
    }

    word(pattern: RegExp): string {
        this.skip();
        pattern.lastIndex = this.position;
        const match = pattern.exec(this.source);
        if (!match) throw new SyntaxError("Expected a BibTeX token");
        this.position += match[0].length;
        return match[0];
    }

    group(opening: string, closing: string): string {
        const start = this.position;
        let depth = 0;
        while (this.position < this.source.length) {
            const character = this.source[this.position++];
            if (character === "\\") this.position++;
            else if (character === closing && depth === 0) return this.source.slice(start, this.position - 1);
            else if (character === opening || closing === "\"" && character === "{") depth++;
            else if (character === closing || closing === "\"" && character === "}") depth--;
        }
        throw new SyntaxError("Unclosed BibTeX group");
    }

    value(): string {
        const parts: string[] = [];
        do {
            if (this.accept("{")) parts.push(this.group("{", "}"));
            else if (this.accept("\"")) parts.push(this.group("{", "\""));
            else {
                const term = this.word(/[^\s,{}()"#=%]+/y);
                parts.push(this.macros.get(term.toLowerCase()) ?? term);
            }
        } while (this.accept("#"));
        return parts.join("");
    }

    field(): [string, string] {
        const name = this.word(/[\w-]+/y).toLowerCase();
        this.expect("=");
        return [name, this.value()];
    }
}

export function parseBibTeX(source: string): { entries: BibTeXEntry[]; problems: BibTeXProblem[] } {
    const entries: BibTeXEntry[] = [], problems: BibTeXProblem[] = [];
    const macros = new Map(monthMacros.map((name, index) => [name, months[index]]));
    const starts = /@([a-z][\w-]*)\s*([({])/gi, newlines = /\r\n|\r|\n/g;
    let line = 1, nextLine = newlines.exec(source);
    for (let start = starts.exec(source); start; start = starts.exec(source)) {
        const position = start.index, type = start[1].toLowerCase(), closing = start[2] === "{" ? "}" : ")";
        while (nextLine && nextLine.index < position) {
            line++;
            nextLine = newlines.exec(source);
        }
        const reader = new Reader(source, starts.lastIndex, macros);
        let key = "";
        try {
            if (type === "comment") reader.group(start[2], closing);
            else if (type === "preamble") {
                reader.value();
                reader.accept(",");
                reader.expect(closing);
            }
            else if (type === "string") {
                const [name, value] = reader.field();
                reader.accept(",");
                reader.expect(closing);
                macros.set(name, value);
            }
            else {
                key = reader.word(/[^\s,{}()=]+/y);
                const fields: Record<string, string> = Object.create(null);
                reader.expect(",");
                while (!reader.accept(closing)) {
                    const [name, value] = reader.field();
                    fields[name] = value;
                    if (!reader.accept(",")) {
                        reader.expect(closing);
                        break;
                    }
                }
                entries.push({ type, key, raw: source.slice(position, reader.position), line, fields });
            }
            starts.lastIndex = reader.position;
        }
        catch (error) {
            if (!(error instanceof SyntaxError)) throw error;
            problems.push({ key, line });
            // Resume the search immediately after this header, including a good entry
            // that may follow an unclosed group.
        }
    }
    return { entries, problems };
}

export function bibTeXMonth(value: string): string {
    const numeric = /^\d{1,2}$/.test(value) ? Number(value) : 1 + monthMacros.indexOf(value.slice(0, 3).toLowerCase());
    return numeric >= 1 && numeric <= 12 ? String(numeric).padStart(2, "0") : "";
}