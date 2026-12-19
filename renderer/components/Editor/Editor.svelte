{#each [...mediaInsertions.jobs] as [job, transfer] (job)}
    {#if transfer}
        <div class="media-transfer" role="status">
            <span>{t("editor.mediaTransfer", transfer)}</span>
            <progress
                aria-label={t("editor.mediaTransfer", transfer)}
                max={transfer.length || 1}
                value={transfer.length ? transfer.bytes : undefined}
            ></progress>
            <Button variant="text" onclick={() => job.cancel.abort()}>{t("dialog.cancel")}</Button>
        </div>
    {/if}
{/each}
{#if showFind && editor}
    <PageFind
        bind:this={findBox}
        {editor}
        initialQuery={findQuery}
        onquery={value => findQuery = value}
        onmatch={showMatch}
        onclose={closeFind}
    />
{/if}
<div
    class="editor editor-canvas"
    style:--code-indent={values.editor.codeIndent}
    class:full-width={values.appearance.pageWidth === "full"}
    class:paper={session.state.page?.kind === "paper"}
    bind:this={root}
    role="presentation"
    ondragstart={trackEditorDrag}
    ondragovercapture={mediaDragOver}
    ondragleave={mediaDragLeave}
    ondropcapture={mediaDrop}
    onclickcapture={followWebLink}
    onauxclickcapture={followWebLink}
    onpointerdowncapture={marginDown}
    oncontextmenucapture={context}
    onpointermove={hover}
    onpointerleave={() => {
        if (!menu && !picker && !gesture) handle = null;
        clearPreview();
    }}
>
    <Menu
        context
        bind:open={bodyOpen}
        items={[...spellingItems, ...bodyItems(editingCommand, !locked, !!editor && formulaField(editor.state, editor.state.selection.from, editor.state.selection.to), contextReference)]}
        onrestore={restoreEditor}
    >
        {#snippet trigger({ props })}
            <div
                {...props}
                tabindex="-1"
                class="editor-column"
                bind:this={host}
            {@attach documentLabels}
                oncontextmenu={event => {
                    if (!(event.target as Element).closest(".view-block")) (props.oncontextmenu as (event: MouseEvent) => void)?.(event);
                }}
                onkeydown={event => {
                    if (!(event.target as Element).closest(".view-block")) (props.onkeydown as (event: KeyboardEvent) => void)?.(event);
                }}
            ></div>
        {/snippet}
    </Menu>
    {#each bands as rect (rect.y)}
        <div
            class="block-band"
            style:left={rect.x + "px"}
            style:top={rect.y + "px"}
            style:width={rect.width + "px"}
            style:height={rect.height + "px"}
        ></div>
    {/each}
    {#if marquee}
        <div
            class="marquee"
            style:left={marquee.x + "px"}
            style:top={marquee.y + "px"}
            style:width={marquee.width + "px"}
            style:height={marquee.height + "px"}
        ></div>
    {/if}
    {#if indicator}
        <div
            class="drop-line"
            style:transform={`translate3d(${indicator.left}px, ${indicator.top}px, 0)`}
            style:width={(indicator.right - indicator.left) + "px"}
        ></div>
    {/if}
    {#if handle && !locked}
        <div
            class="handle"
            class:list-handle={handle.kind === "ordered_list" || handle.kind === "unordered_list"}
            style:top={handle.top + "px"}
            style:left={handle.left + "px"}
        >
            <IconButton
                icon={commandIcons.blockMenu}
                label={commandLabel("blockMenu")}
                shortcut={commandShortcut("blockMenu")}
                onpointerdown={handleDown}
                onclick={event => {
                    if (!event.detail) setBlockMenu(true);
                }}
                oncontextmenu={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    setBlockMenu(true);
                }}
            />
            {#if handle.children}
                <IconButton
                    icon={handle.folded ? actionIcons.expand : actionIcons.collapse}
                    aria-expanded={!handle.folded}
                    label={t(handle.folded ? "editor.unfold" : "editor.fold")}
                    shortcut={shortcutText(blockShortcuts.fold)}
                    onpointerdown={event => event.preventDefault()}
                    onclick={() => toggleFold()}
                />
            {/if}
            <Menu
                align="start"
                bind:open={() => menu, setBlockMenu}
                anchor={handleAnchor}
                items={blockItems({ ...handle, ...groupFold }, convert, act, pick, move, !!groupFold, showReference)}
                onrestore={restoreEditor}
            />
        </div>
    {/if}
</div>
<span hidden bind:this={linkGlyph}><Icon name="link-external" size="1em" /></span>
{#if slash && editor}
    <SuggestionMenu
        items={suggestions}
        selected={suggestionIndex}
        onselect={insertSuggestion}
        bounds={caretBounds}
        label={t("editor.insertBlock")}
        onclose={() => slash = null}
    />
{/if}
{#if picker}
    <TargetPicker
        mode={picker === "sync" ? "sync" : "reference"}
        position={picker === "inline" ? pickerPosition : undefined}
        onselect={choose}
        oncreate={picker === "sync" ? undefined : createTarget}
        onclose={cancelPicker}
    />
{/if}
{#if preview}
    <ReferencePreview anchor={preview.anchor} onclose={() => preview = null}><ReferenceView {session} target={preview.target} hover /></ReferencePreview>
{/if}
{#if pasteChoice}
    <Menu
        align="start"
        bind:open={() => !!pasteChoice, pasteOpen}
        first
        anchor={{ getBoundingClientRect: () => new DOMRect(pasteChoice?.x, pasteChoice?.y, 0, 0) }}
        items={pasteItems(synced => void perform(() => paste(synced)))}
        onrestore={restoreEditor}
    />
{/if}
{#if webChoice}
    <Menu
        align="start"
        bind:open={() => !!webChoice, value => !value && resolveWebPaste(false)}
        first
        anchor={{ getBoundingClientRect: () => new DOMRect(webChoice?.x, webChoice?.y, 0, 0) }}
        items={[{ label: t("editor.pasteLink"), icon: actionIcons.inlineReference, onselect: () => resolveWebPaste(false) },
            { label: t("editor.embedImage"), icon: "file-media", onselect: () => resolveWebPaste(true) }]}
        onrestore={restoreEditor}
    />
{/if}
{#if gallery}<ImageViewer images={gallery.images} start={gallery.start} onclose={closeImage} />{/if}
{#if editor}
    <Toolbar
        bind:this={toolbar}
        {editor}
        history={session.state.history}
        dirty={session.state.dirty}
        onlink={openLink}
        onformula={formatFormula}
    />
{/if}
{#if linkEdit}
    <LinkInput
        initial={linkEdit.initial}
        anchor={{ getBoundingClientRect: () => linkEdit?.bounds ?? new DOMRect() }}
        onconfirm={confirmLink}
        onclose={closeLink}
    />
{/if}


<style>
    .media-transfer {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--ui-space-3);
        padding-inline: var(--ui-editor-gutter);
        min-height: var(--ui-toolbar-height);
        background: var(--ui-surface-window);
        border-block-end: var(--ui-stroke) solid var(--ui-divider);
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
    }
    .media-transfer progress {
        flex: 1;
        min-width: 0;
        accent-color: var(--ui-accent);
    }
    .editor {
        --handle-gap: var(--ui-space-2);
        position: relative;
        flex: 1;
        min-height: var(--ui-editor-min-height);
    }
    .editor[data-gesture]::after {
        content: "";
        position: absolute;
        inset: 0;
        z-index: 3;
    }
    .editor[data-gesture="drag"]::after {
        cursor: grabbing;
    }
    .editor[data-gesture="marquee"]::after {
        cursor: crosshair;
    }
    .handle {
        cursor: default;
        display: flex;
        position: absolute;
        transform: translate(calc(-100% - var(--handle-gap)), -50%);
        z-index: 2;
        color: var(--ui-text-secondary);
    }
    .block-band {
        position: absolute;
        z-index: 1;
        pointer-events: none;
        background: var(--ui-editor-block-selection);
    }
    .editor-column {
        position: relative;
        z-index: 1;
        /* Center the column when possible, reserving room for both buttons in narrow panes. */
        margin-inline-start: max(0px, (100% - var(--ui-editor-content-width)) / 2,
            2 * var(--ui-button-height) + var(--handle-gap) - var(--ui-editor-gutter));
    }
    .full-width .editor-column {
        max-width: none;
        margin-inline-start: max(0px, 2 * var(--ui-button-height) + var(--handle-gap) - var(--ui-editor-gutter));
    }
    .marquee {
        position: absolute;
        z-index: 1;
        pointer-events: none;
        border: var(--ui-stroke) solid var(--ui-accent);
        background: color-mix(in srgb, var(--ui-text-selection) 45%, transparent);
    }
    .drop-line {
        position: absolute;
        inset: calc(var(--ui-active-border) / -2) auto auto 0;
        height: var(--ui-active-border);
        background: var(--ui-accent);
        z-index: 1;
        pointer-events: none;
    }
    .list-handle {
        margin-inline-start: calc(-1 * var(--ui-editor-indent));
    }
</style>


<script lang="ts">
    import { actionIcons, commandIcons } from "../utils/commandIcons";
    import { commandShortcut } from "../../keybindings.svelte";
    import { pressedStep, primaryModifier, otherModifier, localShortcut, shortcutText } from "../../keys";
    import Icon from "../utils/Icon.svelte";
    import { LabloomError } from "../../../shared/failure";
    import { mount, onMount, tick, unmount, untrack } from "svelte";
    import { Editor, Extension } from "@tiptap/core";
    import History from "@tiptap/extension-history";
    import { type Node as DocNode } from "@tiptap/pm/model";
    import { NodeSelection, TextSelection, type EditorState, type SelectionBookmark, type Transaction } from "@tiptap/pm/state";
    import { type EditorView } from "@tiptap/pm/view";
    import { Mapping, type Step } from "@tiptap/pm/transform";
    import { commandLabel, t } from "../../i18n.svelte";
    import { isComposingKey, blockShortcuts, tableShortcuts } from "../../../shared/content/commands";
    import { registerEditing, type EditingCommand } from "../layout/commands";
    import { openPage, openTarget, openViewBlock } from "../layout/navigation";
    import { recoveryState } from "../layout/recoveryState.svelte";
    import Menu, { type MenuItem } from "../base/Menu.svelte";
    import { hasOpenLayer } from "../base/topLayer";
    import IconButton from "../base/IconButton.svelte";
    import Button from "../base/Button.svelte";
    import Backlinks from "../Knowledge/Backlinks.svelte";
    import { type BlockAction, block as blockItems, body as bodyItems, paste as pasteItems } from "./menus";
    import { type BlockMedia, type MediaKind, type ReferenceDisplay, type Target, type ContentBlockKind } from "../../../shared/types/content";
    import { blockText, convertInline, hasBodyPreview, isMediaKind, payload } from "../../../shared/content/blocks";
    import { isImageURL, pastedURL } from "../../../shared/content/media";
    import { type PageSession } from "../Knowledge/pageSession.svelte";
    import { perform } from "../Knowledge/feedback.svelte";
    import { readingTabs } from "../Tab/activity.svelte";
    import { values } from "../layout/preferences.svelte";
    import { tabState } from "../Tab/state.svelte";
    import ReferenceView from "../Knowledge/ReferenceView.svelte";
    import ReferencePreview from "./ReferencePreview.svelte";
    import TargetPicker from "../Knowledge/TargetPicker.svelte";
    import Toolbar from "./Toolbar.svelte";
    import PageFind from "./PageFind.svelte";
    import LinkInput from "./LinkInput.svelte";
    import { matchRange, type Match } from "./pageFind";
    import SuggestionMenu from "../base/SuggestionMenu.svelte";
    import { codeKeys, pasteCode } from "./codeEdit";
    import { fold, reveal, skipFold, visibleCaret } from "./folding";
    import { inputAction, convertPrefix, restoreLiteral, type InputAction } from "./inputConversion";
    import { openFormula } from "./formulaView.svelte";
    import { formulaField, formulaSelection } from "./formulaEdit";
    import { insertItems, slashTrigger, type Trigger } from "./slash";
    import { BlockSelection, adjacent, bandThreshold, movingBlocks, selectionDecorations, wholeSelection } from "./blockSelection";
    import { moveBlocks, dropAt, relativeDrop, type Drop } from "./blockMove";
    import { dragPreview } from "./dragPreview";
    import { trackPointer } from "./pointerGesture";
    import { blockPosition, clickPage, followTextSelection, containingBlock, handleRowAtHeight, inMargin, intersectingBlocks, rowAtHeight } from "./pagePointer";
    import { blankBlock, blockData, blockJSON, canNest, childIds, documentEdit, indexDoc, isSourceLine, kindOf, pageDocument, removesReference, subtree, type Location } from "./document";
    import { backlinkRow, documentLabels, documentViews } from "./documentView.svelte";
    import { copyBlocks, editing, located, remoteEdit, selectionIn, syncInsert } from "./transactions";
    import { mediaViews } from "./mediaView.svelte";
    import { viewNodes } from "./viewNode.svelte";
    import { defaultBlockView } from "../../../shared/workspace/viewBlock";
    import ImageViewer, { type ViewImage } from "./ImageViewer.svelte";
    import { clipboardMedia, formulaClipboardText, pasteBlocks, pasteHTML, readClipboard, remapClipboardMedia, writeClipboard, type BlockClipboard } from "./clipboard";
    import { finishClipboardWebLinks, readClipboardWebLinks, webLinkClipboard } from "./extensions/mark/webLink";
    import { MediaInsertions, copyLocal, insertMedia, localFiles, localPaths, mediaNode, probeMedia, type MediaAnchor } from "./mediaInsert";
    import { onlineNodes, readWebContent, uri, urlText, webParts, type WebPart } from "./webImages";
    import { borders, borderPlugin } from "./syncBorder";
    import { inverse, patchDocument, replay } from "./reconcile";
    import { anchors } from "../Tab/anchors";

    type Props = {
        session: PageSession;
        tabId: string;
        pageAnchor?: boolean;
        readOnly?: boolean;
    };

    let { session, tabId, pageAnchor = false, readOnly: pageReadOnly = false }: Props = $props();
    const readOnly = $derived(pageReadOnly || !!recoveryState.current);
    let root: HTMLDivElement;
    let host: HTMLDivElement;
    const blockMovement: Record<string, "up" | "down" | "indent" | "outdent"> = {
        [blockShortcuts.up]: "up", [blockShortcuts.down]: "down", [blockShortcuts.indent]: "indent", [blockShortcuts.outdent]: "outdent"
    };
    let editor = $state.raw<Editor | null>(null);
    let toolbar = $state<Toolbar>();
    let findBox = $state<PageFind>();
    let showFind = $state(false);
    let findQuery = $state("");
    let linkEdit = $state.raw<{ initial: string; bounds: DOMRect; bookmark: SelectionBookmark } | null>(null);
    let linkGlyph: HTMLSpanElement;
    let backlinkElement: HTMLDivElement | undefined;
    let workspaceId = "";
    let pasting = $state(false);
    let gallery = $state.raw<{ images: ViewImage[]; start: number; anchor: HTMLElement } | null>(null);
    const mediaInsertions = new MediaInsertions(() => session, () => readOnly);
    function openImage(pos: number, anchor: HTMLElement): void {
        const instance = editor;
        if (!instance || instance.isDestroyed || instance.view.composing) return;
        const files = session.state.page?.mediaFiles, images: ViewImage[] = [];
        let start = -1;
        instance.state.doc.descendants((node, position) => {
            if (node.type.name === "mediaBlock" && node.attrs.kind === "image") {
                if (position === pos) start = images.length;
                const block = blockData(node), media = block.payload.media!;
                images.push({ media, caption: blockText(block), name: media.fileId === null ? media.name : files?.[media.fileId]?.originalName ?? "" });
            }
            return node.type.name === "pageBlock";
        });
        if (start >= 0) gallery = { images, start, anchor };
    }
    function closeImage(): void {
        const anchor = gallery?.anchor;
        gallery = null;
        void tick().then(() => {
            if (anchor?.isConnected) anchor.focus({ preventScroll: true });
            else restoreEditor();
        });
    }
    type PasteChoice = {
        clipboard: BlockClipboard;
        bookmark: SelectionBookmark;
        x: number;
        y: number;
    };
    let pasteChoice = $state.raw<PasteChoice | null>(null);
    let pendingPaste: PasteChoice | null = null;
    let webChoice = $state.raw<{ url: string; bookmark: SelectionBookmark; x: number; y: number } | null>(null);
    const locked = $derived(readOnly || pasting || !!pasteChoice || !!webChoice || mediaInsertions.isCommitting()
        || readingTabs.has(tabId) || session.state.loading || !!session.state.page?.attributes.deleted);
    type Handle = {
        id: string;
        pos: number;
        top: number;
        left: number;
        kind: ContentBlockKind;
        shared: boolean;
        folded: boolean;
        children: boolean;
        caption?: boolean;
        reference?: { target: Target | null; display: ReferenceDisplay };
    };
    let handle = $state.raw<Handle | null>(null);
    let menu = $state(false);
    let picker = $state<"inline" | "reference" | "sync" | "retarget" | null>(null);
    let groupFold = $state.raw<(Pick<Handle, "folded" | "children" | "shared"> & { media: boolean }) | null>(null);
    let pickerVersion = 0;
    let pickerDoc: DocNode | null = null;
    let menuOrigin: SelectionBookmark | null = null;
    let bodyOpen = $state(false);
    let caret: SelectionBookmark | null = null;
    let preview = $state.raw<{ target: Target; pos: number; anchor: HTMLElement } | null>(null);
    let pickerPosition = $state<{ x: number; y: number; left: number; right: number; bottom: number }>();
    let hoveredReference: HTMLElement | null = null, previewTimer: ReturnType<typeof setTimeout> | undefined;
    let slash = $state.raw<Trigger | null>(null);
    let suggestionIndex = $state(0);
    let insertedView: string | undefined;
    const suggestions = $derived(slash ? insertItems(slash.query) : []);
    function caretBounds(): DOMRect {
        if (!editor || editor.isDestroyed) return new DOMRect();
        const { left, top, bottom } = editor.view.coordsAtPos(editor.state.selection.head);
        return new DOMRect(left, top, 0, bottom - top);
    }
    function insertSuggestion(index: number): void {
        const item = suggestions[index], range = slash, instance = editor;
        if (!item || !range || !instance || locked || instance.view.composing) return;
        slash = null;
        if (isMediaKind(item.kind)) {
            const kind = item.kind;
            importFiles(instance, { bookmark: instance.state.selection.getBookmark(),
                text: { from: range.from, to: range.to, text: instance.state.doc.textBetween(range.from, range.to, "\n") } },
                async () => localPaths(await window.api.attachments.choose(kind)), kind);
            return;
        }
        const tr = instance.state.tr.delete(range.from, range.to), loc = located(tr);
        if (!loc) return;
        if (item.kind === "inline-formula") {
            instance.view.dispatch(tr);
            openFormula(instance.view);
            return;
        }
        if (item.kind === "inline" || item.kind === "reference" || item.kind === "sync") {
            instance.view.dispatch(tr);
            const el = instance.view.nodeDOM(loc.pos);
            if (el instanceof HTMLElement) placeHandle(el, loc);
            pick(item.kind);
            return;
        }
        const viewType = item.kind === "table-view" ? "table" : item.kind === "board-view" ? "board" : item.kind === "calendar-view" ? "calendar" : undefined;
        const empty = !loc.node.firstChild!.content.size && (loc.node.childCount === 1 || canNest(item.kind));
        const start = empty ? loc.pos : loc.pos + loc.node.nodeSize;
        let node = viewType ? instance.schema.nodes.view.create({ view: defaultBlockView(viewType, session.state.definitions) })
            : blankBlock(instance.schema, item.kind as ContentBlockKind);
        if (empty) {
            if (node.type.name === "pageBlock") node = node.copy(loc.node.content);
            node = node.type.create({ ...node.attrs, blockId: loc.node.attrs.blockId, collapsed: loc.node.attrs.collapsed }, node.content);
        }
        if (viewType) {
            insertedView = node.attrs.blockId || crypto.randomUUID();
            node = node.type.create({ ...node.attrs, blockId: insertedView });
            session.checkpoint();
        }
        tr.replaceWith(start, empty ? start + loc.node.nodeSize : start, node);
        if (viewType) {
            instance.view.dispatch(tr.setSelection(new BlockSelection(tr.doc, start, start)).scrollIntoView());
            session.checkpoint();
            insertedView = undefined;
            return;
        }
        instance.view.dispatch(selectionIn(tr, start + (node.isAtom ? node.nodeSize : 2)).scrollIntoView());
        instance.view.focus();
    }
    function suggestionKey(event: KeyboardEvent): boolean {
        if (!slash) return false;
        if (event.key === "Escape") slash = null;
        else if (event.key === "Enter") {
            if (suggestions.length) insertSuggestion(suggestionIndex);
            else slash = null;
        }
        else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            const count = suggestions.length;
            if (count) suggestionIndex = (suggestionIndex + count + (event.key === "ArrowUp" ? -1 : 1)) % count;
        }
        else return false;
        return true;
    }
    let literal: { before: EditorState; after: EditorState } | null = null;
    let brackets: SelectionBookmark | null = null;
    function applyInput(instance: Editor, action: InputAction): void {
        const before = instance.state;
        if (action === "inline") {
            const end = before.selection.head;
            pick("inline");
            if (picker) brackets = TextSelection.create(before.doc, end - 2, end).getBookmark();
            return;
        }
        session.checkpoint();
        instance.view.dispatch(typeof action === "object" ? before.tr.replaceWith(action.from, before.selection.head,
            before.schema.nodes.formula.create({ source: action.source })).setStoredMarks([]) : convertPrefix(before, action));
        session.checkpoint();
        literal = { before, after: instance.state };
    }
    function formatAvailable(requireText = false): boolean {
        if (!editor || locked || editor.view.composing || isSourceLine(editor.state.selection.$head.parent)) return false;
        const { selection, doc } = editor.state;
        return !requireText || selection instanceof TextSelection && !selection.empty && !!doc.textBetween(selection.from, selection.to);
    }
    function formatFormula(): void {
        const instance = editor;
        if (!instance || !formatAvailable(true)) return;
        const source = formulaSelection(instance.state);
        if (!source) return;
        session.checkpoint();
        instance.view.dispatch(instance.state.tr.replaceSelectionWith(instance.schema.nodes.formula.create({ source }), false));
        session.checkpoint();
        instance.view.focus();
    }
    function conversionTarget(): Location | null {
        if (!editor || locked || editor.view.composing) return null;
        const whole = wholeSelection(editor.state.selection);
        const node = whole && editor.state.doc.nodeAt(whole.first);
        const loc = whole && node ? { pos: whole.first, node } : located(editor.state);
        if (!loc || loc.node.type.name === "pageTitle") return null;
        return selectedBlocks(loc).some(place => isMediaKind(kindOf(place.node)) || kindOf(place.node) === "view") ? null : loc;
    }
    function findPage(): void {
        if (!editor || editor.view.composing) return;
        if (showFind) {
            findBox?.focusInput();
            return;
        }
        const { doc, selection } = editor.state;
        if (selection instanceof TextSelection && !selection.empty) {
            const text = doc.textBetween(selection.from, selection.to, "\n", "\n");
            if (text && !/[\r\n]/.test(text)) findQuery = text;
        }
        showFind = true;
    }
    function showMatch(match: Match, select: boolean): void {
        if (!editor || editor.isDestroyed || editor.view.composing) return;
        const tr = editor.state.tr, resolved = tr.doc.resolve(match.from);
        for (let depth = 1; depth < resolved.depth; depth++) {
            const node = resolved.node(depth);
            if (node.attrs.collapsed && resolved.index(depth) > 0) fold(tr, { node, pos: resolved.before(depth) }, false);
        }
        if (select) tr.setSelection(TextSelection.create(tr.doc, match.from, match.to));
        if (tr.docChanged) {
            if (locked) tr.setMeta(remoteEdit, true);
            else session.checkpoint();
        }
        if (tr.docChanged || select) editor.view.dispatch(tr);
        if (tr.docChanged && !locked) session.checkpoint();
    }
    function closeFind(): void {
        showFind = false;
        const instance = editor;
        void tick().then(() => {
            if (!instance || instance.isDestroyed || instance.view.dom.closest("[data-tabs-content][hidden]")) return;
            instance.view.dom.focus({ preventScroll: true });
            instance.view.focus();
        });
    }
    function openLink(): void {
        if (!formatAvailable(true) || !editor) return;
        const { selection, doc, schema } = editor.state;
        let initial = "";
        doc.nodesBetween(selection.from, selection.to, node => {
            if (node.isText && !initial) initial = String(schema.marks.webLink.isInSet(node.marks)?.attrs.href ?? "");
        });
        const bounds = matchRange(editor.view, selection).getBoundingClientRect();
        linkEdit = { initial, bounds, bookmark: selection.getBookmark() };
    }
    function closeLink(restore: boolean): void {
        const edit = linkEdit;
        linkEdit = null;
        if (restore && edit) {
            restoreBookmark(edit.bookmark);
            void tick().then(restoreEditor);
        }
    }
    function confirmLink(url: string | null): void {
        if (!editor || !linkEdit || locked || editor.view.composing) return;
        const current = editor.state, saved = linkEdit.bookmark.resolve(current.doc);
        const { from, to } = saved;
        const mark = current.schema.marks.webLink;
        const tr = current.tr.setSelection(saved).removeMark(from, to, mark);
        if (url) tr.addMark(from, to, mark.create({ href: url }));
        if (tr.docChanged && !tr.doc.eq(current.doc)) {
            session.checkpoint();
            editor.view.dispatch(tr);
            session.checkpoint();
        }
        closeLink(true);
    }

    function editingCommand(command: EditingCommand | "inlineFormula"): void {
        if (!editor) return;
        if (command === "blockMenu") {
            keyboardBlock();
            return;
        }
        if (menuOrigin) restoreBookmark(menuOrigin);
        if (command === "inlineReference") {
            pick("inline");
            return;
        }
        if (command === "inlineFormula") {
            menuOrigin = null;
            openFormula(editor.view);
            return;
        }
        menuOrigin = null;
        editor.view.focus();
        if (command === "undo" || command === "redo") {
            void session.undo(command);
            return;
        }
        if (command === "selectAll") editor.commands.selectAll();
        else document.execCommand(command);
    }
    let spellingItems = $state.raw<MenuItem[]>([]);
    let contextReference = $state(true);
    let nativeSpelling: (() => void) | undefined;
    let forwarding = false;
    function setMenuOrigin(instance: Editor, pos?: number): void {
        const { selection } = instance.state;
        if (pos !== undefined && (pos < selection.from || pos > selection.to)) instance.view.dispatch(selectionIn(instance.state.tr, pos));
        menuOrigin = instance.state.selection.getBookmark();
        contextReference = instance.state.selection.$head.parent.type.name !== "formulaLine";
    }
    function checkSpelling(instance: Editor, pos: number, event: MouseEvent): boolean {
        const doc = instance.state.doc, point = doc.resolve(pos);
        if (!point.parent.isTextblock || isSourceLine(point.parent)) return false;
        const text = point.parent.textBetween(0, point.parent.content.size, "", "\ufffc");
        const match = [...text.matchAll(/[a-z]+(?:['’][a-z]+)*/gi)].find(m => m.index <= point.parentOffset && m.index + m[0].length >= point.parentOffset);
        if (!match) return false;
        const word = match[0], start = point.start() + match.index;
        const setItems = (suggestions: string[]): void => {
            spellingItems = [
                ...suggestions.map(label => ({ label, onselect() {
                    if (locked || editor !== instance || instance.state.doc !== doc) return;
                    session.checkpoint();
                    menuOrigin = null;
                    instance.view.dispatch(instance.state.tr.insertText(label, start, start + word.length).scrollIntoView());
                    session.checkpoint();
                } })),
                { label: t("editor.addToDictionary"), onselect: () => window.api.app.addToDictionary(word) },
                { separator: true }
            ];
        };
        const suggestions = window.spellingSuggestions(word);
        if (suggestions) setItems(suggestions);
        else if (event.isTrusted) {
            // Windows can supply suggestions only through the native context-menu event.
            const { clientX, clientY } = event;
            const stop = window.api.app.onSpelling((misspelled, alternatives) => {
                nativeSpelling?.();
                if (instance !== editor || instance.state.doc !== doc || !host.isConnected) return;
                if (misspelled === word) setItems(alternatives);
                setMenuOrigin(instance, pos);
                forwarding = true;
                host.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY }));
                forwarding = false;
            });
            nativeSpelling = () => {
                stop();
                nativeSpelling = undefined;
            };
            event.stopPropagation();
            return true;
        }
        return false;
    }
    $effect(() => {
        const instance = editor, enabled = values.editor.spellcheck;
        if (instance) instance.view.dom.spellcheck = enabled;
        return () => nativeSpelling?.();
    });
    function context(event: MouseEvent): void {
        if (forwarding) return;
        nativeSpelling?.();
        spellingItems = [];
        if (!editor || !(event.target instanceof Element) || event.target.closest(".handle,.view-block")) return;
        if (editor.view.composing || event.target.closest(".editor-backlinks")) {
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        const pos = event.target === host ? undefined : editor.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        if (pos !== undefined && values.editor.spellcheck && !locked && host.contains(event.target)
            && checkSpelling(editor, pos, event)) return;
        setMenuOrigin(editor, pos);
        if (!host.contains(event.target)) {
            event.preventDefault();
            host.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY }));
        }
    }
    function setBlockMenu(value: boolean): void {
        if (value && (!editor || editor.view.composing)) return;
        groupFold = null;
        if (value) {
            menuOrigin = editor!.state.selection.getBookmark();
            const loc = target();
            const places = loc ? selectedBlocks(loc) : [];
            if (places.length > 1) {
                const parents = places.filter(p => p.node.type.name === "pageBlock" && p.node.childCount > 1);
                groupFold = { children: !!parents.length, folded: !!parents.length && parents.every(p => p.node.attrs.collapsed),
                    shared: places.some(place => (editor!.view.nodeDOM(place.pos) as HTMLElement | null)?.classList.contains("sync-block")),
                    media: places.some(place => isMediaKind(kindOf(place.node)) || kindOf(place.node) === "view") };
            }
        }
        menu = value;
    }
    function pasteOpen(value: boolean): void {
        if (!value && pasteChoice) cancelPaste();
    }
    function restoreBookmark(bookmark: SelectionBookmark): void {
        if (!editor || editor.isDestroyed) return;
        const selection = bookmark.resolve(editor.state.doc);
        if (!selection.eq(editor.state.selection)) editor.view.dispatch(editor.state.tr.setSelection(selection));
    }
    function restoreEditor(): void {
        if (picker || pasting || pasteChoice || webChoice || !editor || editor.isDestroyed) return;
        if (!editor.view.dom.isConnected || editor.view.dom.closest("[data-tabs-content][hidden]")) return;
        if (menuOrigin) restoreBookmark(menuOrigin);
        menuOrigin = null;
        editor.view.focus();
    }
    function cancelPicker(): void {
        if (caret) restoreBookmark(caret);
        close();
        void tick().then(restoreEditor);
    }
    function cancelPaste(): void {
        const saved = pasteChoice?.bookmark;
        pasteChoice = null;
        pendingPaste = null;
        if (saved) restoreBookmark(saved);
        void tick().then(restoreEditor);
    }
    function keyboardBlock(): boolean {
        if (!editor || locked || editor.view.composing) return false;
        const sel = editor.state.selection;
        const selection = wholeSelection(sel);
        const loc = selection ? { pos: selection.first, node: editor.state.doc.nodeAt(selection.first)! } : located(editor.state);
        if (!loc || loc.node.type.name === "pageTitle") return false;
        const element = editor.view.nodeDOM(loc.pos);
        if (!(element instanceof HTMLElement)) return false;
        placeHandle(element, loc);
        setBlockMenu(true);
        return true;
    }
    async function offerPaste(clipboard: BlockClipboard): Promise<void> {
        const instance = editor;
        if (!instance || locked) return;
        const ids = clipboardMedia(clipboard.slice);
        if (workspaceId && workspaceId !== clipboard.workspaceId && ids.length) {
            const bookmark = instance.state.selection.getBookmark();
            void mediaInsertions.run(instance, { bookmark }, async job => {
                const copied = await mediaInsertions.collect(job, ids, id => clipboard.files?.[id]?.originalName ?? id, async (id, transfer) => {
                    const source = clipboard.files?.[id];
                    if (!source) throw new LabloomError({ kind: "attachment-missing" });
                    const file = await window.api.attachments.importPath(transfer, source.path, source, true);
                    job.files.push(file.id);
                    return file;
                });
                const files = new Map<string, BlockMedia>(ids.map((id, index) => [id,
                    copied[index] ? { fileId: copied[index].id } : { fileId: null, name: clipboard.files?.[id]?.originalName || t("block.file") }]));
                const slice = remapClipboardMedia(clipboard.slice, files);
                return (state, anchor) => "bookmark" in anchor ? state.tr.setSelection(anchor.bookmark.resolve(state.doc)).replaceSelection(copyBlocks(slice)) : state.tr;
            });
            return;
        }
        const at = instance.view.coordsAtPos(instance.state.selection.from);
        const choice = pendingPaste = { clipboard, bookmark: instance.state.selection.getBookmark(), x: at.left, y: at.bottom };
        pasting = true;
        try {
            if (!await session.flush() || instance.isDestroyed) return;
            const available = await window.api.pages.syncBlocks(clipboard.workspaceId, clipboard.ids);
            if (instance.isDestroyed || pendingPaste !== choice) return;
            pasteChoice = choice;
            if (!available) await paste(false);
        }
        finally {
            pasting = false;
            if (!pasteChoice) pendingPaste = null;
        }
    }
    async function paste(synced: boolean): Promise<void> {
        const choice = pasteChoice, instance = editor;
        if (!choice || !instance || instance.isDestroyed) return;
        pasteChoice = null;
        pasting = true;
        try {
            if (!await session.flush() || instance.isDestroyed) return;
            const current = synced ? await window.api.pages.syncBlocks(choice.clipboard.workspaceId, choice.clipboard.ids) : undefined;
            if (synced && !current) throw new LabloomError({ kind: "block-sync-unavailable" });
            if (current) await session.objects(current.map(block => block.id));
            if (instance.isDestroyed) return;
            const state = instance.state.apply(instance.state.tr.setSelection(choice.bookmark.resolve(instance.state.doc)));
            const planned = pasteBlocks(state, choice.clipboard, current ?? undefined);
            pendingPaste = null;
            let saved = false;
            await session.action(async (token, writeId) => {
                const result = await window.api.pages.commitEdit({ ...planned.edit, pageId: session.state.page!.id, batch: 0, ...(synced ? { sync: choice.clipboard.ids } : {}) }, session.source, token, writeId);
                saved = result.status === "saved";
                return result;
            });
            if (saved && !instance.isDestroyed) instance.view.dispatch(selectionIn(instance.state.tr, Math.min(planned.selection, instance.state.doc.content.size)));
        }
        finally {
            pasting = false;
            pendingPaste = null;
            if (!instance.isDestroyed) instance.view.focus();
        }
    }
    function clearPreview(): void {
        clearTimeout(previewTimer);
        hoveredReference = null;
        preview = null;
    }
    function hoverReference(event: PointerEvent): void {
        const candidate = event.target instanceof Element ? event.target.closest<HTMLElement>(".inline-reference") : null;
        const link = candidate?.closest(".reference-body") ? null : candidate;
        if (link === hoveredReference) return;
        clearPreview();
        if (!link || !editor) return;
        hoveredReference = link;
        previewTimer = setTimeout(() => {
            if (!editor || !link.isConnected) return;
            preview = { target: { kind: link.dataset.targetKind as Target["kind"], id: link.dataset.inlineTarget! }, pos: editor.view.posAtDOM(link, 0), anchor: link };
        }, 300);
    }
    let bands = $state.raw<DOMRect[]>([]);
    function paintBands(view: EditorView): void {
        const selected = view.state.selection;
        const ranges = selected instanceof BlockSelection ? selected.ranges.filter(r => r.$to.index() - r.$from.index() > bandThreshold) : [];
        if (!ranges.length) {
            if (bands.length) bands = [];
            return;
        }
        const bounds = root.getBoundingClientRect();
        bands = ranges.flatMap(({ $from, $to }) => {
            const first = view.nodeDOM($from.pos), last = view.nodeDOM($to.pos - $to.nodeBefore!.nodeSize);
            if (!(first instanceof HTMLElement) || !(last instanceof HTMLElement)) return [];
            const a = first.getBoundingClientRect(), b = last.getBoundingClientRect();
            const horizontal = $from.depth === 0 ? view.dom.getBoundingClientRect() : a;
            return [new DOMRect(horizontal.left - bounds.left, a.top - bounds.top, horizontal.width, b.bottom - a.top)];
        });
    }
    let marquee = $state.raw<DOMRect | null>(null);
    function marginDown(event: PointerEvent): void {
        const instance = editor;
        if (!instance || event.button !== 0 || gesture || instance.view.composing || (event.target as Element).closest(".view-block")) return;
        const selected = wholeSelection(instance.state.selection);
        const block = event.target instanceof Element && containingBlock(instance.view, event.target);
        if (event.shiftKey && selected && block && block.dataset.kind !== "title") {
            event.preventDefault();
            instance.view.dispatch(instance.state.tr.setSelection(new BlockSelection(instance.state.doc, selected.first, blockPosition(instance.view, block))));
            instance.view.focus();
            return;
        }
        if (!inMargin(instance.view, root, event)) return;
        const origin = root.getBoundingClientRect();
        const x = event.clientX - origin.left, y = event.clientY - origin.top;
        const initial = instance.state.selection;
        gesture = trackPointer(root, event, "marquee", {
            move(point) {
                const bounds = root.getBoundingClientRect(), start = { x: x + bounds.left, y: y + bounds.top };
                const left = Math.min(start.x, point.x), right = Math.max(start.x, point.x), top = Math.min(start.y, point.y), bottom = Math.max(start.y, point.y);
                marquee = new DOMRect(left - bounds.left, top - bounds.top, right - left, bottom - top);
                const hits = intersectingBlocks(instance.view, new DOMRect(left, top, right - left, bottom - top));
                if (!hits) {
                    if (wholeSelection(instance.state.selection)) instance.view.dispatch(selectionIn(instance.state.tr, instance.state.selection.from + 1));
                    return;
                }
                const [a, b] = start.y <= point.y ? hits : [hits[1], hits[0]];
                const current = instance.state.selection;
                if (!(current instanceof BlockSelection && current.first === a && current.last === b))
                    instance.view.dispatch(instance.state.tr.setSelection(new BlockSelection(instance.state.doc, a, b)));
            },
            end(dragged, cancelled, point) {
                gesture = null;
                marquee = null;
                if (cancelled) {
                    if (instance.state.doc === initial.$from.doc) instance.view.dispatch(instance.state.tr.setSelection(initial));
                }
                else if (!dragged) clickPage(instance.view, point.x, point.y, !locked);
                else instance.view.focus();
            }
        });
    }
    function selectedBlocks(loc: Location): Location[] {
        const selection = editor && wholeSelection(editor.state.selection);
        if (selection && selection.ranges.some(r => loc.pos >= r.$from.pos && loc.pos < r.$to.pos)) return selection.places();
        return [loc];
    }
    function relocate(places: Location[], position: number | null, select: boolean): boolean {
        const instance = editor;
        if (!instance || position === null || locked) return false;
        const moved = moveBlocks(instance.state, places, position);
        if (!moved) return false;
        if (select) moved.tr.setSelection(new BlockSelection(moved.tr.doc, moved.start, moved.start + places.slice(0, -1).reduce((n, p) => n + p.node.nodeSize, 0)));
        else {
            const offset = instance.state.selection.head - places[0].pos;
            if (offset > 0 && offset < places[0].node.nodeSize) selectionIn(moved.tr, moved.start + offset);
        }
        session.checkpoint();
        instance.view.dispatch(moved.tr.scrollIntoView());
        session.checkpoint();
        instance.view.focus();
        return true;
    }
    function move(direction: -1 | 1): void {
        const instance = editor, loc = target() ?? (instance ? located(instance.state) : null);
        const places = loc ? selectedBlocks(loc) : [];
        close();
        if (instance && places.length && places[0].node.type.name !== "pageTitle")
            relocate(places, relativeDrop(instance.state.doc, places, direction < 0 ? "up" : "down"), !!wholeSelection(instance.state.selection));
    }
    function close(): void {
        pickerVersion++;
        menu = false;
        groupFold = null;
        menuOrigin = null;
        picker = null;
        pickerDoc = null;
        handle = null;
        caret = null;
        brackets = null;
    }
    let gesture: (() => void) | null = null;
    let indicator = $state.raw<Drop | null>(null);
    const editorDragType = "application/x-labloom-editor-drag";
    function importFiles(instance: Editor, anchor: MediaAnchor, select: () => ReturnType<typeof localFiles> | Promise<ReturnType<typeof localFiles>>, kind?: MediaKind): void {
        void mediaInsertions.run(instance, anchor, async job => {
            const inputs = await select();
            const nodes = (await mediaInsertions.collect(job, inputs, input => input.name, async (input, id, signal) => {
                const file = await copyLocal(input, id, job, mediaInsertions, signal);
                if (!kind && file.mediaType === "application/pdf") {
                    const page = { id: crypto.randomUUID(), fileId: file.id };
                    (job.linkedPapers ??= []).push(page);
                    return instance.schema.nodes.blocked_reference.create({ blockId: crypto.randomUUID(), target: { kind: "page", id: page.id } });
                }
                const media = kind === "file" ? { kind, data: { fileId: file.id } } : await probeMedia(file, signal);
                return mediaNode(instance.schema, media.kind, media.data);
            })).filter(node => node !== undefined);
            return nodes.length ? (state, at) => insertMedia(state, at, nodes) : undefined;
        });
    }
    function importImages(instance: Editor, anchor: MediaAnchor, parts: WebPart[]): void {
        void mediaInsertions.run(instance, anchor, async job => {
            const nodes = await onlineNodes(instance.schema, parts, job, mediaInsertions);
            return (state, at) => insertMedia(state, at, nodes);
        });
    }
    function resolveWebPaste(embed: boolean): void {
        const choice = webChoice, instance = editor;
        if (!choice || !instance) return;
        webChoice = null;
        if (readOnly || instance.isDestroyed || session.state.page?.attributes.deleted) return;
        if (embed) importImages(instance, { bookmark: choice.bookmark }, [{ url: choice.url }]);
        else {
            const tr = instance.state.tr, selection = choice.bookmark.resolve(tr.doc);
            session.checkpoint();
            instance.view.dispatch(tr.setSelection(selection).replaceSelectionWith(urlText(instance.schema, choice.url), false).scrollIntoView());
            session.checkpoint();
            void session.flush();
        }
        void tick().then(restoreEditor);
    }
    function followWebLink(event: MouseEvent): void {
        const link = event.target instanceof Element && event.target.closest("a.web-link");
        if (!link) return;
        event.preventDefault();
        if (event.button !== 0 || editor?.view.composing) return;
        if (!primaryModifier(event) && !readOnly && !session.state.page?.attributes.deleted) return;
        const url = link.getAttribute("href");
        if (url && /^https?:\/\//iu.test(url)) window.open(url, "_blank", "noopener,noreferrer");
    }
    function pasteMedia(instance: Editor, event: ClipboardEvent): boolean {
        const data = event.clipboardData;
        if (!data || locked || instance.view.composing || data.types.includes("application/x-labloom-blocks")) return false;
        if (readClipboardWebLinks(event)) return false;
        const bookmark = instance.state.selection.getBookmark(), html = data.getData("text/html");
        const plain = data.getData("text/plain").trim(), web = html ? readWebContent(html, uri(data)) : undefined;
        const pictures = Array.from(data.files).filter(file => file.type.startsWith("image/"));
        const bitmap = pictures.length && (web ? !web.hasContent && web.imageCount === 1 : !plain);
        const parts = !bitmap && web ? webParts(instance.schema, web) : undefined;
        const url = web?.imageCount && web.hasContent ? undefined : pastedURL(plain);
        if (bitmap) {
            const inputs = localFiles(pictures);
            importFiles(instance, { bookmark }, () => inputs, "image");
        }
        else if (parts) importImages(instance, { bookmark }, parts);
        else if (url) {
            const code = kindOf(located(instance.state)?.node ?? instance.state.doc) === "code";
            if (isImageURL(url) && (!code || web?.imageCount)) importImages(instance, { bookmark }, [{ url }]);
            else if (code) return false;
            else {
                const at = instance.view.coordsAtPos(instance.state.selection.from);
                webChoice = { url, bookmark, x: at.left, y: at.bottom };
            }
        }
        else return false;
        event.preventDefault();
        return true;
    }
    function dropPosition(instance: Editor, event: DragEvent): Drop | null {
        const indent = parseFloat(getComputedStyle(root).getPropertyValue("--ui-editor-indent"));
        const row = rowAtHeight(instance.view, event.clientY);
        return dropAt(instance.view, Math.min(event.clientX, row.getBoundingClientRect().left), event.clientY, indent);
    }
    function showDropLine(next: Drop | null): void {
        const bounds = root.getBoundingClientRect();
        indicator = next && { ...next, left: next.left - bounds.left, right: next.right - bounds.left, top: next.top - bounds.top };
    }
    function trackEditorDrag(event: DragEvent): void {
        if (editor?.view.dragging) event.dataTransfer?.setData(editorDragType, "1");
    }
    function mediaDragOver(event: DragEvent): void {
        const data = event.dataTransfer, instance = editor;
        if (gesture || !data || !instance) return;
        if (instance.view.dragging || data.types.includes(editorDragType)) {
            indicator = null;
            return;
        }
        if (data.types.includes("text/html") || !data.types.includes("Files")) {
            // Drag data is protected until drop, so HTML alone cannot identify a media insertion.
            indicator = null;
            if (!locked && !instance.view.composing && (data.types.includes("text/html") || data.types.includes("text/uri-list"))) event.preventDefault();
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const next = !locked && !instance.view.composing ? dropPosition(instance, event) : null;
        data.dropEffect = next ? "copy" : "none";
        showDropLine(next);
    }
    function mediaDragLeave(event: DragEvent): void {
        if (!gesture && (!(event.relatedTarget instanceof globalThis.Node) || !root.contains(event.relatedTarget))) indicator = null;
    }
    function mediaDrop(event: DragEvent): void {
        if (gesture) return;
        const instance = editor, data = event.dataTransfer;
        indicator = null;
        if (!instance || !data || instance.view.dragging || data.types.includes(editorDragType)) return;
        const html = data.getData("text/html"), base = uri(data), web = html ? readWebContent(html, base) : undefined;
        const parts = (web && webParts(instance.schema, web)) ?? (!web?.hasContent && base && isImageURL(base) ? [{ url: base }] : undefined);
        const files = !parts && !web?.hasContent ? [...data.files] : [];
        if (!parts && !files.length) return;
        event.preventDefault();
        event.stopPropagation();
        if (locked || instance.view.composing) return;
        const target = dropPosition(instance, event);
        if (!target) return;
        const anchor = { position: target.pos };
        if (parts) {
            showDropLine(target);
            const line = indicator;
            requestAnimationFrame(() => requestAnimationFrame(() => {
                if (!gesture && indicator === line) indicator = null;
            }));
            importImages(instance, anchor, parts);
        }
        else {
            const inputs = localFiles(files);
            importFiles(instance, anchor, () => inputs);
        }
    }
    const handleAnchor = { getBoundingClientRect: (): DOMRect => root.querySelector(".handle button")?.getBoundingClientRect() ?? new DOMRect() };
    function handleDown(event: PointerEvent): void {
        const instance = editor, loc = target();
        if (event.button !== 0 || !instance || !loc || locked || instance.view.composing) return;
        const places = selectedBlocks(loc), doc = instance.state.doc;
        const elements = places.map(p => instance.view.nodeDOM(p.pos) as HTMLElement);
        const grabbed = instance.view.nodeDOM(loc.pos) as HTMLElement, origin = grabbed.getBoundingClientRect();
        const grip = { x: event.clientX - origin.left, y: event.clientY - origin.top };
        const indent = parseFloat(getComputedStyle(root).getPropertyValue("--ui-editor-indent"));
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- Immutable ancestry lookup for this pointer gesture.
        const ids = new Set<string>();
        for (const { node } of places) {
            ids.add(node.attrs.blockId);
            node.descendants(child => {
                if (child.attrs.blockId) ids.add(child.attrs.blockId);
                return child.type.name === "pageBlock";
            });
        }
        let ghost: ReturnType<typeof dragPreview> | undefined;
        gesture = trackPointer(root, event, "drag", {
            move(point) {
                if (!ghost) {
                    ghost = dragPreview(elements, grabbed, grip);
                    instance.view.dispatch(instance.state.tr.setMeta(movingBlocks, places));
                }
                ghost.move(point);
                const next = dropAt(instance.view, point.x - grip.x, point.y, indent);
                if (next) {
                    const at = doc.resolve(next.pos);
                    for (let d = at.depth; d > 0; d--) if (ids.has(at.node(d).attrs.blockId)) {
                        indicator = null;
                        return;
                    }
                }
                const bounds = root.getBoundingClientRect();
                indicator = next && !places.some(p => next.pos >= p.pos && next.pos <= p.pos + p.node.nodeSize)
                    ? { ...next, left: next.left - bounds.left, right: next.right - bounds.left, top: next.top - bounds.top } : null;
            },
            end(dragged, cancelled) {
                gesture = null;
                ghost?.close();
                if (ghost && !instance.isDestroyed && doc === instance.state.doc)
                    instance.view.dispatch(instance.state.tr.setMeta(movingBlocks, []));
                const next = indicator;
                indicator = null;
                if (cancelled || locked || doc !== instance.state.doc) return;
                if (!dragged) {
                    setBlockMenu(!menu);
                    return;
                }
                if (next) relocate(places, next.pos, !!wholeSelection(instance.state.selection));
                handle = null;
            }
        });
    }
    function hover(event: PointerEvent): void {
        if (gesture) return;
        if (editor?.view.composing) return;
        hoverReference(event);
        if (!editor || locked || menu || picker || !(event.target instanceof Element) || event.target.closest(".handle")) return;
        const el = handleRowAtHeight(editor.view, event.clientY);
        if (!el) {
            handle = null;
            return;
        }
        const pos = blockPosition(editor.view, el), node = editor.state.doc.nodeAt(pos);
        if (node && node.attrs.blockId === el.dataset.blockId) placeHandle(el, { pos, node });
    }
    function placeHandle(el: HTMLElement, loc: { node: DocNode; pos: number }): void {
        const kind = kindOf(loc.node), media = isMediaKind(kind);
        const line = (media ? el.querySelector<HTMLElement>(".media-resource") : el.querySelector<HTMLElement>("[data-body],[data-cell-line],.reference-title")) ?? el;
        const rect = el.getBoundingClientRect(), first = line.getBoundingClientRect(), container = root.getBoundingClientRect();
        const height = parseFloat(getComputedStyle(line).lineHeight) || first.height;
        const left = rect.left - container.left;
        handle = {
            id: loc.node.attrs.blockId, pos: loc.pos, top: first.top - container.top + Math.min(first.height, height) / 2, left,
            kind, shared: el.classList.contains("sync-block"), folded: !!loc.node.attrs.collapsed,
            children: loc.node.type.name === "pageBlock" && loc.node.childCount > 1, caption: media && !loc.node.firstChild!.content.size,
            ...(kind === "blocked_reference" ? { reference: { target: loc.node.attrs.target, display: loc.node.attrs.display ?? {} } } : {})
        };
    }
    function target(): { node: DocNode; pos: number } | null {
        const node = handle && editor?.state.doc.nodeAt(handle.pos);
        return node && node.attrs.blockId === handle?.id ? { pos: handle!.pos, node } : null;
    }
    function pick(mode: typeof picker): void {
        if (!editor || locked || editor.view.composing) return;
        if (mode === "inline" && editor.state.selection.$head.parent.type.name === "formulaLine") return;
        const selected = located(editor.state);
        const loc = mode === "inline" ? selected : target();
        if (!loc) return close();
        if (mode === "inline") {
            const rect = editor.view.coordsAtPos(editor.state.selection.head), bounds = root.closest(".group-content")?.getBoundingClientRect() ?? root.getBoundingClientRect();
            pickerPosition = { x: rect.left, y: rect.bottom, left: bounds.left, right: bounds.right, bottom: bounds.bottom };
            handle = { id: loc.node.attrs.blockId, pos: loc.pos, top: 0, left: 0, kind: kindOf(loc.node), shared: false, folded: false, children: false };
        }
        pickerVersion++;
        pickerDoc = editor.state.doc;
        caret = menuOrigin ?? editor.state.selection.getBookmark();
        menuOrigin = null;
        menu = false;
        picker = mode;
    }
    type ReferencePlace = { mode: typeof picker; loc: Location; saved: SelectionBookmark | null };
    function referenceEdit(state: EditorState, { mode, loc, saved }: ReferencePlace, destination: Target, label: string): Transaction | null {
        const tr = state.tr, { nodes } = state.schema;
        if (mode === "inline") {
            if (!saved) return null;
            const selection = saved.resolve(tr.doc);
            if (!(selection instanceof TextSelection) || !selection.$anchor.sameParent(selection.$head) ||
                isSourceLine(selection.$head.parent) || selection.from <= loc.pos || selection.to >= loc.pos + loc.node.nodeSize) return null;
            return tr.setSelection(selection).replaceSelectionWith(nodes.inlineReference.create({ target: destination, label }));
        }
        if (mode === "retarget") return loc.node.type === nodes.blocked_reference
            ? tr.setNodeMarkup(loc.pos, undefined, { ...loc.node.attrs, target: destination, referenceLabel: null }) : null;
        if (mode !== "reference") return null;
        return tr.insert(loc.pos + loc.node.nodeSize, nodes.blocked_reference.create({ target: destination }));
    }
    // The page and its first reference share one commit, so a failure leaves neither of them.
    async function createTarget(title: string, independent: boolean): Promise<boolean> {
        const instance = editor, mode = picker, request = pickerVersion, loc = target(), pageId = session.state.page?.id;
        if (!instance || !loc || !pageId || locked) return false;
        const state = instance.state, page = { id: crypto.randomUUID(), title, independent };
        if (state.doc !== pickerDoc) throw new LabloomError({ kind: "block-position-changed" });
        const tr = referenceEdit(state, { mode, loc, saved: brackets ?? caret }, { kind: "page", id: page.id }, title || t("shell.untitled"));
        if (!tr) throw new LabloomError({ kind: "block-position-changed" });
        const edit = documentEdit(state.doc, state.applyTransaction(tr).state.doc);
        let saved = false;
        await session.action(async (token, writeId) => {
            if (request !== pickerVersion || instance.isDestroyed || editor !== instance || locked ||
                session.state.page?.id !== pageId || session.state.page.attributes.deleted || instance.state.doc !== state.doc)
                throw new LabloomError({ kind: "block-position-changed" });
            const result = await window.api.pages.commitEdit({ ...edit, pageId, batch: 0, linkedPages: [page] }, session.source, token, writeId);
            saved = result.status === "saved";
            return result;
        });
        if (!saved) return false;
        if (request === pickerVersion) {
            close();
            await tick();
            if (!instance.isDestroyed) instance.view.focus();
        }
        return true;
    }
    function choose(destination: Target, label: string): void {
        const instance = editor, mode = picker, request = ++pickerVersion;
        if (!instance || !target() || locked) return close();
        void perform(async () => {
            const doc = pickerDoc;
            if (instance.state.doc !== doc) {
                close();
                throw new LabloomError({ kind: "block-position-changed" });
            }
            const existing = mode === "sync" ? indexDoc(doc).get(destination.id)?.[0].node : null;
            if (mode === "sync" && !existing) await session.objects([destination.id]);
            if (request !== pickerVersion || instance.isDestroyed || editor !== instance || locked) return;
            if (instance.state.doc !== doc) {
                close();
                throw new LabloomError({ kind: "block-position-changed" });
            }
            const loc = target(), saved = brackets ?? caret;
            close();
            if (!loc || instance.isDestroyed) return;
            let tr = instance.state.tr;
            if (mode === "sync") {
                const node = existing ?? instance.schema.nodeFromJSON(subtree(destination.id, session.state.page!.blocks)), parent = tr.doc.resolve(loc.pos);
                for (let d = parent.depth; d > 0; d--) if (indexDoc(node).has(parent.node(d).attrs.blockId) || destination.id === parent.node(d).attrs.blockId) throw new LabloomError({ kind: "block-cycle" });
                tr.insert(loc.pos + loc.node.nodeSize, node).setMeta(syncInsert, true);
            }
            else {
                const edit = referenceEdit(instance.state, { mode, loc, saved }, destination, label);
                if (!edit) return;
                tr = edit;
            }
            instance.view.dispatch(tr);
            await tick();
            if (!instance.isDestroyed) instance.view.focus();
        });
    }
    function convert(kind: ContentBlockKind, loc = target()): void {
        const instance = editor;
        const places = loc ? selectedBlocks(loc) : [];
        close();
        if (!instance || !places.length || places.some(place => isMediaKind(kindOf(place.node)) || kindOf(place.node) === "view")) return;
        void perform(async () => {
            const tr = instance.state.tr;
            for (const { pos, node } of places.slice().reverse()) {
                if (kind === kindOf(node)) continue;
                const data = blockData(node);
                if (data.children.length && !canNest(kind)) throw new LabloomError({ kind: "block-move-children" });
                const hasText = node.textContent.trim() || hasBodyPreview(data) && blockText(data).trim();
                if (data.type === "table" && hasText) throw new LabloomError({ kind: "block-move-table" });
                if (["hr", "table"].includes(kind) && hasText) throw new LabloomError({ kind: "block-move-text" });
                const body = { ...payload(kind), inline: convertInline(data, kind), collapsed: data.payload.collapsed };
                const json = blockJSON({ ...data, type: kind, payload: body }, data.children.map(id => subtree(id, session.state.page!.blocks)));
                tr.replaceWith(pos, pos + node.nodeSize, instance.schema.nodeFromJSON(json));
            }
            if (tr.docChanged) {
                const selected = wholeSelection(instance.state.selection);
                if (selected && places.length > 1) tr.setSelection(new BlockSelection(tr.doc, tr.mapping.map(selected.first, -1), tr.mapping.map(selected.last, -1)));
                instance.view.dispatch(tr);
            }
            instance.view.focus();
        });
    }
    function toggleFold(collapse?: boolean): void {
        const instance = editor, loc = target();
        if (!instance || !loc || locked || instance.view.composing) return;
        const tr = instance.state.tr;
        const folded = collapse ?? !loc.node.attrs.collapsed;
        for (const place of selectedBlocks(loc)) fold(tr, place, folded);
        if (tr.docChanged) instance.view.dispatch(tr);
        instance.view.focus();
    }
    async function removeHere(instance: Editor, places: Location[]): Promise<void> {
        const doc = instance.state.doc, pageId = session.state.page?.id;
        if (!pageId || locked) return;
        const placements: Record<string, { containerId: string; children: string[]; indices: number[] }> = {};
        for (const { pos } of places) {
            const at = doc.resolve(pos), parent = at.parent, containerId = at.depth ? parent.attrs.blockId as string : pageId;
            const placement = placements[containerId] ??= { containerId, children: childIds(parent), indices: [] };
            const index = at.index() - 1;
            if (placement.children[index] !== doc.nodeAt(pos)?.attrs.blockId) throw new LabloomError({ kind: "block-position-changed" });
            placement.indices.push(index);
        }
        const input = { pageId, placements: Object.values(placements) };
        await session.action((token, writeId) => {
            if (instance.isDestroyed || editor !== instance || locked || instance.state.doc !== doc ||
                session.state.page?.id !== pageId || session.state.page.attributes.deleted)
                throw new LabloomError({ kind: "block-position-changed" });
            return window.api.pages.deleteBlock(input, session.source, token, writeId);
        });
        if (!instance.isDestroyed) instance.view.focus();
    }
    function showReference(display: ReferenceDisplay): void {
        const loc = target(), instance = editor;
        close();
        if (!loc || !instance || locked) return;
        instance.view.dispatch(instance.state.tr.setNodeMarkup(loc.pos, undefined, { ...loc.node.attrs, display: Object.keys(display).length ? display : null }));
        instance.view.focus();
    }
    function act(action: BlockAction): void {
        if (action === "fold") {
            toggleFold(groupFold ? !groupFold.folded : undefined);
            close();
            return;
        }
        const loc = target(), instance = editor;
        const places = loc ? selectedBlocks(loc) : [];
        close();
        if (!loc || !instance) return;
        const { node, pos } = loc;
        if (action === "delete") {
            const deletion = { pageId: session.state.page!.id, blockIds: places.map(place => place.node.attrs.blockId as string) };
            void perform(() => session.action((token, writeId) => window.api.pages.deleteBlock(deletion, session.source, token, writeId)));
            return;
        }
        if (action === "removeHere") {
            void perform(() => removeHere(instance, places));
            return;
        }
        if (action === "addBelow") {
            if (locked) return;
            const last = places[places.length - 1];
            const start = last.pos + last.node.nodeSize;
            const tr = instance.state.tr.insert(start, blankBlock(instance.schema));
            session.checkpoint();
            instance.view.dispatch(selectionIn(tr, start + 2).scrollIntoView());
            session.checkpoint();
            instance.view.focus();
            return;
        }
        if (places.length > 1) {
            instance.view.focus();
            return;
        }
        if (action === "caption") instance.view.dispatch(selectionIn(instance.state.tr, pos + 2).scrollIntoView());
        else if (action === "row" || action === "column") {
            if (located(instance.state)?.pos !== pos) instance.commands.setTextSelection(pos + 4);
            if (action === "row") instance.commands.addRowAfter();
            else instance.commands.addColumnAfter();
        }
        else instance.view.dispatch(instance.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, blockId: null }));
        instance.view.focus();
    }
    onMount(() => {
        const page = session.state.page!, inputHost = host;
        void perform(async () => {
            const state = await window.api.startup.getState();
            if (state.status === "ready") workspaceId = state.workspace.id;
        });
        const views = documentViews(linkGlyph.firstElementChild!, (element, target, display, fallbackLabel) => {
            const component = mount(ReferenceView, { target: element, props: { target, display, fallbackLabel, session, path: [page.id] } });
            return () => {
                void unmount(component);
            };
        }, mediaViews({
            file: id => session.state.page?.mediaFiles?.[id],
            writable: () => !locked,
            checkpoint: () => session.checkpoint(),
            open: openImage
        }), viewNodes({
            session, pageId: page.id, readonly: () => readOnly || !!session.state.page?.attributes.deleted,
            inserted: id => id === insertedView,
            scroller: root.closest(".annotation-content,[data-tabs-content]"),
            expand: id => void perform(async () => {
                if (await session.flush()) openViewBlock(page.id, id);
            })
        }), () => session.checkpoint(), session.composition);
        const links = backlinkElement = document.createElement("div");
        const backlinks = pageAnchor ? mount(Backlinks, { target: links, props: {
            getLinks: () => session.state.backlinks,
            onopen: (id, otherGroup, anchorId) => openPage(id, { currentGroup: true, otherGroup, anchorId })
        } }) : null;
        const history = History.extend({
            addKeyboardShortcuts: () => ({}), addProseMirrorPlugins: () => [], addCommands: () => ({
                undo: () => ({ dispatch }) => {
                    const available = session.state.dirty || session.state.history.canUndo;
                    if (dispatch && available) void session.undo("undo");
                    return available;
                },
                redo: () => ({ dispatch }) => {
                    const available = session.state.history.canRedo && !session.state.dirty;
                    if (dispatch && available) void session.undo("redo");
                    return available;
                }
            })
        });
        let held: { maps: Mapping } | null = null;
        let compositionDoc: DocNode | null = null;
        const instance = new Editor({
            element: inputHost, content: pageDocument(page), editable: !locked,
            extensions: [...views, history, editing, Extension.create({ name: "syncBorders", addProseMirrorPlugins: () => [visibleCaret(), selectionDecorations(), borderPlugin(() => session.state.page?.sharedUses ?? {}), ...pageAnchor ? [backlinkRow(links, () => !!session.state.backlinks.length)] : []] })],
            editorProps: {
                attributes: { tabindex: "0", class: "editor-document", ...(pageAnchor && { "data-page-editor": "" }) },
                handleKeyDown(_view, event) {
                    if (isComposingKey(event) || instance.view.composing) return false;
                    if (event.key === "Escape" && hasOpenLayer()) return false;
                    if (literal && event.key === "Backspace" && !locked && literal.after.doc === instance.state.doc && literal.after.selection.eq(instance.state.selection)) {
                        const previous = literal.before;
                        literal = null;
                        instance.view.dispatch(restoreLiteral(instance.state, previous));
                        session.checkpoint();
                        return true;
                    }
                    if (codeKeys(_view, event, values.editor.codeIndent) || suggestionKey(event)) return true;
                    if (localShortcut(event, blockShortcuts.context) || localShortcut(event, blockShortcuts.menu)) {
                        event.preventDefault();
                        event.stopPropagation();
                        if (wholeSelection(instance.state.selection) && keyboardBlock()) return true;
                        const rect = instance.view.coordsAtPos(instance.state.selection.head);
                        host.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: rect.left, clientY: rect.bottom }));
                        return true;
                    }
                    if (!locked && localShortcut(event, blockShortcuts.fold)) {
                        const loc = located(instance.state);
                        if (loc) {
                            const tr = fold(instance.state.tr, loc);
                            if (tr.docChanged) _view.dispatch(tr);
                        }
                        return true;
                    }
                    if (event.key.startsWith("Arrow") && skipFold(_view, event)) return true;
                    const selected = wholeSelection(instance.state.selection);
                    if (selected?.first === selected?.last && selected && instance.state.doc.nodeAt(selected.first)?.type.name === "view" &&
                        !event.shiftKey && !primaryModifier(event) && !event.altKey && !otherModifier(event)) {
                        if (event.key === "Enter") {
                            _view.nodeDOM(selected.first)?.dispatchEvent(new Event("labloom-focus-view"));
                            return true;
                        }
                        if (event.key.startsWith("Arrow")) {
                            const forward = event.key === "ArrowDown" || event.key === "ArrowRight";
                            const near = adjacent(instance.state.doc, selected.first, forward ? 1 : -1);
                            if (near !== null && instance.state.doc.nodeAt(near)?.type.name === "view")
                                _view.dispatch(instance.state.tr.setSelection(new BlockSelection(instance.state.doc, near, near)).scrollIntoView());
                            else _view.dispatch(selectionIn(instance.state.tr, near === null ? forward ? instance.state.doc.content.size : 1 : near + 1).scrollIntoView());
                            return true;
                        }
                        if (event.key.length === 1) return true;
                    }
                    if (!selected && !event.shiftKey && !primaryModifier(event) && !event.altKey && !otherModifier(event) && event.key.startsWith("Arrow")) {
                        const loc = located(instance.state), forward = event.key === "ArrowDown" || event.key === "ArrowRight";
                        const direction = event.key.slice(5).toLowerCase() as "up" | "down" | "left" | "right";
                        if (loc && _view.endOfTextblock(direction)) {
                            const near = loc.node.type.name === "pageTitle" && forward ? loc.node.nodeSize : adjacent(instance.state.doc, loc.pos, forward ? 1 : -1);
                            if (near !== null && instance.state.doc.nodeAt(near)?.type.name === "view") {
                                _view.dispatch(instance.state.tr.setSelection(new BlockSelection(instance.state.doc, near, near)).scrollIntoView());
                                return true;
                            }
                            const next = near === null ? null : instance.state.doc.nodeAt(near);
                            if (!locked && near !== null && next && (next.type.name === "formulaBlock" || next.attrs.language === "mermaid")) {
                                _view.dispatch(selectionIn(instance.state.tr, forward ? near + 2 : near + next.nodeSize - 2).scrollIntoView());
                                return true;
                            }
                        }
                    }
                    if (selected) {
                        if (localShortcut(event, tableShortcuts.selectAll) && instance.state.doc.childCount > 1) {
                            const doc = instance.state.doc;
                            _view.dispatch(instance.state.tr.setSelection(new BlockSelection(doc, doc.firstChild!.nodeSize, doc.content.size - doc.lastChild!.nodeSize)));
                            return true;
                        }
                        const step = pressedStep(event);
                        if (step === blockShortcuts.select) {
                            _view.dispatch(selectionIn(instance.state.tr, selected.first + 1));
                            return true;
                        }
                        if (step === blockShortcuts.extendUp || step === blockShortcuts.extendDown) {
                            const dir = event.key === "ArrowUp" ? -1 : 1;
                            const next = adjacent(instance.state.doc, selected.last, dir, dir < 0);
                            if (next !== null) _view.dispatch(instance.state.tr.setSelection(new BlockSelection(instance.state.doc, selected.first, next)).scrollIntoView());
                            return true;
                        }
                        const movement = step && blockMovement[step];
                        if (!locked && movement) {
                            const places = selected.places();
                            relocate(places, relativeDrop(instance.state.doc, places, movement), true);
                            return true;
                        }
                        if (!locked && (step === blockShortcuts.remove || step === blockShortcuts.backspace)) {
                            _view.dispatch(instance.state.tr.setSelection(selected).deleteSelection().scrollIntoView());
                            return true;
                        }
                        if (!primaryModifier(event) && !otherModifier(event) && !event.altKey && (event.key.length === 1 || event.key === "Enter")) {
                            _view.dispatch(selectionIn(instance.state.tr, selected.first + 2));
                            if (event.key === "Enter") return true;
                        }
                    }
                    if (locked) return false;
                    if (localShortcut(event, blockShortcuts.up) || localShortcut(event, blockShortcuts.down)) {
                        handle = null;
                        move(event.key === "ArrowUp" ? -1 : 1);
                        return true;
                    }
                    return false;
                },
                handleTextInput(view, from, to, text) {
                    if (locked || view.composing) return false;
                    const action = inputAction(view.state, from, to, text);
                    if (!action) return false;
                    view.dispatch(view.state.tr.insertText(text, from, to));
                    applyInput(instance, action);
                    return true;
                },
                handlePaste(view, event, slice) {
                    const data = event.clipboardData;
                    if (!data) return false;
                    const linkedText = finishClipboardWebLinks(event);
                    const loc = located(view.state);
                    if (loc && isSourceLine(view.state.selection.$head.parent)) {
                        const text = data.getData("text/plain").replace(/\r\n?/gu, "\n");
                        if (text) pasteCode(view, text);
                        return true;
                    }
                    const internal = data.getData("application/x-labloom-blocks");
                    if (internal) {
                        const clipboard = readClipboard(view.state.schema, internal);
                        if (clipboard) {
                            void perform(() => offerPaste(clipboard));
                            return true;
                        }
                    }
                    if (linkedText) return false;
                    const html = data.getData("text/html"), plain = data.getData("text/plain");
                    const transaction = pasteHTML(view.state, html, plain);
                    if (transaction) {
                        view.dispatch(transaction.setMeta("paste", true));
                        return true;
                    }
                    return !slice.content.size;
                },
                handleDOMEvents: {
                    copy: (view, e) => copy(view, e, false), cut: (view, e) => copy(view, e, true),
                    paste: (_view, event) => pasteMedia(instance, event),
                    compositionstart: () => {
                        clearPreview();
                        const selected = wholeSelection(instance.state.selection);
                        if (selected) instance.view.dispatch(selectionIn(instance.state.tr, selected.first + 2));
                        compositionDoc = instance.state.doc;
                        session.composition(true);
                        return false;
                    },
                    compositionend: (_view, event) => {
                        setTimeout(() => {
                            session.composition(false);
                            if (instance.isDestroyed || locked || instance.view.composing || !event.data && compositionDoc === instance.state.doc) return;
                            const { from, to } = instance.state.selection;
                            const action = inputAction(instance.state, from, to, "");
                            if (action) applyInput(instance, action);
                        }, 0);
                        return false;
                    }
                },
                handleClickOn(view, _pos, node, nodePos, event, direct) {
                    if (!direct) return false;
                    if (node.type.name === "inlineReference") {
                        clearPreview();
                        void perform(() => openTarget(node.attrs.target, primaryModifier(event)));
                        return true;
                    }
                    if (!primaryModifier(event) || !node.isAtom || !NodeSelection.isSelectable(node)) return false;
                    view.focus();
                    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)).setMeta("pointer", true));
                    return true;
                },
                handleClick(view, pos, event) {
                    if (!primaryModifier(event)) return false;
                    // Handle the click before ProseMirror falls back to selecting an enclosing node.
                    view.focus();
                    view.dispatch(selectionIn(view.state.tr, pos).setMeta("pointer", true));
                    return true;
                }
            },
            onTransaction({ editor: ed, transaction, appendedTransactions }) {
                // Clipping a note can blur its editor synchronously during rendering.
                if (!transaction.docChanged && !transaction.selectionSet && (transaction.getMeta("blur") || transaction.getMeta("focus"))) return;
                if (gesture && transaction.docChanged) gesture();
                if (transaction.selectionSet || transaction.docChanged) paintBands(ed.view);
                if (literal && (transaction.docChanged || transaction.selectionSet)) literal = null;
                const trs = [transaction, ...appendedTransactions];
                if (!held && !transaction.getMeta(remoteEdit) && (!ed.view.composing || slash) && !locked) {
                    const next = slashTrigger(ed.state, transaction, slash);
                    if (next?.query !== slash?.query) suggestionIndex = 0;
                    slash = next;
                }
                else slash = null;
                for (const tr of trs) {
                    mediaInsertions.map(tr);
                    if (handle && tr.docChanged) {
                        const pos = tr.mapping.map(handle.pos, 1), node = tr.doc.nodeAt(pos);
                        if (!node || tr.mapping.mapResult(handle.pos, 1).deleted || node.attrs.blockId !== handle.id) close();
                        else handle = { ...handle, pos, folded: !!node.attrs.collapsed, children: node.type.name === "pageBlock" && node.childCount > 1,
                            caption: node.type.name === "mediaBlock" && !node.firstChild!.content.size };
                    }
                    if (caret) caret = caret.map(tr.mapping);
                    if (brackets) brackets = brackets.map(tr.mapping);
                    if (menuOrigin) menuOrigin = menuOrigin.map(tr.mapping);
                    if (linkEdit && tr.docChanged) linkEdit = { ...linkEdit, bookmark: linkEdit.bookmark.map(tr.mapping) };
                    if (pendingPaste) pendingPaste.bookmark = pendingPaste.bookmark.map(tr.mapping);
                    if (webChoice && tr.docChanged) webChoice.bookmark = webChoice.bookmark.map(tr.mapping);
                    if (preview) {
                        const pos = tr.mapping.map(preview.pos, 1);
                        preview = tr.doc.nodeAt(pos)?.type.name === "inlineReference" ? { ...preview, pos } : null;
                    }
                }
                if (!trs.some(tr => tr.docChanged)) return;
                if (held) {
                    for (const tr of trs) held.maps.appendMapping(tr.mapping);
                    return;
                }
                if (transaction.getMeta(remoteEdit)) return;
                const before = transaction.before, after = ed.state.doc, edit = documentEdit(before, after);
                if (transaction.getMeta(syncInsert)) {
                    edit.blocks = edit.blocks.filter(b => {
                        const cached = session.state.page!.blocks[b.id];
                        return !cached || JSON.stringify(cached) !== JSON.stringify(b);
                    });
                }
                if (!removesReference(edit, session.state.page!)) {
                    session.stage(edit);
                    return;
                }
                const ticket = held = { maps: new Mapping() };
                const undoSteps = inverse(trs);
                let reverted = false, accepted = false;
                let redoSteps: Step[] = [];
                session.review(edit, () => {
                    if (reverted || ed.isDestroyed) return;
                    const undo = replay(ed.state, undoSteps, ticket.maps);
                    redoSteps = inverse([undo]);
                    ed.view.dispatch(undo.setMeta(remoteEdit, true));
                    ticket.maps = new Mapping();
                    reverted = true;
                }, saved => {
                    accepted = true;
                    if (reverted && !ed.isDestroyed) ed.view.dispatch(replay(ed.state, redoSteps, ticket.maps).setMeta(remoteEdit, true));
                    if (!saved) {
                        session.stage(edit);
                        if (transaction.getMeta("workspace.move")) session.checkpoint();
                    }
                }, () => {
                    held = null;
                    const diff = documentEdit(accepted ? after : before, ed.state.doc);
                    if (diff.blocks.length || diff.pageChildren) session.stage(diff);
                });
            }
        });
        function copy(view: EditorView, event: ClipboardEvent, cut: boolean): boolean {
            if (view.state.selection.empty || !event.clipboardData) return false;
            const slice = view.state.selection.content(), data = view.serializeForClipboard(slice);
            const internal = writeClipboard(workspaceId, slice, session.state.page?.mediaFiles);
            event.clipboardData.clearData(webLinkClipboard);
            if (internal) event.clipboardData.setData("application/x-labloom-blocks", internal);
            else if (data.dom.querySelector("a.web-link[href]")) event.clipboardData.setData(webLinkClipboard, "1");
            event.clipboardData.setData("text/html", data.dom.innerHTML);
            const { from, to } = view.state.selection;
            const first = located(view.state, from), last = located(view.state, to);
            const formula = formulaClipboardText(slice);
            let plain = formula ?? data.text;
            if (formula === undefined && first && (first.node.type.name === "codeBlock" || first.node.type.name === "formulaBlock") && first.pos === last?.pos)
                plain = view.state.doc.textBetween(from, to, "\n", leaf => leaf.attrs.label ?? "");
            else if (slice.content.childCount === 1 && slice.content.firstChild!.type.name === "codeBlock")
                plain = blockText(blockData(slice.content.firstChild!));
            event.clipboardData.setData("text/plain", plain);
            if (cut && instance.isEditable) view.dispatch(view.state.tr.deleteSelection().scrollIntoView());
            event.preventDefault();
            return true;
        }
        editor = instance;
        const geometry = new ResizeObserver(() => {
            if (bands.length) paintBands(instance.view);
        });
        geometry.observe(host);
        const offEditing = registerEditing(instance.view.dom, editingCommand, {
            history: true,
            canEdit: direction => direction === "undo" ? session.state.dirty || session.state.history.canUndo : session.state.history.canRedo && !session.state.dirty,
            canFormat: formatAvailable,
            format: mark => instance.chain().focus().toggleMark(mark).run(),
            canConvert: () => !!conversionTarget(),
            convert: kind => convert(kind, conversionTarget()),
            find: pageAnchor ? findPage : undefined,
            link: openLink,
            canReapplyColor: mark => formatAvailable() && !!toolbar?.canReapply(mark),
            reapplyColor: mark => toolbar?.reapply(mark)
        });
        const offTextSelection = followTextSelection(instance.view, root);
        const detachInput = session.input.attach(instance);
        if (!locked) session.input.replay();
        if (!readOnly && !page.blocks[page.titleBlockId].payload.inline.length && !page.attributes.deleted &&
            tabState.groups.find(group => group.id === tabState.focusedGroupId)?.activeTabId === tabId) instance.commands.focus("start", { scrollIntoView: false });
        function hold(event: Event): void {
            if (readOnly || !readingTabs.has(tabId) || page.attributes.deleted || (event.target as Element)?.closest?.(".view-block")) return;
            if (event instanceof KeyboardEvent && isComposingKey(event)) return;
            if (event instanceof MouseEvent) {
                const at = instance.view.posAtCoords({ left: event.clientX, top: event.clientY });
                if (at) instance.view.dispatch(selectionIn(instance.state.tr, at.pos));
                instance.view.dom.focus({ preventScroll: true });
            }
            else if (event instanceof KeyboardEvent) session.input.key(event);
            else if (event instanceof InputEvent && event.inputType === "insertText" && event.data && !event.isComposing) session.input.text(event.data);
            event.preventDefault();
            event.stopImmediatePropagation();
        }
        const inputEvents = ["mousedown", "keydown", "beforeinput", "compositionstart", "paste", "cut", "drop"];
        for (const name of inputEvents) inputHost.addEventListener(name, hold, true);
        const off = session.listen((ids, whole) => {
            const update = patchDocument(instance.state, session.state.page!, ids, whole);
            instance.view.dispatch((update ?? instance.state.tr).setMeta(borders, true));
        });
        function outside(e: PointerEvent): void {
            if (slash && !(e.target instanceof Element && e.target.closest(".suggestion-menu"))) slash = null;
            if (preview && e.target instanceof Element && !e.target.closest(".editor-reference-preview,.inline-reference")) preview = null;
        }
        document.addEventListener("pointerdown", outside, true);
        return () => {
            for (const job of mediaInsertions.jobs.keys()) if (!job.committing) job.cancel.abort();
            off();
            geometry.disconnect();
            gesture?.();
            offEditing();
            offTextSelection();
            clearPreview();
            detachInput();
            for (const name of inputEvents) inputHost.removeEventListener(name, hold, true);
            document.removeEventListener("pointerdown", outside, true);
            instance.destroy();
            if (backlinks) void unmount(backlinks);
            pasteChoice = null;
            pendingPaste = null;
            linkEdit = null;
            editor = null;
        };
    });
    $effect(() => {
        const instance = editor, enabled = !locked;
        if (!enabled) slash = null;
        if (instance && instance.isEditable !== enabled) untrack(() => instance.setEditable(enabled, false));
    });
    $effect(() => {
        const visible = pageAnchor && !!session.state.backlinks.length, instance = editor;
        if (instance && backlinkElement && backlinkElement.isConnected !== visible)
            untrack(() => instance.view.dispatch(instance.state.tr));
    });
    $effect(() => {
        const request = pageAnchor && anchors.get(tabId);
        if (editor && request && (!locked || session.state.page?.attributes.deleted)) {
            anchors.delete(tabId);
            const loc = indexDoc(editor.state.doc).get(request.blockId)?.[0];
            if (loc) {
                const instance = editor, tr = reveal(instance.state.tr, loc.pos);
                if (tr.docChanged && !locked) {
                    session.checkpoint();
                    instance.view.dispatch(tr);
                    session.checkpoint();
                }
                (instance.view.nodeDOM(loc.pos) as HTMLElement | null)?.scrollIntoView({ block: "center" });
            }
        }
    });
    $effect(() => {
        const shown = tabState.groups.some(group => group.activeTabId === tabId);
        if (editor) editor.view.dom.tabIndex = shown ? 0 : -1;
    });
</script>