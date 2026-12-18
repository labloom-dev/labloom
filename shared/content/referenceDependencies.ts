import { type ResolvedTarget, type Target } from "../types/content";

export function referenceDependencies(target: Target, value: ResolvedTarget | null): Set<string> {
    return new Set([
        target.id,
        ...(value?.ownerId ? [value.ownerId] : []),
        ...Object.keys(value?.content?.blocks ?? {}),
        ...(value?.preview?.map(block => block.id) ?? [])
    ]);
}