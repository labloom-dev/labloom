<Dialog open={true} locked wide title={t("command.generateBibliography")}>
    <div class="reference-format">
        <Select
            label={t("bibliography.format")}
            value={style}
            options={[{ value: "gbt7714", label: t("bibliography.gbt7714") }, { value: "apa", label: t("bibliography.apa") }]}
            onchange={format}
        />
    </div>
    <div class="references" style:height={"calc(" + Math.min(entries.length * 3, 15) + " * var(--ui-row-height))"}>
        <VirtualRows items={entries} rowHeight="calc(3 * var(--ui-row-height))" itemKey={entry => entry.id} tabindex={0}>
            {#snippet row(entry)}
                <div class="reference">
                    <div>{#each entry.parts as part, index (index)}{#if part.italic}<em>{part.text}</em>{:else}{part.text}{/if}{/each}</div>
                </div>
            {/snippet}
        </VirtualRows>
    </div>
    <footer>
        <Button onclick={ondone}>{t("dialog.close")}</Button>
        <Button onclick={copy}>{t("command.copy")}</Button>
        <Button variant="primary" onclick={save}>{t("bibliography.saveAs")}</Button>
    </footer>
</Dialog>


<style>
    .references {
        margin-top: var(--ui-space-3);
        user-select: none;
    }
    .references :global(.virtual-rows) {
        height: 100%;
    }
    .reference {
        height: calc(3 * var(--ui-row-height));
        display: flex;
        align-items: center;
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
        padding-inline: var(--ui-space-2);
    }
    .reference > div {
        max-height: 100%;
        overflow: auto;
        scrollbar-width: thin;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }
    footer {
        margin-top: var(--ui-space-4);
        display: flex;
        justify-content: flex-end;
        gap: var(--ui-space-2);
    }
</style>


<script lang="ts">
    import { type PaperBibliography } from "../../../shared/papers/import";
    import { formatReferences, referenceContents, type ReferenceStyle } from "../../../shared/papers/references";
    import { t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import Dialog from "../base/Dialog.svelte";
    import Select from "../base/Select.svelte";
    import VirtualRows from "../base/VirtualRows.svelte";
    import { perform } from "./feedback.svelte";

    let { papers, preserveOrder, ondone }: { papers: PaperBibliography[]; preserveOrder: boolean; ondone: () => void } = $props();
    let style = $state<ReferenceStyle>("gbt7714");
    const entries = $derived(formatReferences(papers, style, preserveOrder));
    function format(value: string): void {
        style = value === "apa" ? "apa" : "gbt7714";
    }
    function copy(): void {
        void perform(async () => {
            const { text, html } = referenceContents(entries);
            await navigator.clipboard.write([new ClipboardItem({
                "text/plain": new Blob([text], { type: "text/plain" }),
                "text/html": new Blob([html], { type: "text/html" })
            })]);
        });
    }
    function save(): void {
        void perform(async () => {
            await window.api.papers.saveReferences(referenceContents(entries).text);
        });
    }
</script>