{#if nameRequest}
    <Dialog
        title={t(`savedView.${nameRequest.kind}Title`)}
        locked={pending}
        {restoreFocus}
        bind:open={() => !!nameRequest, closeName}
    >
        <form class="name-form" onsubmit={submit}>
            <Input label={t("savedView.name")} bind:value={name} disabled={pending} oninput={() => error = ""} />
            {#if error}<div class="field-error">{message(error)}</div>{/if}
            <div class="ui-dialog-actions">
                <Button disabled={pending} onclick={() => nameRequest = null}>{t("dialog.cancel")}</Button>
                <Button type="submit" variant="primary" disabled={pending}>{t("savedView.saveName")}</Button>
            </div>
        </form>
    </Dialog>
{/if}
{#if deleteRequest}
    <ConfirmDialog
        title={t("savedView.deleteTitle")}
        body={t("savedView.deleteBody", { name: deleteRequest.name })}
        confirmLabel={t("savedView.deleteAction")}
        cancelLabel={t("dialog.cancel")}
        open
        danger
        onconfirm={remove}
        oncancel={() => deleteRequest = null}
    />
{/if}


<style>
    .name-form {
        display: grid;
        gap: var(--ui-space-4);
    }
    .field-error {
        color: var(--ui-danger);
        font-size: var(--ui-font-small);
    }
</style>


<script module lang="ts">
    export type NameRequest = {
        kind: "save" | "copy" | "rename";
        name: string;
        run: (name: string) => Promise<void>;
    };
    export type DeleteRequest = {
        name: string;
        run: () => Promise<void>;
    };
</script>


<script lang="ts">
    import Dialog from "../base/Dialog.svelte";
    import ConfirmDialog from "../base/ConfirmDialog.svelte";
    import Input from "../base/Input.svelte";
    import Button from "../base/Button.svelte";
    import { failure, message, t, type ErrorValue } from "../../i18n.svelte";
    import { perform } from "./feedback.svelte";

    let { nameRequest = $bindable(null), deleteRequest = $bindable(null), restoreFocus }: {
        nameRequest?: NameRequest | null;
        deleteRequest?: DeleteRequest | null;
        restoreFocus?: () => HTMLElement | null | undefined;
    } = $props();

    let name = $state("");
    let error = $state<ErrorValue>("");
    let pending = $state(false);
    $effect(() => {
        name = nameRequest?.name ?? "";
        error = "";
    });

    function closeName(open: boolean): void {
        if (!open) nameRequest = null;
    }

    async function submit(event: SubmitEvent): Promise<void> {
        event.preventDefault();
        const request = nameRequest;
        if (!request || pending) return;
        pending = true;
        error = "";
        try {
            await request.run(name);
            if (nameRequest === request) nameRequest = null;
        }
        catch (problem) {
            if (nameRequest === request) error = failure(problem);
        }
        finally {
            pending = false;
        }
    }

    function remove(): void {
        const request = deleteRequest;
        deleteRequest = null;
        if (request) void perform(request.run);
    }
</script>