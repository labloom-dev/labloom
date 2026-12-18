<Popover
    label={t("editor.choosePage")}
    bind:open={() => open, toggle}
    align={position ? "start" : "center"}
    contentProps={content}
>
    {#if page}
        <SearchList
            bind:query={filter}
            bind:input
            bind:selected
            options={rows}
            label={t("editor.blocks", { title: page.title || t("shell.untitled") })}
            empty={t("editor.noBlocks")}
            onback={back}
            onchoose={index => {
                const row = rows[index];
                if (row) finish({ kind: "block", id: row.blockId }, row.title);
            }}
        />
    {:else if creating}
        <div class="new-page">
            <Input
                bind:input
                bind:value={pageQuery}
                label={t("editor.pageTitle")}
                placeholder={t("shell.untitled")}
                disabled={loading}
                inputProps={{ onkeydown: event => {
                    if (event.key !== "Enter" || event.isComposing) return;
                    event.preventDefault();
                    void create();
                } }}
            />
            <Checkbox bind:checked={independent} label={t("attributeName.independent")} disabled={loading} />
            <div class="new-page-actions">
                <Button disabled={loading} onclick={back}>{t("dialog.cancel")}</Button>
                <Button variant="primary" disabled={loading} onclick={() => void create()}>{t("editor.createReference")}</Button>
            </div>
        </div>
    {:else}
        <GSPopover
            bind:input
            bind:query={pageQuery}
            search={source.search}
            recent={source.recent}
            formatTime={() => ""}
            label={t("editor.pages")}
            onbrowse={mode === "page" ? undefined : browse}
            onpage={item => mode === "sync" ? browse(item) : finish({ kind: "page", id: item.id }, item.title || t("shell.untitled"))}
        />
        {#if oncreate}
            <div class="create-row">
                <Button variant="text" icon="add" onclick={() => creating = true}>{t("editor.createPage")}</Button>
            </div>
        {/if}
    {/if}
    {#if loading}
        <div class="progress" role="progressbar" aria-label={t("editor.loadingReference")}></div>
    {/if}
    {#if error}<div data-paragraph role="alert">{message(error)}</div>{/if}
</Popover>


<style>
    :global(.ui-popover.target-picker) {
        -webkit-app-region: no-drag;
        padding: 0;
        overflow: hidden;
    }
    :global(.title-picker) {
        width: min(var(--ui-search-width), calc(100vw - 2 * var(--ui-space-3)));
    }
    :global(.inline-picker) {
        width: var(--ui-editor-preview-width);
    }
    .create-row {
        padding: var(--ui-space-1) var(--ui-space-2);
        border-top: var(--ui-stroke) solid var(--ui-border);
    }
    .new-page {
        display: flex;
        flex-direction: column;
        gap: var(--ui-space-3);
        padding: var(--ui-space-3);
    }
    .new-page-actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--ui-space-2);
    }
    .progress {
        height: var(--ui-active-border);
        background: var(--ui-accent);
    }
    :where([data-paragraph]) {
        margin: var(--ui-space-2) var(--ui-space-3);
        font-size: var(--ui-font-small);
        color: var(--ui-danger);
    }
</style>


<script lang="ts">
    import { onDestroy, onMount, tick } from "svelte";
    import { type PageBlockList, type PageSummary, type Target } from "../../../shared/types/content";
    import { t, failure, message, type ErrorValue } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import Checkbox from "../base/Checkbox.svelte";
    import Input from "../base/Input.svelte";
    import Popover from "../base/Popover.svelte";
    import GSPopover from "../globalSearch/GSPopover.svelte";
    import SearchList from "../globalSearch/SearchList.svelte";
    import { search, recent, blockList } from "../globalSearch/pageSearch";
    import { blockIcons } from "./labels";

    type Location = {
        x: number;
        y: number;
        left: number;
        right: number;
        bottom: number;
    };
    const pageSearch = { search, recent, blockList };
    type Source = typeof pageSearch;

    type Props = {
        mode?: "reference" | "sync" | "page";
        position?: Location;
        source?: Source;
        onselect: (target: Target, label: string) => void;
        // Creates the page together with its reference. False keeps the entered title open.
        oncreate?: (title: string, independent: boolean) => Promise<boolean>;
        onclose: () => void;
    };

    let { mode = "reference", position, source = pageSearch, onselect, oncreate, onclose }: Props = $props();
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let page = $state.raw<PageBlockList | null>(null);
    let pageQuery = $state("");
    let filter = $state("");
    let selected = $state(0);
    let input = $state<HTMLInputElement>();
    let loading = $state(false);
    let creating = $state(false);
    let independent = $state(true);
    let error = $state<ErrorValue>("");
    let generation = 0;
    let browsing: string | undefined;
    const anchor = {
        getBoundingClientRect(): DOMRect {
            if (position) {
                const width = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-editor-preview-width"));
                const x = Math.max(position.left, Math.min(position.x, position.right - Math.min(width, position.right - position.left)));
                return new DOMRect(x, Math.min(position.y, position.bottom), 0, 0);
            }
            const search = document.querySelector<HTMLElement>(".search-trigger")?.getBoundingClientRect();
            return new DOMRect(search ? search.left + search.width / 2 : window.innerWidth / 2, search?.top ?? 0, 0, 0);
        }
    };
    const ordered = $derived.by(() => {
        const empty = t("editor.emptyBlock"), missing = t("editor.missingReference");
        return (page?.rows ?? []).map((block, index) => {
            const title = block.text || (block.type === "blocked_reference" ? missing : empty);
            return { id: String(index), blockId: block.id, title, searchText: title.toLocaleLowerCase(), icon: blockIcons[block.type], depth: block.depth };
        });
    });
    const needle = $derived(filter.trim().toLocaleLowerCase());
    const rows = $derived(needle ? ordered.filter(row => row.searchText.includes(needle)) : ordered);
    const opened = $derived(page ? "blocks" : creating ? "create" : "pages");
    $effect(() => {
        void opened;
        const field = input;
        if (field) field.focus({ preventScroll: true });
    });
    onDestroy(() => {
        generation++;
    });
    onMount(() => window.api?.pages.onChanged(change => {
        if (browsing && (change.recycledPages?.includes(browsing) || change.purged?.includes(browsing))) back();
    }));
    async function browse(item: Pick<PageSummary, "id">): Promise<void> {
        const request = ++generation;
        browsing = item.id;
        loading = true;
        error = "";
        try {
            const result = await source.blockList(item.id);
            if (request !== generation) return;
            filter = "";
            selected = 0;
            page = result;
        }
        catch (problem) {
            if (generation === request) error = failure(problem);
        }
        finally {
            if (generation === request) loading = false;
        }
    }
    function back(): void {
        generation++;
        browsing = undefined;
        page = null;
        creating = false;
        filter = "";
        selected = 0;
        loading = false;
        error = "";
    }
    async function create(): Promise<void> {
        if (!oncreate || loading) return;
        const request = ++generation;
        loading = true;
        error = "";
        try {
            if (await oncreate(pageQuery.trim(), independent)) return;
        }
        catch (problem) {
            if (generation === request) error = failure(problem);
        }
        if (generation === request) loading = false;
    }
    function finish(target?: Target, title = ""): void {
        generation++;
        if (target) onselect(target, title);
        else onclose();
    }
    let open = $state(true);
    function toggle(value: boolean): void {
        open = value;
        if (!value) finish();
    }
    const content = $derived({
        class: position ? "target-picker inline-picker" : "target-picker title-picker", customAnchor: anchor,
        style: position ? `max-width: min(calc(100vw - 2 * var(--ui-space-3)), ${position.right - position.left}px)` : undefined,
        sideOffset: position ? 4 : 0, collisionPadding: { left: 8, right: 8, bottom: 8 }, trapFocus: true,
        onOpenAutoFocus: (event: Event) => {
            event.preventDefault();
            void tick().then(() => input?.focus({ preventScroll: true }));
        },
        onCloseAutoFocus: (event: Event) => {
            event.preventDefault();
            if (origin?.isConnected) origin.focus({ preventScroll: true });
        }
    });
</script>