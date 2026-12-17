{#if mode}
    <Dialog
        title={title}
        bind:open={() => !!mode, open => {
            if (!open) close();
        }}
        locked={saving}
        restoreFocus={() => opener?.isConnected ? opener : fallbackFocus?.()}
    >
        {#if busy}
            <div class="description">{t("feed.validating")}</div>
            <div class="ui-dialog-actions"><Button onclick={close}>{t("dialog.cancel")}</Button></div>
        {:else if mode === "edit" || mode === "schedule" || mode === "resubscribe"}
            <SourceForm {mode} {source} {cancelledSources} pending={saving} {error} onsave={save} oncancel={close} />
        {:else}
            {#if source}<div class="description source">{source.name}</div>{/if}
            {#if error}<div class="description error">{message(error)}</div>{/if}
            {#if mode === "pause" || mode === "cancel" || mode === "resume" && resolution}
                <div class="description">{t(mode === "pause" ? "feed.pauseHint" : mode === "cancel" ? "dialog.cancelFeed" : "feed.resumeHint")}</div>
            {/if}
            <div class="ui-dialog-actions">
                <Button disabled={saving} onclick={close}>{t(mode === "cancel" ? "dialog.keepFeed" : "dialog.cancel")}</Button>
                {#if source && mode === "status"}
                    {#if source.status === "cancelled"}
                        <Button onclick={() => show("resubscribe", source)}>{t("feed.resubscribe")}</Button>
                    {:else}
                        <Button onclick={() => show("cancel", source)}>{t("feed.cancel")}</Button>
                        <Button variant="primary" onclick={() => show(source?.status === "paused" ? "resume" : "pause", source)}>
                            {t(source.status === "paused" ? "feed.resume" : "feed.pause")}
                        </Button>
                    {/if}
                {:else if mode === "resume" && !resolution}
                    <Button onclick={() => show("edit", source)}>{t("feed.editSource")}</Button>
                    <Button variant="primary" onclick={() => show("resume", source)}>{t("dialog.retry")}</Button>
                {:else if source && mode !== "status"}
                    <Button variant="primary" disabled={saving} onclick={confirm}>
                        {t(mode === "pause" ? "feed.pause" : mode === "resume" ? "feed.resume" : "feed.cancel")}
                    </Button>
                {/if}
            </div>
        {/if}
    </Dialog>
{/if}


<style>
    .description {
        margin-block: var(--ui-space-3);
        font-size: var(--ui-font-body);
        overflow-wrap: anywhere;
    }
    .source {
        font-weight: 600;
    }
    .error {
        color: var(--ui-danger);
        user-select: text;
    }
</style>


<script lang="ts">
    import { onDestroy } from "svelte";
    import { type FeedAPI } from "../../../shared/feed/ipc";
    import { type FeedSource, type FeedSourceAction, type FeedSourceInput } from "../../../shared/types/feed";
    import { failure, message, t, type ErrorValue } from "../../i18n.svelte";
    import { write } from "../Knowledge/pageSessions";
    import Button from "../base/Button.svelte";
    import Dialog from "../base/Dialog.svelte";
    import { saveSubscription } from "./operations";
    import SourceForm from "./SourceForm.svelte";

    type Mode = "edit" | "schedule" | "resubscribe" | "status" | FeedSourceAction;
    type Props = {
        api?: FeedAPI;
        cancelledSources?: FeedSource[];
        fallbackFocus?: () => HTMLElement | null | undefined;
        onsaved?: (id: string, added: boolean) => void;
    };
    let { api = window.api?.feed, cancelledSources = [], fallbackFocus, onsaved }: Props = $props();
    let mode = $state<Mode>();
    let source = $state.raw<FeedSource>();
    let resolution = $state<string>();
    let error = $state<ErrorValue>("");
    let busy = $state(false);
    let saving = $state(false);
    let opener: HTMLElement | undefined;
    let attempt = 0;
    const title = $derived(t(mode === "edit" ? source ? "feed.editSource" : "feed.addSource"
        : mode === "cancel" ? "dialog.confirmCancelFeed" : mode === "status" || !mode ? "attributeName.feed_status" : `feed.${mode}`));

    function discard(key?: string): void {
        if (key) void api.discardSource(key).catch(() => {});
    }
    function close(): void {
        attempt++;
        discard(resolution);
        resolution = undefined;
        mode = undefined;
        saving = busy = false;
    }
    onDestroy(close);

    export function show(action: Mode, row?: FeedSource, trigger?: HTMLElement): void {
        close();
        if (trigger) opener = trigger;
        mode = action;
        source = row;
        error = "";
        if (action === "resume" && row) void validate(row, attempt);
    }
    export async function editSetting(id: string, attr: string): Promise<void> {
        const token = ++attempt;
        try {
            const row = (await api.getState({ sourceId: id })).sources.find(item => item.id === id);
            if (attempt !== token) return;
            if (!row) {
                show("status");
                error = { kind: "feed-source-missing" };
                return;
            }
            show(attr === "feed_refresh" ? "schedule" : attr === "feed_status" ? "status" : row.status === "cancelled" ? "resubscribe" : "edit", row);
        }
        catch (cause) {
            if (attempt !== token) return;
            show("status");
            error = failure(cause);
        }
    }
    async function validate(row: FeedSource, token: number): Promise<void> {
        busy = true;
        try {
            const key = await api.resolveSource({ id: row.id, name: row.name, url: row.url, revision: row.revision, mode: "resume" });
            if (token !== attempt) discard(key ?? undefined);
            else if (key) resolution = key;
            else close();
        }
        catch (cause) {
            if (token === attempt) error = failure(cause);
        }
        finally {
            if (token === attempt) busy = false;
        }
    }
    async function confirm(): Promise<void> {
        const row = source, action = mode, key = resolution;
        if (!row || saving || (action !== "pause" && action !== "cancel" && action !== "resume")) return;
        saving = true;
        try {
            if (action === "resume") {
                if (!key) return;
                await write(() => api.saveSource(key));
                resolution = undefined;
            }
            else await write(() => api.setSourceStatus(row.id, action, row.revision));
            close();
        }
        catch (cause) {
            discard(key);
            resolution = undefined;
            error = failure(cause);
        }
        finally {
            saving = false;
        }
    }
    async function save(input: FeedSourceInput): Promise<void> {
        saving = true;
        error = "";
        try {
            const id = await saveSubscription(api, input, write);
            if (id) {
                close();
                if (input.mode !== "schedule") onsaved?.(id, !input.id);
            }
        }
        catch (cause) {
            error = failure(cause);
        }
        finally {
            saving = false;
        }
    }
</script>