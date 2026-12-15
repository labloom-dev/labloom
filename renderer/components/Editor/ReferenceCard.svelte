<div class="reference-card" class:missing={!value}>
    {#if pending}
        <span>{t("editor.loadingReference")}</span>
    {:else if value}
        {#if hover && kind === "block" && rich && value.status !== "deleted" && !value.block?.payload.view}
            <ReferenceBody blocks={rich} />
        {:else}
            <button type="button" class="reference-title" onclick={open}>
                <Icon name="link-external" size="var(--ui-icon-normal)" />
                {value.status === "deleted" ? t("editor.deleted") : value.block?.payload.view
                    ? value.block.payload.view.name || t(`viewBlock.${value.block.payload.view.type}`)
                    : value.title || t(kind === "page" ? "shell.untitled" : "editor.emptyBlock")}{value.status === "recycled" ? t("editor.recycledSuffix") : ""}
            </button>
            {#if !value.block?.payload.view && (expanded || kind === "page")}
                {#if rich}
                    <ReferenceBody blocks={rich} />
                {:else}
                    <div data-paragraph>{value.text}</div>
                {/if}
            {/if}
        {/if}
    {:else}
        <span>{t("editor.missingReference")}</span>
    {/if}
</div>


<script lang="ts">
    import { type ResolvedTarget, type Target } from "../../../shared/types/content";
    import { hasBodyPreview } from "../../../shared/content/blocks";
    import { t } from "../../i18n.svelte";
    import Icon from "../utils/Icon.svelte";
    import ReferenceBody from "./ReferenceBody.svelte";

    type Props = {
        kind: Target["kind"];
        value: ResolvedTarget | null;
        pending?: boolean;
        hover?: boolean;
        onopen: () => void;
    };

    let { kind, value, pending = false, hover = false, onopen }: Props = $props();
    const rich = $derived(value?.preview ?? (value?.block && hasBodyPreview(value.block) ? [value.block] : undefined));
    let expanded = $state(false);
    function open(): void {
        if (kind === "block" && value?.status !== "deleted") expanded = !expanded;
        else onopen();
    }
</script>