<div class="reference-card" class:missing={!value} data-size={display.size}>
    {#if pending}
        <span>{t("editor.loadingReference")}</span>
    {:else if value}
        {#if hover && kind === "block" && rich && value.status !== "deleted" && !value.block?.payload.view}
            <ReferenceBody blocks={rich} />
        {:else}
            <button type="button" class="reference-title" onclick={onopen}>
                <Icon name="link-external" size="var(--ui-icon-normal)" />
                {value.status === "deleted" ? value.title ? value.title + t("editor.deletedSuffix") : t("editor.deleted") : value.block?.payload.view
                    ? value.block.payload.view.name || t(`viewBlock.${value.block.payload.view.type}`)
                    : value.title || t(kind === "page" ? "shell.untitled" : "editor.emptyBlock")}{value.status === "recycled" ? t("editor.recycledSuffix") : ""}
            </button>
            {#if properties.length}
                <dl class="reference-properties">
                    {#each properties as property (property.id)}<dt>{property.name}</dt><dd>{property.text}</dd>{/each}
                </dl>
            {/if}
            {#if stopped}
                <div data-paragraph>{t(stopped === "cycle" ? "editor.expandCycle" : "editor.expandDepth")}</div>
            {:else if value.content}
                <ReferenceBody content={value.content} {nested} />
            {:else if kind === "page" && display.size !== "compact"}
                {#if rich}
                    <ReferenceBody blocks={rich} />
                {:else if value.text}
                    <div data-paragraph>{value.text}</div>
                {/if}
            {/if}
        {/if}
    {:else}
        <span>{t("editor.missingReference")}</span>
    {/if}
</div>


<style>
    .reference-properties {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        gap: var(--ui-space-1) var(--ui-space-3);
        margin: var(--ui-space-2) 0 0;
        font-size: var(--ui-font-small);
    }
    dt {
        color: var(--ui-text-secondary);
    }
    dd {
        margin: 0;
        overflow-wrap: anywhere;
    }
    [data-size="large"] > .reference-title {
        font-size: var(--ui-font-title);
    }
    [data-size="large"] > :global(.reference-body) {
        max-height: calc(2 * var(--ui-editor-preview-width));
    }
</style>


<script lang="ts">
    import { type ReferenceDisplay, type ResolvedTarget, type Target } from "../../../shared/types/content";
    import { hasBodyPreview } from "../../../shared/content/blocks";
    import { t } from "../../i18n.svelte";
    import Icon from "../utils/Icon.svelte";
    import { type MountCard } from "./documentView.svelte";
    import ReferenceBody from "./ReferenceBody.svelte";

    type Props = {
        kind: Target["kind"];
        value: ResolvedTarget | null;
        pending?: boolean;
        hover?: boolean;
        display?: ReferenceDisplay;
        stopped?: "cycle" | "depth";
        properties?: { id: string; name: string; text: string }[];
        nested?: MountCard;
        onopen: () => void;
    };

    let { kind, value, pending = false, hover = false, display = {}, stopped, properties = [], nested, onopen }: Props = $props();
    const rich = $derived(value?.preview ?? (value?.block && hasBodyPreview(value.block) ? [value.block] : undefined));
</script>