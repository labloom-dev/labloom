<Dialog open={true} locked wide title={t("bibliography.duplicates")}>
    <div class="bulk">
        <Button onclick={() => chooseAll("use")}>{t("bibliography.useAll")}</Button>
        <Button onclick={() => chooseAll("create")}>{t("bibliography.importAll")}</Button>
        <Button onclick={() => chooseAll("skip")}>{t("bibliography.skipAll")}</Button>
    </div>
    <div class="matches">
        <VirtualRows items={rows} tabindex={0}>
            {#snippet row(row)}
                {#if row.kind === "candidate"}
                    {@const candidate = candidates[row.index]}
                    <div class="row candidate">
                        <strong>{candidate.fields.title || candidate.name}</strong>
                        <span>{authorList(authorList(candidate.fields.paper_authors ?? ""))}</span>
                        <Select
                            label={t("bibliography.decision")}
                            placeholder={t("bibliography.decision")}
                            options={actions(row.index)}
                            value={decision(row.index)}
                            onchange={value => decide(row.index, value)}
                        />
                    </div>
                {:else}
                    {@const target = row.match.target}
                    <div class="row match">
                        {#if target.kind === "paper"}
                            <TextButton
                                text={row.match.title || t("shell.untitled")}
                                onclick={() => openPage(target.id, { duplicate: true })}
                            />
                        {:else}
                            <span>{row.match.title || candidates[target.index].name}</span>
                        {/if}
                        <span>{row.match.reasons.map(reason => t(reasonLabel[reason])).join(t("bibliography.reasonSeparator"))}</span>
                        <Button
                            variant="text"
                            disabled={target.kind === "candidate" && !available[target.index]}
                            onclick={() => decide(row.index, targetKey(target))}
                        >{t("bibliography.use")}</Button>
                    </div>
                {/if}
            {/snippet}
        </VirtualRows>
    </div>
    <footer>
        <Button onclick={() => ondone(null)}>{t("dialog.cancel")}</Button>
        <Button variant="primary" disabled={!confirmed} onclick={submit}>{t("dialog.confirm")}</Button>
    </footer>
</Dialog>


<style>
    .bulk, footer {
        display: flex;
        flex-wrap: wrap;
        gap: var(--ui-space-2);
    }
    footer {
        justify-content: flex-end;
        margin-top: var(--ui-space-4);
    }
    .matches {
        margin-top: var(--ui-space-3);
        user-select: none;
    }
    .matches :global(.virtual-rows) {
        max-height: calc(14 * var(--ui-row-height));
    }
    .row {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr);
        align-items: center;
        gap: var(--ui-space-2);
        height: var(--ui-row-height);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
    }
    .row > :is(strong, span) {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .match {
        padding-inline-start: var(--ui-space-3);
        color: var(--ui-text-secondary);
    }
</style>


<script lang="ts">
    import { authorList } from "../../../shared/papers/bibliography";
    import { targetKey, type PaperCandidate, type PaperMatch, type ImportChoice } from "../../../shared/papers/import";
    import { t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import Dialog from "../base/Dialog.svelte";
    import Select, { type SelectOption } from "../base/Select.svelte";
    import TextButton from "../base/TextButton.svelte";
    import VirtualRows from "../base/VirtualRows.svelte";
    import { openPage } from "../layout/navigation";
    import { untrack } from "svelte";

    let { candidates, matches, ondone }: {
        candidates: PaperCandidate[];
        matches: PaperMatch[][];
        ondone: (choices: ImportChoice[] | null) => void;
    } = $props();
    type Row = { kind: "candidate"; index: number } | { kind: "match"; index: number; match: PaperMatch };
    const reasonLabel = { source: "bibliography.sameSource", doi: "bibliography.sameDOI", title: "bibliography.sameTitle" } as const;
    const rows = $derived(matches.flatMap((entries, index): Row[] => entries.length
        ? [{ kind: "candidate", index }, ...entries.map((match): Row => ({ kind: "match", index, match }))] : []));
    function resolveDefault(entries: PaperMatch[], previous: boolean[]): PaperMatch | undefined {
        return entries.find(match => match.target.kind === "paper" || previous[match.target.index]);
    }
    function all(action: "create" | "use" | "skip" | "default"): (string | undefined)[] {
        const previous: boolean[] = [];
        return matches.map((entries, index) => {
            let value: string | undefined = "create";
            if (entries.length) {
                if (action === "default" || action === "use") {
                    const usable = action === "default" ? entries.filter(match => match.reasons.includes("source")) : entries;
                    const selected = resolveDefault(usable, previous);
                    value = selected && targetKey(selected.target);
                }
                else value = action;
            }
            previous[index] = value !== "skip";
            return value;
        });
    }
    let decisions = $state.raw(untrack(() => all("default")));
    const available = $derived.by(() => {
        const result: boolean[] = [];
        decisions.forEach((value, index) => {
            const target = matches[index].find(match => targetKey(match.target) === value)?.target;
            result[index] = value !== "skip" && (target?.kind !== "candidate" || result[target.index]);
        });
        return result;
    });
    const confirmed = $derived(decisions.every((value, index) => value && (value === "skip" || available[index])));

    function decision(index: number): string {
        const value = decisions[index];
        if (!value || value === "create" || value === "skip") return value ?? "";
        return "use";
    }
    function actions(index: number): SelectOption[] {
        const preferred = matches[index].find(match => targetKey(match.target) === decisions[index]) ?? resolveDefault(matches[index], available);
        return [
            { value: "use", label: preferred ? t("bibliography.useNamed", { title: preferred.title || t("shell.untitled") }) : t("bibliography.use"),
                disabled: !resolveDefault(matches[index], available) },
            { value: "create", label: t("bibliography.importAnyway") },
            { value: "skip", label: t("bibliography.skip") }
        ];
    }
    function chooseAll(action: "create" | "use" | "skip"): void {
        decisions = all(action);
    }
    function decide(index: number, value: string): void {
        const preferred = value === "use" ? resolveDefault(matches[index], available) : undefined;
        decisions = decisions.with(index, preferred ? targetKey(preferred.target) : value);
    }
    function submit(): void {
        if (!confirmed) return;
        ondone(decisions.map((value, index): ImportChoice => {
            if (value === "skip") return { action: "skip" };
            if (value === "create") return { action: "create", candidate: candidates[index] };
            return { action: "use", target: matches[index].find(match => targetKey(match.target) === value)!.target };
        }));
    }
</script>