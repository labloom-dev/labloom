<div class="code-tools" contenteditable="false">
    <Tooltip text={t("editor.language")} shortcut={shortcutText(blockShortcuts.language)}>
        {#snippet trigger({ props })}
            <Button
                {...props}
                variant="text"
                class="code-language"
                aria-label={t("editor.language")}
                aria-haspopup="listbox"
                aria-expanded={open}
                onpointerdown={e => e.preventDefault()}
                onclick={toggle}
            >
                {t(`codeLanguage.${language ?? "plain"}`)}
            </Button>
        {/snippet}
    </Tooltip>
    <IconButton label={t("editor.copyCode")} icon="copy" onpointerdown={e => e.preventDefault()} onclick={copy} />
    {#if language === "mermaid"}
        <IconButton
            label={t("editor.showSource")}
            icon="code"
            pressed={showSource()}
            onpointerdown={e => e.preventDefault()}
            onclick={toggleSource}
        />
        {#if canZoom()}
            <IconButton label={t("editor.zoomDiagram")} icon="zoom-in" onclick={showDiagram} />
        {/if}
    {/if}
</div>
{#if zoomOrigin}
    <ImageViewer {getDiagram} onclose={closeDiagram} />
{/if}
{#if open}
    <Popover
        label={t("editor.language")}
        bind:open
        align="end"
        contentProps={{ class: "code-language-picker", customAnchor: trigger, trapFocus: true,
            onOpenAutoFocus: e => {
                e.preventDefault();
                void tick().then(() => input?.focus());
            },
            onCloseAutoFocus: e => {
                e.preventDefault();
                restore();
            } }}
    >
        <SearchList
            bind:query
            bind:input
            bind:selected
            {options}
            label={t("editor.language")}
            onchoose={index => {
                const row = options[index];
                if (row) {
                    choose(row.id === "plain" ? null : row.id);
                    open = false;
                }
            }}
        />
    </Popover>
{/if}


<style>
    .code-tools {
        display: flex;
        align-items: center;
        gap: var(--ui-space-1);
        position: absolute;
        top: 0;
        right: 0;
        z-index: 1;
        visibility: hidden;
        background: var(--ui-surface-content);
    }
    :global([data-kind="code"]:is(:hover, .code-active, :focus-within, .source-block)) .code-tools {
        visibility: visible;
    }
    :global(.ui-popover.code-language-picker) {
        width: var(--ui-editor-preview-width);
        padding: 0;
    }
</style>


<script lang="ts">
    import { shortcutText } from "../../keys";
    import { codeLanguages, type CodeLanguage } from "../../../shared/content/codeLanguages";
    import { blockShortcuts } from "../../../shared/content/commands";
    import { t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Popover from "../base/Popover.svelte";
    import Tooltip from "../base/Tooltip.svelte";
    import SearchList from "../globalSearch/SearchList.svelte";
    import ImageViewer from "./ImageViewer.svelte";
    import { type DiagramImage } from "./diagramRender";
    import { tick } from "svelte";

    type Props = {
        getLanguage: () => CodeLanguage | null;
        writable: () => boolean;
        choose: (value: CodeLanguage | null) => void;
        copy: () => void;
        restore: () => void;
        getDiagram: () => DiagramImage | undefined;
        canZoom: () => boolean;
        showSource: () => boolean;
        toggleSource: () => void;
    };

    let { getLanguage, writable, choose, copy, restore, getDiagram, canZoom, showSource, toggleSource }: Props = $props();
    const language = $derived(getLanguage());
    let trigger = $state<HTMLButtonElement>();
    let input = $state<HTMLInputElement>();
    let query = $state("");
    let selected = $state(0);
    let open = $state(false);
    let zoomOrigin = $state<HTMLButtonElement>();
    function showDiagram(event: MouseEvent): void {
        zoomOrigin = event.currentTarget as HTMLButtonElement;
    }
    function closeDiagram(): void {
        const origin = zoomOrigin;
        zoomOrigin = undefined;
        origin?.focus({ preventScroll: true });
    }
    const options = $derived((["plain", ...codeLanguages] as const).map(id => ({ id, title: t(`codeLanguage.${id}`) }))
        .filter(row => (row.title + " " + row.id).toLowerCase().includes(query.trim().toLowerCase())));
    function toggle(event: MouseEvent): void {
        if (!writable()) return;
        trigger = event.currentTarget as HTMLButtonElement;
        query = "";
        selected = 0;
        open = !open;
    }
</script>