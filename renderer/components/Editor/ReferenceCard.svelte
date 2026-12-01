<div class="reference-card" class:missing={!value}>
    {#if pending}
        <span>{t("editor.loadingReference")}</span>
    {:else if value}
        <button type="button" class="reference-title" onclick={open}>
            <Icon name="link-external" size="var(--ui-icon-normal)" />
            {value.status === "deleted" ? t("editor.deleted") : value.block?.payload.view
                ? value.block.payload.view.name || t(`viewBlock.${value.block.payload.view.type}`)
                : value.title || t(kind === "page" ? "shell.untitled" : "editor.emptyBlock")}{value.status === "recycled" ? t("editor.recycledSuffix") : ""}
        </button>
        {#if !value.block?.payload.view && (expanded || kind === "page")}
            <div data-paragraph>{value.text}</div>
        {/if}
    {:else}
        <span>{t("editor.missingReference")}</span>
    {/if}
</div>


<script lang="ts">
    import { type ResolvedTarget, type Target } from "../../../shared/types/content";
    import { t } from "../../i18n.svelte";
    import Icon from "../utils/Icon.svelte";

    type Props = {
        kind: Target["kind"];
        value: ResolvedTarget | null;
        pending?: boolean;
        onopen: () => void;
    };

    let { kind, value, pending = false, onopen }: Props = $props();
    let expanded = $state(false);
    function open(): void {
        if (kind === "block" && value?.status !== "deleted") expanded = !expanded;
        else onopen();
    }
</script>