<section class="licenses">
    <header>
        <Input
            search
            clearLabel={t("shell.clearFilter")}
            label={t("licenses.filter")}
            placeholder={t("licenses.filter")}
            bind:value={filter}
        />
        {#if chromium}
            <Button onclick={() => void openChromium()}>{t("licenses.chromium")}</Button>
        {/if}
    </header>
    {#if loadError}
        <div class="error">{message(loadError)} <Button onclick={() => void load()}>{t("dialog.retry")}</Button></div>
    {:else if !entries}
        <div class="status">{t("reader.loading")}</div>
    {:else if !visible.length}
        <div class="status">{t("licenses.empty")}</div>
    {:else}
        <div class="license-pane" class:expanded={!!selected}>
            <VirtualRows bind:this={rows} items={visible} rowHeight="calc(2 * var(--ui-row-height))">
                {#snippet row(item)}
                    <button
                        type="button"
                        class="license-row"
                        class:current={selected === item}
                        onclick={() => chosen = chosen === item ? undefined : item}
                    >
                        <span class="package-name">{item.name}</span>
                        <span class="metadata">
                            <span>{item.version}</span>
                            <span>{item.license}</span>
                            {#if item.modified}<span>{t("licenses.modified")}</span>{/if}
                        </span>
                    </button>
                {/snippet}
            </VirtualRows>
            {#if selected}
                <article>
                    <h2>{selected.name}</h2>
                    <div class="metadata">
                        <span>{selected.version}</span><span>{selected.license}</span>
                        {#if selected.modified}<span>{t("licenses.modified")}</span>{/if}
                    </div>
                    {#if selected.text}<pre>{selected.text}</pre>{:else}<div class="status">{t("licenses.noText")}</div>{/if}
                </article>
            {/if}
        </div>
    {/if}
    {#if chromiumError}<div class="error">{message(chromiumError)}</div>{/if}
</section>


<style>
    .licenses {
        height: 100%;
        container-type: inline-size;
        display: flex;
        flex-direction: column;
        min-height: 0;
        background: var(--ui-surface-window);
    }
    header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--ui-space-2);
        padding: var(--ui-space-3);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
    }
    header :global(.ui-field) {
        max-width: var(--ui-search-width);
        flex: 1;
    }
    .license-pane {
        flex: 1;
        min-height: 0;
        display: grid;
        grid-template-columns: minmax(0, 1fr);
    }
    .license-pane.expanded {
        grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
    }
    .license-row {
        display: flex;
        flex-direction: column;
        align-items: start;
        justify-content: center;
        gap: var(--ui-space-1);
        width: 100%;
        height: calc(2 * var(--ui-row-height));
        padding-inline: var(--ui-space-3);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
        color: var(--ui-text);
        text-align: start;
        overflow: hidden;
        user-select: none;
    }
    .license-row:hover {
        background: var(--ui-hover);
    }
    .license-row.current {
        background: var(--ui-active-surface);
        color: var(--ui-active-text);
    }
    .license-row:focus-visible {
        outline-offset: calc(-1 * var(--ui-focus-width));
    }
    .package-name {
        font-weight: 600;
    }
    .package-name, .metadata {
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .metadata {
        display: flex;
        gap: var(--ui-space-2);
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
    }
    article {
        min-width: 0;
        min-height: 0;
        overflow: auto;
        padding: var(--ui-space-4);
        border-inline-start: var(--ui-stroke) solid var(--ui-divider);
        user-select: text;
    }
    article .metadata {
        flex-wrap: wrap;
        white-space: normal;
        overflow-wrap: anywhere;
    }
    h2 {
        margin: 0 0 var(--ui-space-2);
        font-size: var(--ui-font-title);
        overflow-wrap: anywhere;
    }
    pre {
        margin: var(--ui-space-4) 0 0;
        font-family: var(--ui-font-code);
        font-size: var(--ui-font-small);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }
    .status, .error {
        padding: var(--ui-space-3);
        color: var(--ui-text-secondary);
    }
    .error {
        color: var(--ui-text-danger);
    }
    @container (max-width: 620px) {
        .license-pane.expanded {
            grid-template-columns: minmax(0, 1fr);
            grid-template-rows: minmax(0, 1fr) minmax(0, 2fr);
        }
        article {
            border-inline-start: 0;
            border-top: var(--ui-stroke) solid var(--ui-divider);
        }
    }
</style>


<script lang="ts">
    import { onMount, tick } from "svelte";
    import { failure, message, t, type ErrorValue } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import Input from "../base/Input.svelte";
    import VirtualRows from "../base/VirtualRows.svelte";

    type License = { name: string; version: string; license: string; text: string; modified?: boolean };
    let entries = $state.raw<License[]>();
    let filter = $state("");
    let chosen = $state.raw<License>();
    let loadError = $state<ErrorValue>("");
    let chromiumError = $state<ErrorValue>("");
    let chromium = $state(false);
    let alive = true;
    let rows = $state<VirtualRows<License>>();
    const visible = $derived((entries ?? []).filter(item => item.name.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase())));
    const selected = $derived(chosen && visible.includes(chosen) ? chosen : undefined);
    $effect(() => {
        void filter;
        void tick().then(() => rows?.reset());
    });

    async function load(): Promise<void> {
        loadError = "";
        try {
            const data = await import("../../assets/licenses.json");
            if (alive) entries = data.default;
        }
        catch (error) {
            if (alive) loadError = failure(error);
        }
    }

    async function openChromium(): Promise<void> {
        chromiumError = "";
        try {
            await window.api.app.openChromiumLicense();
        }
        catch (error) {
            if (alive) chromiumError = failure(error);
        }
    }

    onMount(() => {
        void load();
        void window.api.app.hasChromiumLicense().then(available => {
            if (alive) chromium = available;
        }).catch(() => {});
        return () => {
            alive = false;
        };
    });
</script>