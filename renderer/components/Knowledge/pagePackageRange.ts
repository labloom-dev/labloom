import { type PackageRange } from "../../../shared/pagePackage/ipc";

export function rangeChoices(range: PackageRange, previous: PackageRange["pages"], excluded: string[]): PackageRange["pages"] {
    const present = new Set(range.pages.map(page => page.id)), omitted = new Set(excluded);
    return [...range.pages, ...previous.filter(page => omitted.has(page.id) && !present.has(page.id))];
}