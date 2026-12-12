<div class="inline-view" spellcheck="false">
    <div class="inline-view-content">
        {#if block.type === "calendar"}
            <Calendar
                bind:this={calendar}
                viewType="user"
                {tabId}
                {pageId}
                {block}
                {source}
                {readonly}
                {initialDefinitions}
                {initialFilter}
                {onsettings}
                {onremove}
                {onexpand}
                {onexit}
                {onundo}
            />
        {:else}
            <Table
                bind:this={table}
                viewType="user"
                {tabId}
                {pageId}
                {blockId}
                {block}
                {source}
                {readonly}
                {params}
                {initialDefinitions}
                onparams={value => params = value}
                {initialFilter}
                {onsettings}
                {onremove}
                {onexpand}
                {onexit}
                {onundo}
            />
        {/if}
    </div>
    {#if !readonly}
        <Resizer
            direction="horizontal"
            label={t("viewBlock.resize")}
            origin={block.height ?? viewBlockHeight}
            min={viewBlockMinHeight}
            changeCB={onpreview}
            oncancel={() => onpreview()}
            oncommit={value => (block.type === "calendar" ? calendar : table)?.resizeView(Math.round(value))}
        />
    {/if}
</div>


<style>
    @layer base {
        :global(.tiptap.ProseMirror .view-block *) {
            white-space: normal;
        }
    }
    .inline-view {
        font-family: var(--ui-font-family);
        display: flex;
        flex-direction: column;
        height: 100%;
        min-width: 0;
        border: var(--ui-stroke) solid var(--ui-divider);
        border-radius: var(--ui-radius-control);
    }
    .inline-view-content {
        flex: 1;
        min-height: 0;
    }
</style>


<script lang="ts">
    import { viewBlockHeight, viewBlockMinHeight, type BlockView } from "../../../shared/workspace/viewBlock";
    import { type HistorySource } from "../../../shared/history/ipc";
    import { type AttributeDefinition } from "../../../shared/types/attributes";
    import { tick } from "svelte";
    import { t } from "../../i18n.svelte";
    import Resizer from "../utils/Resizer.svelte";
    import Table from "../Knowledge/Table.svelte";
    import Calendar from "../Knowledge/Calendar.svelte";
    import { type TableParams } from "../../../shared/workspace/table";

    type Props = {
        tabId: string;
        pageId: string;
        blockId: string;
        getBlock: () => BlockView;
        source: HistorySource;
        isReadOnly: () => boolean;
        initialFilter: boolean;
        initialDefinitions: AttributeDefinition[];
        onsettings: (value: BlockView) => void;
        onremove: () => void;
        onexpand: () => void;
        onexit: () => void;
        onundo: (direction: "undo" | "redo") => void;
        onpreview: (height?: number) => void;
    };

    let {
        tabId,
        pageId,
        blockId,
        getBlock,
        source,
        isReadOnly,
        initialFilter,
        initialDefinitions,
        onsettings,
        onremove,
        onexpand,
        onexit,
        onundo,
        onpreview
    }: Props = $props();
    const block = $derived(getBlock());
    const readonly = $derived(isReadOnly());
    let table = $state<Table>();
    let calendar = $state<Calendar>();
    let params = $state<Pick<TableParams, "showProperties" | "infoWidth">>({ showProperties: false });

    export function focusView(): void {
        void tick().then(() => (block.type === "calendar" ? calendar : table)?.focusView());
    }
</script>