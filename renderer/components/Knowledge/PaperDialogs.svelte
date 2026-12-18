{#if request}
    {#key request}
        {#if request.kind === "identifier"}
            <PaperIdentifier
                ondone={result => {
                    request.resolve(result);
                    paperDialogs.current = null;
                }}
            />
        {:else if request.kind === "placement"}
            <Dialog open={true} locked title={t("bibliography.placement")}>
                <Checkbox bind:checked={insertReference} label={t("bibliography.insertReference")} />
                <Checkbox
                    disabled={!insertReference}
                    checked={!insertReference || independent}
                    onchange={value => independent = value}
                    label={t("bibliography.independentPaper")}
                />
                <footer>
                    <Button
                        onclick={() => {
                            request.resolve(null);
                            paperDialogs.current = null;
                        }}
                    >{t("dialog.cancel")}</Button>
                    <Button
                        variant="primary"
                        onclick={() => {
                            request.resolve(insertReference ? { parentId: request.parentId, independent } : {});
                            paperDialogs.current = null;
                        }}
                    >{t("dialog.confirm")}</Button>
                </footer>
            </Dialog>
        {:else if request.kind === "progress"}
            {@const task = request.progress}
            <Dialog open={true} locked title={t(task.title)}>
                {#if task.total !== undefined}
                    <div class="paper-progress">{t("bibliography.progress", { count: task.completed, total: task.total })}</div>
                {/if}
                {#if task.name}<div class="paper-progress">{task.name}</div>{/if}
                {#if progressOperations}<OperationList onopen={openPage} />{/if}
                <footer>
                    <Button variant="text" onclick={() => progressOperations = !progressOperations}>{t("command.showOperations")}</Button>
                    {#if task.cancellable}<Button disabled={cancelled === task.controller} onclick={() => cancelProgress(task.controller)}>{t("dialog.cancel")}</Button>{/if}
                </footer>
            </Dialog>
        {:else if request.kind === "duplicates"}
            <PaperDuplicates
                candidates={request.candidates}
                matches={request.matches}
                ondone={result => {
                    request.resolve(result);
                    paperDialogs.current = null;
                }}
            />
        {:else if request.kind === "compare"}
            <PaperCompare
                comparisons={request.comparisons}
                refresh={request.refresh}
                ondone={result => {
                    request.resolve(result);
                    paperDialogs.current = null;
                }}
            />
        {:else if request.kind === "references"}
            <PaperReferencePreview
                papers={request.papers}
                preserveOrder={request.preserveOrder}
                ondone={() => {
                    request.resolve();
                    paperDialogs.current = null;
                }}
            />
        {:else}
            <Dialog open={true} locked wide title={t(request.title)}>
                <div class="paper-list">
                    <VirtualRows items={request.reports} tabindex={0}>
                        {#snippet row(report)}
                            <div class="paper-report">
                                <strong>{report.name}</strong>
                                <span>{reportText(report)}</span>
                                {#if report.pageId}
                                    <Button onclick={() => openPage(report.pageId!, { fileId: report.fileId })}>{t("bibliography.openResult")}</Button>
                                {/if}
                            </div>
                        {/snippet}
                    </VirtualRows>
                </div>
                <footer>
                    {#if request.retry}
                        <Button
                            onclick={() => {
                                request.resolve(true);
                                paperDialogs.current = null;
                            }}
                        >{t("bibliography.retryFailed")}</Button>
                    {/if}
                    <Button onclick={() => void copyReport(request.reports)}>{t("bibliography.copyAll")}</Button>
                    <Button
                        variant="primary"
                        onclick={() => {
                            request.resolve(false);
                            paperDialogs.current = null;
                        }}
                    >{t("dialog.close")}</Button>
                </footer>
            </Dialog>
        {/if}
    {/key}
{/if}


<style>
    footer {
        display: flex;
        justify-content: flex-end;
        gap: var(--ui-space-4);
        margin-top: var(--ui-space-4);
    }
    .paper-progress, .paper-list {
        user-select: none;
    }
    .paper-list :global(.virtual-rows) {
        max-height: calc(14 * var(--ui-row-height));
        overflow: auto;
    }
    .paper-report {
        display: flex;
        gap: var(--ui-space-3);
        width: max-content;
        min-width: 100%;
        height: var(--ui-row-height);
        align-items: center;
    }
</style>


<script lang="ts">
    import { type PaperReport } from "../../../shared/papers/import";
    import { message, t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import { openPage } from "../layout/navigation";
    import Checkbox from "../base/Checkbox.svelte";
    import Dialog from "../base/Dialog.svelte";
    import OperationList from "../layout/OperationList.svelte";
    import VirtualRows from "../base/VirtualRows.svelte";
    import { perform } from "./feedback.svelte";
    import PaperReferencePreview from "./PaperReferencePreview.svelte";
    import PaperIdentifier from "./PaperIdentifier.svelte";
    import PaperCompare from "./PaperCompare.svelte";
    import PaperDuplicates from "./PaperDuplicates.svelte";
    import { paperDialogs } from "./paperDialogState.svelte";

    const request = $derived(paperDialogs.current);
    let insertReference = $state(true);
    let independent = $state(false);
    $effect(() => {
        if (request?.kind === "placement") {
            insertReference = true;
            independent = false;
        }
    });
    let cancelled = $state.raw<AbortController>();
    let progressOperations = $state(false);
    $effect(() => {
        if (request?.kind !== "progress") progressOperations = false;
    });
    function cancelProgress(controller: AbortController): void {
        cancelled = controller;
        controller.abort();
    }
    function reportText(report: PaperReport): string {
        const fields = report.fields?.map(field => field === "title" ? t("quickOpen.title") : t(`attributeName.${field}`));
        const label = t(`bibliography.report.${report.reason}`, { line: report.line, fields: fields?.join(t("bibliography.reasonSeparator")) });
        const details = report.error ? message(report.error) : "";
        const summary = report.reason === "failed" || report.reason === "unidentified" ? [label, details] : [label];
        return [...summary, ...(report.warnings ?? []).map(reportText)].filter(Boolean).join(" ");
    }
    async function copyReport(reports: PaperReport[]): Promise<void> {
        await perform(() => navigator.clipboard.writeText(reports.map(report => report.name + t("dialog.join") + reportText(report)).join("\n")));
    }
</script>