<section
    class="page-view"
    bind:this={element}
    class:reader-page={page?.kind === "paper" && !gone}
    class:feed-page={page?.kind === "feed" && !gone}
>
    <PageStatus
        recycled={!!page?.attributes.deleted && !gone}
        error={gone || missing ? "" : message(current.state.error)}
        busy={syncing}
        onrestore={() => toggleTrash(current)}
    />
    {#if gone || missing}
        <div class="missing-page">{t("editor.missingPage")}<Button onclick={() => picking = true}>{t("editor.choosePage")}</Button></div>
        {#if picking}
            <TargetPicker
                mode="page"
                onclose={() => picking = false}
                onselect={target => {
                    picking = false;
                    current.release();
                    onparams({ ...params, page: { kind: "page", id: target.id } });
                }}
            />
        {/if}
    {:else if page?.kind === "paper"}
        <PaperPanel {params} {onparams} {page} session={current} {tabId} {syncing} />
    {:else if page}
        <div class="page-body">
            <div class="main-content">
                {#if page.kind === "feed"}
                    <FeedView {tabId} {source} sourcePageId={page.id} sourceTitle={page.title}>
                        {#snippet belowTitle()}
                            <Backlinks
                                getLinks={() => current.state.backlinks}
                                onopen={(id, otherGroup, anchorId) => openPage(id, { currentGroup: true, otherGroup, anchorId })}
                            />
                        {/snippet}
                    </FeedView>
                {:else}
                    {#if page.kind === "annotation" && annotationSource.current}
                        {@const { paper, attachment, annotation } = annotationSource.current}
                        {@const unavailable = annotationUnavailable(annotationSource.current)}
                        {@const canAdjust = !unavailable && !paper?.recycled && annotation.status === "active"}
                        <div class="annotation-source">
                            {#if paper}
                                <TextButton
                                    text={paper.title || t("shell.untitled")}
                                    suffix={paper.recycled ? t("editor.recycledSuffix") : ""}
                                    onclick={() => openPage(paper.id)}
                                />
                            {/if}
                            <div class="annotation-details">
                                {#if attachment.name}<span>{attachment.name}</span>{/if}
                                <span>{t("reader.annotationPage", { page: annotation.pageNumber })}</span>
                            </div>
                            <div class="annotation-excerpt">{annotation.excerpt || t("reader.areaHighlight")}</div>
                            <div class="annotation-actions">
                                <Button
                                    disabled={!!unavailable}
                                    onclick={() => {
                                        if (!unavailable && paper && attachment.readable) locateAnnotation(paper.id, attachment.id, page.id);
                                    }}
                                >{t("reader.locateOriginal")}</Button>
                                <Button
                                    disabled={!canAdjust}
                                    onclick={() => {
                                        if (canAdjust && paper && attachment.readable) locateAnnotation(paper.id, attachment.id, page.id, tabId);
                                    }}
                                >{t("reader.adjustRange")}</Button>
                                {#if unavailable}<span>{t(unavailable)}</span>{/if}
                            </div>
                        </div>
                    {/if}
                    <Editor session={current} {tabId} pageAnchor />
                {/if}

            </div>
            {#if params.showProperties}
                <aside inert={syncing}>
                    <Properties
                        {page}
                        session={current}
                        {annotationSource}
                        definitions={current.state.definitions}
                        disabled={current.state.loading}
                        onattr={current.attr}
                        ondetach={current.detach}
                    />
                </aside>
            {/if}
        </div>
    {:else if !current.state.loading}
        <div class="missing-page">{t("failure.page-unavailable")}</div>
    {/if}
</section>


<style>
    .page-view {
        display: flex;
        flex-direction: column;
        min-height: 100%;
        background: var(--ui-surface-window);
        color: var(--ui-text);
        container-type: inline-size;
    }
    :global([data-tabs-content][hidden]) > .page-view {
        content-visibility: hidden;
    }
    .reader-page, .feed-page {
        height: 100%;
        min-height: 0;
    }
    .feed-page :is(.page-body, .main-content) {
        min-height: 0;
    }
    .feed-page aside {
        overflow: auto;
    }
    .page-body {
        display: flex;
        min-width: 0;
        flex: 1;
    }
    .main-content {
        display: flex;
        flex-direction: column;
        min-width: 0;
        flex: 1;
    }
    .annotation-source {
        width: 100%;
        max-width: var(--ui-editor-content-width);
        margin-inline: auto;
        padding: var(--ui-space-3) var(--ui-editor-gutter);
        display: grid;
        justify-items: start;
        gap: var(--ui-space-2);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
    }
    .annotation-details, .annotation-actions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--ui-space-2);
        color: var(--ui-text-secondary);
    }
    .annotation-excerpt {
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        user-select: text;
    }
    aside {
        width: var(--ui-properties-width);
        flex-shrink: 0;
        border-left: var(--ui-stroke) solid var(--ui-divider);
    }
    .missing-page {
        display: flex;
        align-items: center;
        gap: var(--ui-space-4);
        padding: var(--ui-space-4) var(--ui-editor-gutter);
        color: var(--ui-text-secondary);
    }
    @container (max-width: 850px) {
        .page-body {
            flex-direction: column;
        }
        aside {
            width: 100%;
            border-left: 0;
            border-top: var(--ui-stroke) solid var(--ui-divider);
        }
        .feed-page aside {
            max-height: 36%;
        }
    }
</style>


<script lang="ts">
    import { type AnnotationPaper } from "../../../shared/types/papers";
    import { failure, message, t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import TextButton from "../base/TextButton.svelte";
    import Backlinks from "./Backlinks.svelte";
    import { annotationUnavailable } from "./annotationAvailability";
    import PageStatus from "./PageStatus.svelte";
    import { toggleTrash } from "./pageHeader";
    import { dirtyPages } from "../Tab/dirty.svelte";
    import { onMount, untrack } from "svelte";
    import { type ViewProps } from "../Tab/views";
    import TargetPicker from "./TargetPicker.svelte";
    import { session } from "./pageSessions";
    import { knowledgeState } from "./feedback.svelte";
    import { readingTabs } from "../Tab/activity.svelte";
    import FeedView from "../Feed/FeedView.svelte";
    import { locateHit, searchHits } from "../globalSearch/location";
    import { locateAnnotation, openPage } from "../layout/navigation";
    import Editor from "../Editor/Editor.svelte";
    import Properties from "./Properties.svelte";
    import PaperPanel from "./PaperPanel.svelte";
    let { tabId, params, source, onparams }: ViewProps<"page"> = $props();
    let picking = $state(false);
    let element: HTMLElement;
    onMount(() => {
        const pane = element.closest<HTMLElement>("[data-tabs-content]");
        if (!pane) return;
        const measure = new ResizeObserver(([entry]) => {
            // Keep the scroll range while rendering of the parked contents is suspended.
            if (!pane.hidden) element.style.containIntrinsicBlockSize = entry.contentRect.height + "px";
        });
        measure.observe(element);
        return () => measure.disconnect();
    });
    const pageId = $derived(params.page.id);
    $effect(() => {
        const dirty = current.state.dirty || current.state.saving;
        if (dirty) dirtyPages.set(tabId + ":" + pageId, { tabId, show: current.state.showUnsaved() });
        else dirtyPages.delete(tabId + ":" + pageId);
        return () => {
            dirtyPages.delete(tabId + ":" + pageId);
        };
    });
    const current = untrack(() => session(tabId, pageId, source));
    const page = $derived(current.state.page);
    const annotationId = $derived(page?.kind === "annotation" ? page.id : "");
    const annotationSource = $state<{ current?: AnnotationPaper }>({});
    $effect(() => {
        const id = annotationId;
        annotationSource.current = undefined;
        if (!id) return;
        let sequence = 0, active = true;
        function read(): void {
            const request = ++sequence;
            void window.api.papers.annotationPaper(id).then(result => {
                if (active && request === sequence) annotationSource.current = result ?? undefined;
            }).catch(error => {
                if (active && request === sequence) knowledgeState.error = failure(error);
            });
        }
        read();
        const stop = window.api.pages.onChanged(change => {
            const paperId = annotationSource.current?.paper?.id;
            if (change.pages.includes(id) || paperId && (change.pages.includes(paperId) || change.purged?.includes(paperId) ||
                change.titlePages?.includes(paperId) || change.highlightPages?.includes(paperId))) read();
        });
        return () => {
            active = false;
            stop();
        };
    });
    const titleBlockId = $derived(page?.titleBlockId);
    $effect(() => {
        const hit = searchHits.get(tabId);
        return hit && titleBlockId ? locateHit(element, tabId, titleBlockId, hit) : undefined;
    });
    const syncing = $derived(readingTabs.has(tabId));
    let gone = $state(false);
    const missing = $derived(!!current.state.error && current.state.error.kind === "page-unavailable");
    $effect(() => {
        if (knowledgeState.change.purged?.includes(pageId)) {
            gone = true;
            current.release();
        }
    });
</script>