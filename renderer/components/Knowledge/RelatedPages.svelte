<section class="related-pages" bind:this={panel}>
    <h3>{t("relatedPages.title")}</h3>
    {@render branch(rootId)}
</section>

{#snippet branch(parent: string)}
    {@const state = loaded.get(parent)}
    {#each tree.get(parent) ?? [] as node (node.page.id)}
        {@const page = node.page}
        {@const expanded = open.has(page.id) && node.mark === "first"}
        <div data-related-first={node.mark === "first" ? page.id : undefined}>
            <Menu context items={items(page)}>
                {#snippet trigger({ props })}
                    <ListRow
                        icon={pageIcon(page.kind)}
                        title={page.title || t("shell.untitled")}
                        buttonProps={props}
                        onclick={event => activate(node, primaryModifier(event))}
                        actions={node.mark === "first" && page.status !== "active" ? [{
                            icon: expanded ? "chevron-down" : "chevron-right",
                            label: t(expanded ? "relatedPages.collapse" : "relatedPages.expand"),
                            onclick: () => toggle(page.id)
                        }] : []}
                    >
                        <span class="page-label">
                            <span class="ui-row-title">{page.title || t("shell.untitled")}</span>
                            <span class="page-meta">
                                {t(`library.${page.kind}`)} / {t(`relatedPages.${page.status}`)}
                                {#if node.mark !== "first"} / {t(`relatedPages.${node.mark}`)}{/if}
                            </span>
                        </span>
                    </ListRow>
                {/snippet}
            </Menu>
            {#if expanded && page.status !== "active"}
                <div class="descendants">{@render branch(page.id)}</div>
            {/if}
        </div>
    {:else}
        {#if state?.loading}<div class="status">{t("library.loading")}</div>
        {:else if state?.rows && !state.error}<div class="status">{t("relatedPages.empty")}</div>{/if}
    {/each}
    {#if state?.error}
        <div class="status">
            {message(state.error)}
            <Button variant="text" onclick={() => void load(parent)}>{t("dialog.retry")}</Button>
        </div>
    {/if}
{/snippet}


<style>
    .related-pages {
        margin-block-start: var(--ui-space-3);
        border-top: var(--ui-stroke) solid var(--ui-divider);
    }
    h3 {
        margin: var(--ui-space-3) 0 var(--ui-space-2);
        font-size: var(--ui-font-small);
    }
    .page-label {
        display: grid;
        min-width: 0;
    }
    .page-meta {
        white-space: normal;
        overflow-wrap: anywhere;
    }
    .page-meta, .status {
        font-size: var(--ui-font-small);
        color: var(--ui-text-secondary);
    }
    .descendants {
        padding-inline-start: var(--ui-space-3);
    }
    .related-pages :global(.ui-row) {
        height: auto;
    }
    .related-pages :global(.ui-row-main) {
        min-width: 0;
        padding-block: var(--ui-space-1);
        height: auto;
        min-height: var(--ui-row-height);
        text-align: start;
    }
</style>


<script lang="ts">
    import { onMount } from "svelte";
    import { SvelteMap, SvelteSet } from "svelte/reactivity";
    import { type RelatedPage } from "../../../shared/types/content";
    import { type UUIDString } from "../../../shared/types/UUIDString";
    import { workspaceHistory } from "../../../shared/history/ipc";
    import { failure, message, t, type ErrorValue } from "../../i18n.svelte";
    import { primaryModifier } from "../../keys";
    import Button from "../base/Button.svelte";
    import ListRow from "../base/ListRow.svelte";
    import Menu, { type MenuItem } from "../base/Menu.svelte";
    import { openPage } from "../layout/navigation";
    import { pageIcon } from "./labels";
    import { pageMenu } from "./pageMenu";
    import { relatedTree, type RelatedNode } from "./relatedTree";

    type Branch = { rows?: RelatedPage[]; loading: boolean; error: ErrorValue };
    let { rootId }: { rootId: string } = $props();
    let panel: HTMLElement;
    const open = new SvelteSet<string>();
    const loaded = new SvelteMap<string, Branch>();
    let live = true;
    const tree = $derived(relatedTree(rootId, id => id === rootId || open.has(id) ? loaded.get(id)?.rows : undefined));

    onMount(() => {
        void load(rootId);
        const off = window.api.pages.onChanged(change => {
            const touched = [...(change.summaryPages ?? change.pages), ...(change.purged ?? []), ...(change.recycledPages ?? [])];
            if (!touched.some(id => tree.has(id) || id === rootId
                || [...tree.values()].some(rows => rows.some(row => row.page.id === id)))) return;
            for (const id of new Set([rootId, ...tree.keys()])) void load(id);
        });
        return () => {
            live = false;
            off();
        };
    });

    async function load(id: string): Promise<void> {
        const loading: Branch = { rows: loaded.get(id)?.rows, loading: true, error: "" };
        loaded.set(id, loading);
        try {
            const rows = await window.api.pages.relatedPages(id as UUIDString);
            if (live && loaded.get(id) === loading) loaded.set(id, { rows, loading: false, error: "" });
        }
        catch (error) {
            if (live && loaded.get(id) === loading) loaded.set(id, { rows: loading.rows, loading: false, error: failure(error) });
        }
    }

    function toggle(id: string): void {
        if (open.delete(id)) return;
        open.add(id);
        void load(id);
    }

    function activate(node: RelatedNode, otherGroup: boolean): void {
        if (node.mark !== "duplicate") {
            openPage(node.page.id, { currentGroup: true, otherGroup });
            return;
        }
        panel.querySelector<HTMLElement>(`[data-related-first="${CSS.escape(node.page.id)}"] button`)?.focus();
    }

    function items(page: RelatedPage): MenuItem[] {
        return pageMenu({ id: page.id, kind: page.kind, attributes: { deleted: page.status !== "active", pinned: page.pinned } },
            workspaceHistory, [page.id], true).map(item => ({ ...item, onselect: item.run }));
    }
</script>