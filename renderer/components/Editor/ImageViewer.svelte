<!-- svelte-ignore a11y_click_events_have_key_events (Escape and the close button also close the viewer.) -->
<dialog
    bind:this={dialog}
    class="image-viewer"
    aria-label={t(getDiagram ? "editor.mermaidDiagram" : "editor.imageViewer")}
    {onclose}
    {@attach showModal}
    onkeydown={key}
    onclick={event => {
        if (event.target === stage || event.target === dialog) dialog.close();
    }}
>
    <header>
        {#if !getDiagram}
            <div class="viewer-navigation">
                <IconButton
                    icon="chevron-left"
                    label={t("editor.previousImage")}
                    shortcut={shortcutText(imageViewerShortcuts.previous)}
                    disabled={index === 0}
                    onclick={() => navigate(-1)}
                />
                <span aria-live="polite">{t("editor.imageCount", { current: index + 1, total: images.length })}</span>
                <IconButton
                    icon="chevron-right"
                    label={t("editor.nextImage")}
                    shortcut={shortcutText(imageViewerShortcuts.next)}
                    disabled={index + 1 === images.length}
                    onclick={() => navigate(1)}
                />
            </div>
        {/if}
        <IconButton
            class="image-viewer-close"
            icon="close"
            label={t("dialog.close")}
            shortcut={shortcutText(imageViewerShortcuts.close)}
            onclick={() => dialog.close()}
        />
    </header>
    <div
        class="viewer-stage"
        class:diagram={!!getDiagram}
        tabindex="-1"
        bind:this={stage}
        bind:clientWidth={viewWidth}
        bind:clientHeight={viewHeight}
        class:panning
        class:zoomed={scale > fit}
        role="presentation"
        onpointerdown={dragStart}
        onpointermove={dragMove}
        onpointerup={dragEnd}
        onpointercancel={dragEnd}
        onlostpointercapture={dragEnd}
    >
        {#if src && !failed}
            {#key index}
                <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Double-click toggles between fitted and actual size.) -->
                <img
                    {src}
                    alt={name}
                    draggable="false"
                    style:width={width * scale + "px"}
                    style:height={height * scale + "px"}
                    style:translate={`calc(-50% + ${x}px) calc(-50% + ${y}px)`}
                    ondblclick={toggleSize}
                    onerror={() => failed = true}
                />
            {/key}
        {:else}
            <div class="viewer-missing"><span>{name}</span><span>{t("editor.missingFile")}</span></div>
        {/if}
    </div>
    {#if caption}<footer>{caption}</footer>{/if}
</dialog>


<style>
    .image-viewer {
        inset: 0;
        width: 100vw;
        height: 100vh;
        max-width: none;
        max-height: none;
        margin: 0;
        padding: var(--ui-titlebar-height) 0 0;
        background: var(--ui-surface-clear);
        border: 0;
        overflow: hidden;
        font: var(--ui-font-body)/var(--ui-editor-line-height) var(--ui-font-family);
    }
    .image-viewer[open] {
        display: flex;
        flex-direction: column;
    }
    .image-viewer::backdrop {
        background: var(--ui-surface-scrim);
    }
    .viewer-navigation, footer, .viewer-missing {
        color: var(--ui-text);
        background: var(--ui-surface-popup);
        padding: var(--ui-space-1) var(--ui-space-3);
        border-radius: var(--ui-radius-panel);
        box-shadow: var(--ui-shadow-popup);
    }
    header {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
        align-items: center;
        flex: none;
        margin: var(--ui-space-2);
    }
    .viewer-navigation {
        grid-column: 2;
        display: flex;
        align-items: center;
        gap: var(--ui-space-2);
    }
    .viewer-navigation span {
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
    }
    header :global(.image-viewer-close) {
        grid-column: 3;
        justify-self: end;
        background: var(--ui-surface-popup);
    }
    footer {
        align-self: center;
        max-width: var(--ui-editor-content-width);
        max-height: 25%;
        overflow: auto;
        margin: var(--ui-space-2);
        overflow-wrap: anywhere;
        white-space: pre-wrap;
    }
    .viewer-stage {
        flex: 1;
        min-height: 0;
        position: relative;
        overflow: hidden;
        touch-action: none;
        outline: none;
    }
    .viewer-stage.diagram {
        margin: 0 var(--ui-space-5) var(--ui-space-5);
    }
    .diagram img {
        background: var(--ui-surface-window);
        border-radius: var(--ui-radius-panel);
    }
    img, .viewer-missing {
        position: absolute;
        left: 50%;
        top: 50%;
    }
    img {
        object-fit: contain;
        cursor: zoom-in;
    }
    .zoomed img {
        cursor: grab;
    }
    .panning img {
        cursor: grabbing;
    }
    .viewer-missing {
        translate: -50% -50%;
        display: grid;
        text-align: center;
    }
</style>


<script module lang="ts">
    import { primaryModifier, otherModifier, shortcutText } from "../../keys";
    import { type BlockMedia } from "../../../shared/types/content";
    export type ViewImage = { media: BlockMedia; name: string; caption: string };
</script>


<script lang="ts">
    import { onMount } from "svelte";
    import { imageViewerShortcuts, isComposingKey } from "../../../shared/content/commands";
    import { attachmentURL } from "../../../shared/content/media";
    import { t } from "../../i18n.svelte";
    import IconButton from "../base/IconButton.svelte";
    import { showModal } from "../base/topLayer";
    import { type DiagramImage } from "./diagramRender";

    type Props = { images?: ViewImage[]; start?: number; getDiagram?: () => DiagramImage | undefined; onclose: () => void };
    let { images = [], start = 0, getDiagram, onclose }: Props = $props();
    let dialog: HTMLDialogElement;
    let stage: HTMLDivElement;
    let position = $state<number>();
    let viewWidth = $state(0);
    let viewHeight = $state(0);
    let magnification = $state<number>();
    let x = $state(0);
    let y = $state(0);
    let failed = $state(false);
    let panning = $state(false);
    let pointer: { id: number; x: number; y: number; offsetX: number; offsetY: number } | undefined;
    const index = $derived(position ?? start);
    const image = $derived(images[index]);
    const diagram = $derived(getDiagram?.());
    const name = $derived(getDiagram ? diagram?.title || t("editor.mermaidDiagram") : image?.name ?? "");
    const caption = $derived(image?.caption);
    const src = $derived(diagram?.src ?? (image?.media.fileId ? attachmentURL(image.media.fileId) : undefined));
    const width = $derived(diagram?.width ?? image?.media.naturalWidth ?? 1);
    const height = $derived(diagram?.height ?? width / (image?.media.aspectRatio ?? 1));
    const fit = $derived(viewWidth && viewHeight ? Math.min(1, viewWidth / width, viewHeight / height) : 1);
    const scale = $derived(magnification ?? fit);

    function navigate(step: -1 | 1): void {
        const next = index + step;
        if (next < 0 || next >= images.length) return;
        position = next;
        failed = false;
        reset();
    }
    function reset(): void {
        magnification = undefined;
        x = 0;
        y = 0;
    }
    function key(event: KeyboardEvent): void {
        if (isComposingKey(event) || event.altKey || primaryModifier(event) || otherModifier(event)) return;
        if (!getDiagram && event.key === imageViewerShortcuts.previous) navigate(-1);
        else if (!getDiagram && event.key === imageViewerShortcuts.next) navigate(1);
        else if (event.key === imageViewerShortcuts.close) dialog.close();
        else return;
        event.preventDefault();
        event.stopPropagation();
    }
    function toggleSize(): void {
        if (scale === 1) reset();
        else {
            magnification = 1;
            x = y = 0;
        }
    }
    function wheel(event: WheelEvent): void {
        if (failed || !src) return;
        event.preventDefault();
        const rect = stage.getBoundingClientRect(), original = scale;
        const factor = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 24 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? rect.height : 1;
        const next = Math.max(fit / 4, Math.min(Math.max(fit, 1) * 16, original * Math.exp(-event.deltaY * factor / 480)));
        const mx = event.clientX - rect.left - rect.width / 2, my = event.clientY - rect.top - rect.height / 2;
        magnification = next;
        x = mx - (mx - x) * next / original;
        y = my - (my - y) * next / original;
    }
    function dragStart(event: PointerEvent): void {
        if (event.button !== 0 || scale <= fit || !(event.target instanceof HTMLImageElement)) return;
        pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, offsetX: x, offsetY: y };
        panning = true;
        event.target.setPointerCapture(event.pointerId);
    }
    function dragMove(event: PointerEvent): void {
        if (!pointer || event.pointerId !== pointer.id) return;
        x = pointer.offsetX + event.clientX - pointer.x;
        y = pointer.offsetY + event.clientY - pointer.y;
    }
    function dragEnd(event: PointerEvent): void {
        if (event.pointerId !== pointer?.id) return;
        pointer = undefined;
        panning = false;
    }
    onMount(() => {
        stage.focus({ preventScroll: true });
        stage.addEventListener("wheel", wheel, { passive: false });
        return () => stage.removeEventListener("wheel", wheel);
    });
</script>