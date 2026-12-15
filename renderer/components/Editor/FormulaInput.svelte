<Popover
    label={t("editor.formulaSource")}
    bind:open
    contentProps={{ customAnchor: anchor,
        onOpenAutoFocus: focus, onCloseAutoFocus: event => event.preventDefault(),
        onEscapeKeydown: event => {
            if (isComposingKey(event) || composing) return;
            event.preventDefault();
            settle(false, true);
        } }}
>
    <div class="formula-input" data-editor-ui>
        <Input
            label={t("editor.formulaSource")}
            value={source}
            bind:input
            oninput={update}
            inputProps={{ onkeydown: confirm, onblur: event => blur(event.currentTarget.value),
                oncompositionstart: startComposition, oncompositionend: endComposition, spellcheck: false }}
        />
    </div>
</Popover>


<style>
    .formula-input {
        width: min(var(--ui-search-width), 50vw);
        font-family: var(--ui-font-mono);
    }
</style>


<script lang="ts">
    import { tick } from "svelte";
    import { isComposingKey } from "../../../shared/content/commands";
    import { t } from "../../i18n.svelte";
    import Input from "../base/Input.svelte";
    import Popover from "../base/Popover.svelte";

    type Props = { anchor: { getBoundingClientRect: () => DOMRect };
        initial: string; change: (value: string) => void; finish: (save: boolean, focus: boolean, value: string) => void; composition: (active: boolean) => void };
    let { anchor, initial, change, finish, composition }: Props = $props();
    let input = $state<HTMLInputElement>();
    let draft = $state<string>();
    let open = $state(true);
    let finished = false, composing = false, blurred = false;
    const source = $derived(draft ?? initial);
    $effect(() => {
        if (!open) blur();
    });
    function update(value: string): void {
        draft = value;
        change(value);
    }
    function focus(event: Event): void {
        event.preventDefault();
        void tick().then(() => input?.focus({ preventScroll: true }));
    }
    function settle(save: boolean, focus: boolean, value = input?.value ?? source): void {
        if (finished) return;
        finished = true;
        finish(save, focus, value);
    }
    function blur(value?: string): void {
        blurred = true;
        if (!composing) settle(true, false, value);
    }
    function startComposition(): void {
        composing = true;
        composition(true);
    }
    function endComposition(event: CompositionEvent): void {
        const field = event.currentTarget as HTMLInputElement;
        queueMicrotask(() => {
            if (finished) return;
            composing = false;
            update(field.value);
            if (blurred) settle(true, false, field.value);
            composition(false);
        });
    }
    function confirm(event: KeyboardEvent): void {
        if (isComposingKey(event) || composing || event.key !== "Enter") return;
        event.preventDefault();
        event.stopPropagation();
        settle(true, true, (event.currentTarget as HTMLInputElement).value);
    }
</script>