<Dialog open={true} locked wide title={t(refresh ? "bibliography.refresh" : "bibliography.supplement")}>
    <div class="columns heading">
        <span>{t("bibliography.field")}</span>
        <span>{t("bibliography.current")}</span>
        <span>{t("bibliography.newValue")}</span>
    </div>
    <div class="comparison">
        <VirtualRows items={rows} tabindex={0}>
            {#snippet row(item)}
                {#if item.kind === "title"}
                    <div class="group-title">{item.title || t("shell.untitled")}</div>
                {:else if item.kind === "unchanged"}
                    <div class="group-title">{t("bibliography.noChanges")}</div>
                {:else}
                    <div class="columns values">
                        <Checkbox
                            label={item.kind === "field" ? label(item.change.field) : t("bibliography.attachPDF")}
                            checked={checked.has(item.id)}
                            onchange={value => select(item, value)}
                        />
                        <span>{item.kind === "field" ? display(item.change.field, item.current) : ""}</span>
                        <span>{item.kind === "field" ? display(item.change.field, item.change.value) : item.name}</span>
                    </div>
                {/if}
            {/snippet}
        </VirtualRows>
    </div>
    <footer>
        <Button onclick={() => ondone(null)}>{t("dialog.cancel")}</Button>
        {#if !refresh}<Button onclick={() => ondone([])}>{t("bibliography.skip")}</Button>{/if}
        <Button variant="primary" onclick={save}>{t("dialog.confirm")}</Button>
    </footer>
</Dialog>


<style>
    .comparison :global(.virtual-rows) {
        max-height: calc(16 * var(--ui-row-height));
    }
    .columns {
        display: grid;
        grid-template-columns: minmax(0, 1fr) repeat(2, minmax(0, 2fr));
        gap: var(--ui-space-2);
        align-items: center;
        height: var(--ui-row-height);
        user-select: none;
    }
    .values {
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
    }
    .columns > span {
        overflow-x: auto;
        overflow-y: hidden;
        white-space: nowrap;
        scrollbar-width: thin;
    }
    .group-title {
        display: block;
        height: var(--ui-row-height);
        line-height: var(--ui-row-height);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        background: var(--ui-surface-window);
        font-weight: 600;
        user-select: none;
    }
    .heading {
        color: var(--ui-text-secondary);
    }
    footer {
        display: flex;
        justify-content: flex-end;
        gap: var(--ui-space-2);
        margin-top: var(--ui-space-4);
    }
</style>


<script lang="ts">
    import { untrack } from "svelte";
    import { SvelteSet } from "svelte/reactivity";
    import { paperTypes, type BibliographyField } from "../../../shared/papers/bibliography";
    import { t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import Checkbox from "../base/Checkbox.svelte";
    import Dialog from "../base/Dialog.svelte";
    import VirtualRows from "../base/VirtualRows.svelte";
    import { type FieldChange, type PaperComparison, type PatchSelection } from "./paperDialogState.svelte";

    let { comparisons, refresh, ondone }: {
        comparisons: PaperComparison[];
        refresh: boolean;
        ondone: (patches: PatchSelection[] | null) => void;
    } = $props();

    type Change = { kind: "field"; group: number; id: string; change: FieldChange; current: string; first: boolean } |
        { kind: "file"; group: number; id: string; fileId: string; name: string };
    type Row = Change | { kind: "title"; title: string } | { kind: "unchanged" };
    const rows = $derived(comparisons.flatMap((paper, group): Row[] => [
        { kind: "title", title: paper.name ?? paper.expected.title ?? "" },
        ...paper.changes.map((change, index): Change => ({
            kind: "field", group, id: group + ":field:" + index, change, current: paper.expected[change.field] ?? "",
            first: paper.changes.findIndex(other => other.field === change.field) === index
        })),
        ...paper.files.map((file): Change => ({ kind: "file", group, id: group + ":file:" + file.id, fileId: file.id, name: file.name })),
        ...(paper.changes.length || paper.files.length ? [] : [{ kind: "unchanged" } as const])
    ]));
    const checked = new SvelteSet(untrack(() => rows.flatMap(row => row.kind === "file" || row.kind === "field" && !row.current && row.first ? [row.id] : [])));
    function label(field: BibliographyField): string {
        return field === "title" ? t("quickOpen.title") : t(`attributeName.${field}`);
    }
    function display(field: BibliographyField, value: string): string {
        const type = field === "paper_type" && paperTypes.find(type => type === value);
        return type ? t(`paperType.${type}`) : value;
    }
    function select(item: Change, value: boolean): void {
        if (!value) {
            checked.delete(item.id);
            return;
        }
        if (item.kind === "field") for (const row of rows) {
            if (row.kind === "field" && row.group === item.group && row.change.field === item.change.field) checked.delete(row.id);
        }
        checked.add(item.id);
    }
    function save(): void {
        const patches = comparisons.map(({ target, expected, inputIndex }): PatchSelection => ({ target, expected, inputIndex, fields: {}, fileIds: [] }));
        for (const row of rows) {
            if (row.kind === "field" && checked.has(row.id)) {
                const patch = patches[row.group];
                patch.fields[row.change.field] = row.change.value;
                if (row.change.field === "paper_authors") patch.authorNames = row.change.authorNames;
            }
            if (row.kind === "file" && checked.has(row.id)) patches[row.group].fileIds!.push(row.fileId);
        }
        const selected = patches.filter(patch => Object.keys(patch.fields).length || patch.fileIds?.length);
        ondone(selected.length ? patches : []);
    }
</script>