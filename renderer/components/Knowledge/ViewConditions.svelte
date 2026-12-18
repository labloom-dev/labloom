{#if conditions.length || total}
    <div class="condition-strip">
        {#each conditions as condition, i (i)}
            {@const caption = conditionLabel(condition, definitions, label, zone, names)}
            <span class:incomplete={!conditionReady(condition)} class:invalid={invalidConditions?.has(i)} data-table-filter-chip>
                <Button variant="text" disabled={readonly} onkeydown={guard} onclick={() => onfocus(i)}>
                    {invalidConditions?.has(i) ? t("savedView.invalidCondition", { condition: caption }) : caption}
                </Button>
                {#if !readonly}
                    <IconButton
                        icon="close"
                        label={t("table.removeCondition")}
                        onkeydown={guard}
                        onclick={() => onchange(conditions.filter((_, j) => i !== j))}
                    />
                {/if}
            </span>
        {/each}
        {#if total}<span class="total">{t("library.count", { count: total })}</span>{/if}
    </div>
{/if}


<style>
    .condition-strip {
        display: flex;
        flex: none;
        align-items: center;
        gap: var(--ui-space-2);
        overflow-x: auto;
        padding: var(--ui-space-1) var(--ui-space-2);
    }
    .condition-strip > span {
        display: flex;
        flex: none;
        align-items: center;
        background: var(--ui-selected-inactive);
        border-radius: var(--ui-radius-control);
    }
    .condition-strip > span.incomplete {
        background: var(--ui-surface-window);
        color: var(--ui-text-secondary);
    }
    .condition-strip > span.incomplete :global(button) {
        color: inherit;
    }
    .condition-strip > span.invalid :global(button) {
        color: var(--ui-danger);
    }
    .condition-strip > .total {
        margin-inline-start: auto;
        background: none;
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
        white-space: nowrap;
    }
    .condition-strip :global(button) {
        white-space: nowrap;
        height: var(--ui-row-height);
        font-size: var(--ui-font-small);
    }
</style>


<script lang="ts">
    import { isComposingKey } from "../../../shared/content/commands";
    import { type AttributeDefinition } from "../../../shared/types/attributes";
    import { conditionReady, type ViewCondition } from "../../../shared/workspace/query";
    import { t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import IconButton from "../base/IconButton.svelte";
    import { conditionLabel } from "./queryLabels";

    type Props = {
        conditions: ViewCondition[];
        definitions: ReadonlyMap<string, AttributeDefinition>;
        label: (id: string) => string;
        zone: string;
        names: Record<string, string>;
        readonly?: boolean;
        invalidConditions?: ReadonlySet<number>;
        total?: number;
        onfocus: (index: number) => void;
        onchange: (conditions: ViewCondition[]) => void;
    };

    let {
        conditions,
        definitions,
        label,
        zone,
        names,
        readonly,
        invalidConditions,
        total = 0,
        onfocus,
        onchange
    }: Props = $props();
    function guard(event: KeyboardEvent): void {
        if (isComposingKey(event) && (event.key === "Enter" || event.key === " ")) event.preventDefault();
    }
</script>