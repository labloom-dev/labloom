import { authorList, eastAsian, personalName } from "./bibliography";

export type AuthorName = { display: string; family?: string; given?: string; suffix?: string; literal?: boolean };

export function namedAuthor(family: string, given: string, suffix?: string): AuthorName {
    const display = personalName(family, given) + (suffix ? ", " + suffix : "");
    return { display, family, given, ...(suffix ? { suffix } : {}) };
}

export function authorFromText(display: string): AuthorName {
    if (eastAsian(display) || /\b(agency|association|center|centre|collaboration|committee|company|consortium|council|department|foundation|group|institute|laboratory|ministry|organization|society|team|university)\b/i.test(display))
        return { display, literal: true };
    const [name, suffix] = display.split(/,\s+/, 2);
    const parts = name.split(/\s+/);
    let start = parts.length - 1;
    while (start > 1 && /^\p{Ll}/u.test(parts[start - 1])) start--;
    return { display, given: parts.slice(0, start).join(" "), family: parts.slice(start).join(" "), ...(suffix ? { suffix } : {}) };
}

export function currentAuthors(value: string, known: AuthorName[] = []): AuthorName[] {
    if (known.length && authorList(known.map(author => author.display)) === value) return known;
    const names = new Map(known.map(author => [author.display, author]));
    return authorList(value).map(display => names.get(display) ?? authorFromText(display));
}