<span
    class="icon"
    class:has-artwork={artwork !== undefined}
    data-icon={name}
    style:width={length}
    style:height={length}
    aria-hidden="true"
>
    {#if artwork}
        <span
            class="fluent"
            style:--art-small={`url("${artwork.artwork16 ?? artwork.artwork20}")`}
            style:--art-large={`url("${artwork.artwork20}")`}
        ></span>
    {:else}
        <span class={"codicon codicon-" + name} style:font-size={length}></span>
    {/if}
</span>


<style>
    .icon {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        vertical-align: middle;
        line-height: 1;
        pointer-events: none;
    }
    .icon[data-icon="loading"] {
        animation: icon-spin 1s linear infinite;
    }
    :global([data-motion="off"]) .icon[data-icon="loading"] {
        animation: none;
    }
    @keyframes icon-spin {
        to {
            transform: rotate(1turn);
        }
    }
    .has-artwork {
        container: fluent-icon / inline-size;
    }
    .fluent {
        width: 100%;
        height: 100%;
        background-color: currentColor;
        mask: var(--art-small) center / contain no-repeat;
    }
    .icon[data-icon="dismiss-square"] .fluent {
        /* Match the 14px bounds of nearby Codicons at the default 16px size. */
        mask-size: 125%;
    }
    /* Select the closest drawing using the resolved width, including em, rem and CSS variables. */
    @container fluent-icon (min-width: 18px) {
        .fluent {
            mask-image: var(--art-large);
        }
    }
</style>


<script module lang="ts">
    import arrowUndo16 from "@fluentui/svg-icons/icons/arrow_undo_16_regular.svg?inline";
    import arrowUndo20 from "@fluentui/svg-icons/icons/arrow_undo_20_regular.svg?inline";
    import arrowRedo16 from "@fluentui/svg-icons/icons/arrow_redo_16_regular.svg?inline";
    import arrowRedo20 from "@fluentui/svg-icons/icons/arrow_redo_20_regular.svg?inline";
    import highlight16 from "@fluentui/svg-icons/icons/highlight_16_regular.svg?inline";
    import highlight20 from "@fluentui/svg-icons/icons/highlight_20_regular.svg?inline";
    import textUnderline16 from "@fluentui/svg-icons/icons/text_underline_16_regular.svg?inline";
    import textUnderline20 from "@fluentui/svg-icons/icons/text_underline_20_regular.svg?inline";
    import textColor16 from "@fluentui/svg-icons/icons/text_color_16_regular.svg?inline";
    import textColor20 from "@fluentui/svg-icons/icons/text_color_20_regular.svg?inline";
    import headingOne from "@fluentui/svg-icons/icons/text_header_1_20_regular.svg?inline";
    import headingTwo from "@fluentui/svg-icons/icons/text_header_2_20_regular.svg?inline";
    import headingThree from "@fluentui/svg-icons/icons/text_header_3_20_regular.svg?inline";
    import textClearFormatting16 from "@fluentui/svg-icons/icons/text_clear_formatting_16_regular.svg?inline";
    import textClearFormatting20 from "@fluentui/svg-icons/icons/text_clear_formatting_20_regular.svg?inline";
    import textParagraph16 from "@fluentui/svg-icons/icons/text_paragraph_16_regular.svg?inline";
    import textParagraph20 from "@fluentui/svg-icons/icons/text_paragraph_20_regular.svg?inline";
    import arrowRotateClockwise16 from "@fluentui/svg-icons/icons/arrow_rotate_clockwise_16_regular.svg?inline";
    import arrowRotateClockwise20 from "@fluentui/svg-icons/icons/arrow_rotate_clockwise_20_regular.svg?inline";

    import repeat16 from "@fluentui/svg-icons/icons/arrow_repeat_all_16_regular.svg?inline";
    import repeat20 from "@fluentui/svg-icons/icons/arrow_repeat_all_20_regular.svg?inline";
    import repeatActive16 from "@fluentui/svg-icons/icons/arrow_repeat_all_16_filled.svg?inline";
    import repeatActive20 from "@fluentui/svg-icons/icons/arrow_repeat_all_20_filled.svg?inline";
    import calendarToday from "@fluentui/svg-icons/icons/calendar_today_16_regular.svg?inline";
    import calendarMonth from "@fluentui/svg-icons/icons/calendar_month_16_regular.svg?inline";
    import calendarWeek from "@fluentui/svg-icons/icons/calendar_work_week_16_regular.svg?inline";
    import documentImport from "@fluentui/svg-icons/icons/document_arrow_down_16_regular.svg?inline";

    import cut16 from "@fluentui/svg-icons/icons/cut_16_regular.svg?inline";
    import cut20 from "@fluentui/svg-icons/icons/cut_20_regular.svg?inline";
    import paste16 from "@fluentui/svg-icons/icons/clipboard_paste_16_regular.svg?inline";
    import paste20 from "@fluentui/svg-icons/icons/clipboard_paste_20_regular.svg?inline";

    import codeBlock16 from "@fluentui/svg-icons/icons/code_block_16_regular.svg?inline";
    import codeBlock20 from "@fluentui/svg-icons/icons/code_block_20_regular.svg?inline";
    import documentExport16 from "@fluentui/svg-icons/icons/document_arrow_up_16_regular.svg?inline";
    import documentExport20 from "@fluentui/svg-icons/icons/document_arrow_up_20_regular.svg?inline";
    import documentSearch16 from "@fluentui/svg-icons/icons/document_search_16_regular.svg?inline";
    import documentSearch20 from "@fluentui/svg-icons/icons/document_search_20_regular.svg?inline";

    import mathFormula16 from "@fluentui/svg-icons/icons/math_formula_16_regular.svg?inline";
    import mathFormula20 from "@fluentui/svg-icons/icons/math_formula_20_regular.svg?inline";
    import dismissSquare from "@fluentui/svg-icons/icons/dismiss_square_20_regular.svg?inline";

    const codicons = [
        "add", "agent", "arrow-down", "arrow-left", "arrow-right", "arrow-up", "bell", "bell-dot", "bold", "book", "calendar",
        "check", "chevron-down", "chevron-left", "chevron-right", "chevron-up", "circle-small-filled",
        "close", "code", "comment", "copy", "dash", "debug-pause", "edit", "file", "file-media", "file-pdf", "file-text", "file-zip", "filter",
        "folder-opened", "gripper", "group-by-ref-type", "home",
        "horizontal-rule", "info", "italic", "keyboard", "layout", "layout-sidebar-left", "layout-sidebar-right", "library", "link", "link-external", "loading",
        "list-ordered", "list-unordered", "ellipsis", "music", "play-circle", "project", "quote", "refresh", "rss", "search",
        "settings-gear", "sort-precedence", "split-horizontal", "split-vertical", "strikethrough", "symbol-color", "symbol-operator",
        "sync", "table", "trash", "wand", "warning", "zoom-in", "zoom-out",
        "clear-all", "debug-restart", "export", "go-to-file", "history", "list-selection", "pin", "pinned",
        "replace", "save", "screen-full", "sign-out", "terminal", "tools", "archive", "checklist", "close-all", "discard",
        "expand-all", "file-code", "folder", "law", "note", "question", "references", "symbol-property", "tasklist"
    ] as const;

    const fluent = {
        "math-formula": { artwork16: mathFormula16, artwork20: mathFormula20 },
        "code-block": { artwork16: codeBlock16, artwork20: codeBlock20 },
        "document-export": { artwork16: documentExport16, artwork20: documentExport20 },
        "document-search": { artwork16: documentSearch16, artwork20: documentSearch20 },
        "dismiss-square": { artwork20: dismissSquare },
        cut: { artwork16: cut16, artwork20: cut20 },
        "clipboard-paste": { artwork16: paste16, artwork20: paste20 },
        "calendar-today": { artwork20: calendarToday },
        "calendar-month": { artwork20: calendarMonth },
        "calendar-week": { artwork20: calendarWeek },
        "document-import": { artwork20: documentImport },
        repeat: { artwork16: repeat16, artwork20: repeat20 },
        "repeat-active": { artwork16: repeatActive16, artwork20: repeatActive20 },
        undo: { artwork16: arrowUndo16, artwork20: arrowUndo20 },
        redo: { artwork16: arrowRedo16, artwork20: arrowRedo20 },
        "text-highlight": { artwork16: highlight16, artwork20: highlight20 },
        underline: { artwork16: textUnderline16, artwork20: textUnderline20 },
        "text-color": { artwork16: textColor16, artwork20: textColor20 },
        "heading-1": { artwork20: headingOne },
        "heading-2": { artwork20: headingTwo },
        "heading-3": { artwork20: headingThree },
        "clear-formatting": { artwork16: textClearFormatting16, artwork20: textClearFormatting20 },
        paragraph: { artwork16: textParagraph16, artwork20: textParagraph20 },
        "rotate-clockwise": { artwork16: arrowRotateClockwise16, artwork20: arrowRotateClockwise20 }
    };
    type FluentName = keyof typeof fluent;
    export type IconName = typeof codicons[number] | FluentName;
    export const iconNames: IconName[] = [...codicons, ...Object.keys(fluent) as FluentName[]];
    export const fluentIcons: Partial<Record<IconName, { artwork16?: string; artwork20: string }>> = fluent;
</script>


<script lang="ts">
    import "@vscode/codicons/dist/codicon.css";
    let { name, size = 16 }: { name: IconName; size?: number | string } = $props();
    const artwork = $derived(fluentIcons[name]);
    const length = $derived(typeof size === "number" ? size + "px" : size);
</script>