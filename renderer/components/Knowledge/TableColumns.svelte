{#if cardProperties}
    <Popover label={t("viewBlock.cardProperties")} bind:open align="end" contentProps={{ customAnchor }}>
        <div class="property-list">
            {#each columns as column, index (column.id)}
                <div
                    class="card-property"
                    role="group"
                    aria-label={label(column.id)}
                    ondragover={event => {
                        if (dragging) event.preventDefault();
                    }}
                    ondrop={event => drop(event, column.id)}
                >
                    <Button
                        icon="gripper"
                        variant="text"
                        draggable="true"
                        ondragstart={event => {
                            dragging = column.id;
                            event.dataTransfer?.setData("application/x-labloom-column", column.id);
                        }}
                        ondragend={() => dragging = ""}
                        onkeydown={guard}
                        onclick={() => toggle(column.id)}
                    >
                        {label(column.id)}
                    </Button>
                    <IconButton
                        icon="arrow-up"
                        label={t("editor.up")}
                        disabled={index === 0}
                        onkeydown={guard}
                        onclick={() => reorder(column.id, index - 1)}
                    />
                    <IconButton
                        icon="arrow-down"
                        label={t("editor.down")}
                        disabled={index === columns.length - 1}
                        onkeydown={guard}
                        onclick={() => reorder(column.id, index + 1)}
                    />
                </div>
            {/each}
            {#each choices as id (id)}
                {#if !columns.some(column => column.id === id)}
                    <Button icon="add" variant="text" onkeydown={guard} onclick={() => toggle(id)}>{label(id)}</Button>
                {/if}
            {/each}
        </div>
    </Popover>
{:else}
    <Menu context items={readonly ? [] : items}>
        {#snippet trigger({ props })}
            <div {...readonly ? {} : props} bind:this={header} class="column-heads" role="row">
                {#each columns as column (column.id)}
                    {@const id = column.id}
                    {@const rank = sort.findIndex(item => fieldColumn(item.field) === id)}
                    {@const direction = sort[rank]?.direction}
                    <div
                        role="columnheader"
                        data-column={id}
                        aria-sort={rank !== 0 ? "none" : direction === "asc" ? "ascending" : "descending"}
                        ondragover={event => {
                            if (dragging) event.preventDefault();
                        }}
                        ondrop={event => drop(event, id)}
                    >
                        <button
                            class="column-sort"
                            draggable={!readonly}
                            disabled={readonly}
                            ondragstart={event => {
                                dragging = id;
                                event.dataTransfer?.setData("application/x-labloom-column", id);
                            }}
                            ondragend={() => dragging = ""}
                            onclick={event => onsort?.(id, event.shiftKey)}
                            onkeydown={event => {
                                if (isComposingKey(event) && (event.key === "Enter" || event.key === " ")) event.preventDefault();
                            }}
                        >
                            <span class="cell-label">{label(id)}</span>
                            {#if rank >= 0}
                                <Icon name={direction === "asc" ? "chevron-up" : "chevron-down"} size="var(--ui-icon-small)" />
                                {#if sort.length > 1}
                                    <span aria-label={t("table.sortLevel", { level: rank + 1 })}>{rank + 1}</span>
                                {/if}
                            {/if}
                        </button>
                        {#if !readonly}
                            <div
                                class="column-sash"
                                role="separator"
                                aria-orientation="vertical"
                                tabindex="0"
                                aria-label={t("library.width", { name: label(id) })}
                                aria-valuenow={column.width}
                                onpointerdown={event => {
                                    if (event.button !== 0) return;
                                    event.preventDefault();
                                    event.currentTarget.setPointerCapture(event.pointerId);
                                    resize = { id, x: event.clientX, width: event.currentTarget.parentElement!.offsetWidth };
                                }}
                                onpointermove={event => {
                                    if (resize?.id !== id || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                                    const px = Math.max(44, Math.ceil(resize.width + event.clientX - resize.x));
                                    if (onpreview) onpreview({ id, width: px });
                                    else width(id, px);
                                }}
                                onpointerup={event => {
                                    if (onpreview && resize?.id === id && event.clientX !== resize.x) width(id, resize.width + event.clientX - resize.x);
                                }}
                                onlostpointercapture={() => {
                                    resize = undefined;
                                    onpreview?.();
                                }}
                                ondblclick={() => fit(id)}
                                onkeydown={event => {
                                    if (isComposingKey(event) || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
                                    event.preventDefault();
                                    event.stopPropagation();
                                    width(id, event.currentTarget.parentElement!.offsetWidth + (event.key === "ArrowLeft" ? -1 : 1));
                                }}
                            ></div>
                        {/if}
                    </div>
                {/each}
            </div>
        {/snippet}
    </Menu>
{/if}


<style>
    .column-heads {
        display: grid;
        grid-template-columns: var(--library-tracks);
        position: sticky;
        top: 0;
        z-index: 2;
        min-width: var(--library-min-width);
        width: 100%;
        height: var(--ui-row-height);
        background: var(--ui-surface-window);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
    }
    [role="columnheader"] {
        position: relative;
        min-width: 0;
    }
    .column-sort {
        display: flex;
        align-items: center;
        width: 100%;
        height: 100%;
        gap: var(--ui-space-2);
        padding-inline: var(--ui-space-3);
        font-size: var(--ui-font-small);
        color: var(--ui-text-secondary);
    }
    .column-sort:hover {
        background: var(--ui-hover);
    }
    .cell-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .column-sash {
        position: absolute;
        right: 0;
        inset-block: 0;
        width: var(--ui-sash-size);
        cursor: ew-resize;
        touch-action: none;
        border-right: var(--ui-stroke) solid var(--ui-divider);
    }
    .column-sash:hover, .column-sash:focus-visible {
        background: var(--ui-accent);
    }
    .property-list {
        display: flex;
        flex-direction: column;
        align-items: stretch;
        min-width: var(--ui-properties-width);
        max-height: var(--ui-search-width);
        overflow: auto;
    }
    .property-list :global(button) {
        justify-content: start;
    }
    .card-property {
        display: flex;
        align-items: center;
    }
    .card-property > :global(button:first-child) {
        flex: 1;
    }
</style>


<script lang="ts">
    import { actionIcons } from "../utils/commandIcons";
    import { isComposingKey } from "../../../shared/content/commands";
    import { type ViewSort } from "../../../shared/workspace/query";
    import { fieldColumn, type TableColumn } from "../../../shared/workspace/table";
    import { t } from "../../i18n.svelte";
    import Menu, { type MenuItem } from "../base/Menu.svelte";
    import Popover from "../base/Popover.svelte";
    import Button from "../base/Button.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Icon from "../utils/Icon.svelte";

    type Props = {
        columns: TableColumn[];
        choices: string[];
        sort?: ViewSort[];
        label: (id: string) => string;
        onsort?: (id: string, extend: boolean) => void;
        onchange: (columns: TableColumn[]) => void;
        onreset?: () => void;
        readonly?: boolean;
        onpreview?: (value?: { id: string; width: number }) => void;
        cardProperties?: boolean;
        open?: boolean;
        anchor?: () => HTMLElement | null;
    };

    let {
        columns,
        choices,
        sort = [],
        label,
        onsort,
        onchange,
        onreset,
        readonly,
        onpreview,
        cardProperties,
        open = $bindable(false),
        anchor
    }: Props = $props();
    let header = $state<HTMLElement>();
    let dragging = "";
    let resize: { id: string; x: number; width: number } | undefined;
    const customAnchor = { getBoundingClientRect: () => anchor?.()?.getBoundingClientRect() ?? new DOMRect() };
    function toggle(id: string): void {
        onchange(columns.some(c => c.id === id) ? columns.filter(c => c.id !== id) : [...columns, { id }]);
    }
    const items = $derived<MenuItem[]>([...choices.map(id => ({
        label: label(id), checked: columns.some(c => c.id === id), disabled: id === "title",
        onselect: () => toggle(id)
    })), ...(onreset ? [{ separator: true } as const, { label: t("library.defaultColumns"), icon: actionIcons.reset, onselect: onreset }] : [])]);
    function width(id: string, px: number): void {
        onchange(columns.map(c => c.id === id ? { id, width: Math.max(44, Math.ceil(px)) } : c));
    }
    function fit(id: string): void {
        if (!header?.parentElement) return;
        const cells = header.parentElement!.querySelectorAll<HTMLElement>("[data-column=\"" + CSS.escape(id) + "\"]");
        let max = 44;
        for (const cell of cells) {
            const label = cell.querySelector<HTMLElement>(".cell-label");
            if (!label) continue;
            const range = document.createRange();
            range.selectNodeContents(label);
            const style = getComputedStyle(label.parentElement!);
            const icons = Array.from(cell.querySelectorAll<HTMLElement>(".icon"), el => el.offsetWidth + (parseFloat(style.columnGap) || 0));
            max = Math.max(max, range.getBoundingClientRect().width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + icons.reduce((a, b) => a + b, 0) + 2);
        }
        width(id, max);
    }
    function drop(event: DragEvent, id: string): void {
        if (!dragging) return;
        event.preventDefault();
        reorder(dragging, columns.findIndex(c => c.id === id));
        dragging = "";
    }
    function reorder(id: string, to: number): void {
        const from = columns.findIndex(c => c.id === id);
        if (to === from || from < 0 || to < 0 || to >= columns.length) return;
        const ordered = [...columns];
        ordered.splice(to, 0, ...ordered.splice(from, 1));
        onchange(ordered);
    }
    function guard(event: KeyboardEvent): void {
        if (isComposingKey(event) && (event.key === "Enter" || event.key === " ")) event.preventDefault();
    }
</script>