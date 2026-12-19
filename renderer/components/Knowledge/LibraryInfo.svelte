<div class="library-info" data-history-page={historyPage} tabindex="-1">
    {#if current.state.error}
        <div data-paragraph role="alert">{message(current.state.error)} <Button onclick={() => void settleTab(tabId)}>{t("dialog.retry")}</Button></div>
    {:else if page}
        {#if page.kind === "paper"}
            <div class="paper-menu">
                <Menu
                    items={[{ label: t("command.refreshBibliography"), icon: commandIcons.refreshBibliography,
                        disabled: locked || !page.attributes.paper_doi, onselect: refresh }]}
                    align="end"
                >
                    {#snippet trigger({ props })}
                        <IconButton {...props} data-paper-options icon="ellipsis" label={t("shell.more")} />
                    {/snippet}
                </Menu>
            </div>
        {/if}
        <Properties
            {page}
            session={current}
            definitions={current.state.definitions}
            disabled={locked}
            exclude={page.kind === "paper" ? ["paper_files"] : []}
            paperTitle={page.kind === "paper" ? paperTitle : undefined}
            paperFiles={page.kind === "paper" && paperTitle && attachments ? paperFiles : undefined}
            sourcePaper={current.state.backlinks.find(link => link.sourceFields?.includes("paper_annotations"))}
            onattr={current.attr}
            ondetach={current.detach}
        />
        {#if page.kind === "paper" && !paperTitle}{@render paperFiles()}{/if}
    {:else}
        <div data-paragraph>{t("library.loading")}</div>
    {/if}
</div>

{#snippet paperFiles()}
    {#if page && attachments}
        <section class="library-attachments" data-search-property="paper_files">
            <h3>{t("attributeName.paper_files")}</h3>
            <FileInput
                definition={attachments}
                value={page.attributes.paper_files}
                session={current}
                disabled={locked}
                openPaperPDF={fileId => openPage(pageId, { duplicate: true, fileId })}
                onchange={value => current.attr("paper_files", value)}
            />
            {#if transfer?.state === "downloading"}
                <div class="paper-download">{t("feed.fetchingPDF")}</div>
            {:else if download && transfer?.state === "failed" && transfer.generation === download.generation
                && transfer.url === download.url && transfer.lookupKey === download.lookupKey}
                <div class="paper-download">{message(transfer.error)}
                    <Button disabled={locked} onclick={startDownload}>{t("dialog.retry")}</Button>
                </div>
            {:else if download}
                <Button disabled={locked} onclick={startDownload}>{t("bibliography.downloadPDF")}</Button>
            {/if}
        </section>
    {/if}
{/snippet}


<style>
    .paper-menu {
        display: flex;
        justify-content: flex-end;
        padding-inline: var(--ui-space-4);
    }
    .library-info {
        font-size: var(--ui-font-small);
    }
    .library-info > :is(section, [data-paragraph]) {
        padding: var(--ui-space-4);
    }
    h3 {
        margin: 0 0 var(--ui-space-2);
        font-size: var(--ui-font-small);
        color: var(--ui-text-secondary);
    }
    [role="alert"] {
        color: var(--ui-danger);
    }
</style>


<script lang="ts">
    import { commandIcons } from "../utils/commandIcons";
    import { onDestroy, untrack, type Snippet } from "svelte";
    import { type HistorySource } from "../../../shared/history/ipc";
    import { paperPageURLs } from "../../../shared/papers/identifiers";
    import { type PDFDownload } from "../../../shared/papers/ipc";
    import { t, message } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Menu from "../base/Menu.svelte";
    import { perform } from "./feedback.svelte";
    import { refreshBibliography } from "./paperRefresh";
    import { openPage } from "../layout/navigation";
    import { inspectPage } from "./pageSessions";
    import { settleTab } from "../Tab/activity.svelte";
    import { fetchFullText, paperTransfers } from "./paperImport";
    import Properties from "./Properties.svelte";
    import FileInput from "./FileInput.svelte";

    type Props = {
        tabId: string;
        pageId: string;
        source?: HistorySource;
        readonly?: boolean;
        paperTitle?: Snippet;
    };

    let { tabId, pageId, source, readonly = false, paperTitle }: Props = $props();
    const inspection = untrack(() => inspectPage(tabId, pageId, source)), current = inspection.current;
    const historyPage = $derived(source?.kind === "page" ? source.id : pageId);
    onDestroy(inspection.release);
    const page = $derived(current.state.page);
    const attachments = $derived(current.state.definitions.find(def => def.id === "paper_files"));
    const locked = $derived(readonly || current.state.loading || !!page?.attributes.deleted);
    const transfer = $derived(paperTransfers.get(pageId));
    let downloadInfo = $state.raw<PDFDownload | null>(null);
    const download = $derived(downloadInfo && (downloadInfo.url || downloadInfo.canFind)
        ? { url: downloadInfo.url, generation: downloadInfo.generation,
            lookupKey: downloadInfo.url ? "" : paperPageURLs(page?.attributes.paper_doi, page?.attributes.paper_url).join("\n") }
        : null);
    const downloadKey = $derived(page?.kind === "paper" && !locked
        ? JSON.stringify([page.id, page.attributes.paper_doi, page.attributes.paper_url, page.attributes.paper_files]) : "");
    $effect(() => {
        downloadInfo = null;
        if (!downloadKey) return;
        let active = true;
        void window.api.papers.pdfDownload(pageId).then(result => {
            if (active) downloadInfo = result;
        }).catch(error => {
            if (active) console.error("Could not read PDF source", error);
        });
        return () => {
            active = false;
        };
    });
    function refresh(): void {
        void perform(() => refreshBibliography([pageId], current.source));
    }
    function startDownload(): void {
        if (download) void fetchFullText(pageId, download, current.source, page?.title);
    }
</script>