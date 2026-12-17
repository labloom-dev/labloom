import { bibliographyFields, type Bibliography } from "../../../shared/papers/bibliography";
import { targetKey, type ImportChoice, type PaperCandidate, type PaperTarget } from "../../../shared/papers/import";
import * as paperDialogState from "./paperDialogState.svelte";

export function differences(current: Bibliography, proposed: PaperCandidate): paperDialogState.FieldChange[] {
    return bibliographyFields.flatMap(field => {
        const value = proposed.fields[field];
        return value && value !== current[field] ? [{ field, value, authorNames: field === "paper_authors" ? proposed.authorNames : undefined }] : [];
    });
}

export async function supplements(candidates: PaperCandidate[], choices: ImportChoice[], perInput = false): Promise<paperDialogState.PaperComparison[] | null> {
    const targets: (PaperTarget | undefined)[] = [];
    for (const [index, choice] of choices.entries()) {
        if (choice.action === "create") targets[index] = { kind: "candidate", index };
        if (choice.action === "use") targets[index] = choice.target.kind === "paper" ? choice.target : targets[choice.target.index];
    }
    const ids = [...new Set(choices.flatMap((choice, index) => {
        const target = targets[index];
        return choice.action === "use" && target?.kind === "paper" ? [target.id] : [];
    }))];
    const existing = new Map((ids.length ? await window.api.papers.bibliographies(ids) : []).map(paper => [paper.id, paper]));
    if (existing.size !== ids.length) return null;
    const fileIds = choices.flatMap((choice, index) => choice.action === "use" ? candidates[index].fileIds ?? [] : []);
    const files = new Map((fileIds.length ? await window.api.papers.files(fileIds) : []).map(file => [file.id, file.originalName]));
    const comparisons = new Map<string, paperDialogState.PaperComparison>();
    for (const [index, choice] of choices.entries()) {
        const target = targets[index];
        if (choice.action !== "use" || !target) continue;
        const candidate = candidates[index], key = perInput ? String(index) : targetKey(target);
        const saved = target.kind === "paper" ? existing.get(target.id) : candidates[target.index];
        if (!saved) continue;
        const additions = differences(saved.fields, candidate);
        const attachments = (candidate.fileIds ?? []).filter(id => !saved.fileIds?.includes(id)).map(id => ({
            id, name: files.get(id) ?? candidate.name
        }));
        if (!additions.length && !attachments.length) continue;
        let comparison = comparisons.get(key);
        if (!comparison) {
            comparison = { target, ...(perInput ? { inputIndex: index, name: candidate.name } : {}), expected: saved.fields, changes: [], files: [] };
            comparisons.set(key, comparison);
        }
        for (const change of additions) if (!comparison.changes.some(previous => previous.field === change.field && previous.value === change.value))
            comparison.changes.push(change);
        for (const file of attachments) if (!comparison.files.some(previous => previous.id === file.id)) comparison.files.push(file);
    }
    return [...comparisons.values()];
}