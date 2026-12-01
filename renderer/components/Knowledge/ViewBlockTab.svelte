{#if block}
    {#if block.payload.view?.type === "calendar"}
        <Calendar
            viewType="user"
            {tabId}
            {pageId}
            {source}
            block={block.payload.view}
            initialLocation={params.calendar}
            onlocation={calendar => {
                if (JSON.stringify(calendar) !== JSON.stringify(params.calendar)) onparams({ ...params, calendar });
            }}
            onsettings={settings}
            onremove={remove}
            onundo={undo}
        />
    {:else}
        <Table
            viewType="user"
            {tabId}
            {pageId}
            {blockId}
            {source}
            block={block.payload.view!}
            {params}
            onparams={value => onparams({ ...params, ...value })}
            initialLocation={params}
            onlocation={saveLocation}
            onsettings={settings}
            onremove={remove}
            onundo={undo}
        />
    {/if}
{:else if block === null}
    <div class="missing-page">{t("editor.missingPage")}<Button onclick={() => picking = true}>{t("editor.choosePage")}</Button></div>
    {#if picking}
        <TargetPicker
            mode="page"
            onclose={() => picking = false}
            onselect={target => {
                picking = false;
                setTabView(tabId, { type: "page", params: { page: { kind: "page", id: target.id } } });
            }}
        />
    {/if}
{/if}


<style>
    .missing-page {
        display: flex;
        align-items: center;
        gap: var(--ui-space-4);
        padding: var(--ui-space-4) var(--ui-editor-gutter);
        color: var(--ui-text-secondary);
    }
</style>


<script lang="ts">
    import { fromStore } from "svelte/store";
    import { type BlockView } from "../../../shared/workspace/viewBlock";
    import { type ViewBlockLocation } from "../../../shared/workspace/View";
    import { t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import { type ViewProps } from "../Tab/views";
    import { setTabView } from "../Tab/api";
    import { settleTab } from "../Tab/activity.svelte";
    import { tabState } from "../Tab/state.svelte";
    import { confirmed } from "./confirmation.svelte";
    import { perform } from "./feedback.svelte";
    import { syncViewOwners, write } from "./pageSessions";
    import { observeViewBlock, stageViewSettings } from "./viewBlockState";
    import Table from "./Table.svelte";
    import Calendar from "./Calendar.svelte";
    import TargetPicker from "./TargetPicker.svelte";
    let { tabId, params, source, onparams }: ViewProps<"view-block"> = $props();
    const pageId = $derived(params.pageId);
    const blockId = $derived(params.blockId);
    const block = $derived(fromStore(observeViewBlock(pageId, blockId)).current);
    let picking = $state(false);
    function saveLocation(value: ViewBlockLocation): void {
        if (JSON.stringify([value.keyword, value.selected, value.top, value.boardPosition]) !== JSON.stringify([params.keyword, params.selected, params.top, params.boardPosition]))
            onparams({ ...params, ...value });
    }
    function refreshEditors(): void {
        for (const group of tabState.groups) {
            const tab = group.tabs.find(tab => tab.id === group.activeTabId);
            if (tab?.view.type === "page") void settleTab(tab.id);
        }
    }
    function settings(view: BlockView): void {
        const previous = block;
        if (!previous) return;
        void perform(async () => {
            const saving = write(() => confirmed(token => window.api.pages.commitEdit({ pageId, batch: 0,
                blocks: [{ ...previous, payload: { ...previous.payload, view } }] }, source, token)));
            const finish = stageViewSettings(blockId, view);
            try {
                await saving;
                await syncViewOwners(blockId, tabId);
            }
            finally {
                await finish();
            }
        });
    }
    function remove(): void {
        void perform(async () => {
            await write(() => confirmed(token => window.api.pages.deleteBlock({ pageId, blockId }, source, token)));
            refreshEditors();
        });
    }
    function undo(direction: "undo" | "redo"): void {
        void perform(async () => {
            await write(async () => {
                const history = await window.api.history.state(source);
                if (direction === "undo" ? history.canUndo : history.canRedo)
                    await window.api.history.apply(source, direction);
            });
            refreshEditors();
        });
    }
</script>