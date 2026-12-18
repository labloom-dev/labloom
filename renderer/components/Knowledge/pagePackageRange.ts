import { type PackageRange, type PackageSelection } from "../../../shared/pagePackage/ipc";

export function updateSelection(input: PackageSelection, change: PackageSelection["depth"] | { id: string; include: boolean }): PackageSelection {
    if (typeof change !== "object") return { ...input, depth: change };
    const { id, include } = change;
    if (input.excluded.includes(id) === !include) return input;
    return { ...input, excluded: include ? input.excluded.filter(value => value !== id) : [...input.excluded, id] };
}

export function rangeChoices(range: PackageRange, previous: PackageRange["pages"], excluded: string[]): PackageRange["pages"] {
    const present = new Set(range.pages.map(page => page.id)), omitted = new Set(excluded);
    return [...range.pages, ...previous.filter(page => omitted.has(page.id) && !present.has(page.id))];
}