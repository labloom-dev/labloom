<Dialog bind:open={() => true, close} title={t("command.addByIdentifier")}>
    <div class="identifiers">
        <Input
            label={t("command.addByIdentifier")}
            multiline={5}
            bind:value
            invalid={error}
            oninput={() => error = false}
            textareaKeydown={submit}
        />
        {#if error}<div class="invalid">{t("bibliography.noIdentifiers")}</div>{/if}
    </div>
</Dialog>


<style>
    .identifiers :global(.ui-field) {
        width: 100%;
    }
    .invalid {
        color: var(--ui-text-danger);
        margin-top: var(--ui-space-2);
        user-select: none;
    }
</style>


<script lang="ts">
    import { isComposingKey } from "../../../shared/content/commands";
    import { extractIdentifiers } from "../../../shared/papers/identifiers";
    import { t } from "../../i18n.svelte";
    import Dialog from "../base/Dialog.svelte";
    import Input from "../base/Input.svelte";

    let { ondone }: { ondone: (result: string[] | null) => void } = $props();
    let value = $state("");
    let error = $state(false);
    function close(open: boolean): void {
        if (!open) ondone(null);
    }
    function submit(event: KeyboardEvent): void {
        if (event.key !== "Enter" || event.shiftKey || isComposingKey(event)) return;
        event.preventDefault();
        const ids = extractIdentifiers(value);
        if (ids.length) ondone(ids);
        else error = true;
    }
</script>