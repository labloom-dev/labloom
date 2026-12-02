<Popover
    label={t("editor.linkAddress")}
    bind:open
    contentProps={{ customAnchor: anchor, onOpenAutoFocus: focus, onCloseAutoFocus: event => event.preventDefault() }}
>
    <div class="link-input">
        <Input
            label={t("editor.linkAddress")}
            placeholder={t("editor.linkAddress")}
            value={address}
            {invalid}
            bind:input
            oninput={value => {
                address = value;
                invalid = false;
            }}
            inputProps={{ onkeydown: keydown, "data-editor-link": true }}
        />
        {#if invalid}<div class="link-error" role="alert">{t("editor.invalidLink")}</div>{/if}
    </div>
</Popover>


<style>
    .link-input {
        inline-size: min(var(--ui-search-width), 50vw);
        user-select: none;
    }
    .link-error {
        margin-block-start: var(--ui-space-1);
        color: var(--ui-warning);
        font-size: var(--ui-font-small);
    }
</style>


<script lang="ts">
    import { tick, untrack } from "svelte";
    import { pastedURL } from "../../../shared/content/media";
    import { isComposingKey } from "../../../shared/content/commands";
    import { pressedStep } from "../../keys";
    import { t } from "../../i18n.svelte";
    import Input from "../base/Input.svelte";
    import Popover from "../base/Popover.svelte";

    type Props = {
        initial: string;
        anchor: { getBoundingClientRect: () => DOMRect };
        onconfirm: (url: string | null) => void;
        onclose: (restore: boolean) => void;
    };

    let { initial, anchor, onconfirm, onclose }: Props = $props();
    let address = $state(untrack(() => initial));
    let input = $state<HTMLInputElement>();
    let invalid = $state(false);
    let open = $state(true);
    $effect(() => {
        if (!open) onclose(false);
    });

    function focus(event: Event): void {
        event.preventDefault();
        void tick().then(() => {
            input?.focus({ preventScroll: true });
            input?.select();
        });
    }
    function keydown(event: KeyboardEvent): void {
        if (isComposingKey(event)) return;
        const key = pressedStep(event);
        if (key !== "Enter" && key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        if (key === "Escape") {
            onclose(true);
            return;
        }
        const value = address.trim();
        const url = value ? pastedURL(value) : null;
        if (value && (!url || !/^https?:\/\//i.test(url))) {
            invalid = true;
            return;
        }
        onconfirm(url ?? null);
    }
</script>