{#if native && hideLabel && !indeterminate}
    <input
        class="ui-check native-check"
        type="checkbox"
        aria-label={label}
        {checked}
        {disabled}
        {onclick}
        onchange={event => {
            const value = event.currentTarget.checked;
            checked = value;
            event.currentTarget.checked = checked;
            onchange?.(value);
        }}
    />
{:else}
    <Checkbox.Root
        class="ui-check"
        aria-label={hideLabel ? label : undefined}
        bind:checked
        bind:indeterminate
        {disabled}
        onCheckedChange={onchange}
        {onclick}
        data-pointer={pointerFocus || undefined}
        onpointerdown={() => pointerFocus = true}
        onkeydown={() => pointerFocus = false}
        onblur={() => pointerFocus = false}
    >
        <span class="ui-check-mark">
            {#if indeterminate || checked}
                <Icon name={indeterminate ? "dash" : "check"} size="var(--ui-icon-small)" />
            {/if}
        </span>
        {#if !hideLabel}{label}{/if}
    </Checkbox.Root>
{/if}


<script module lang="ts">
    export function nativeCheckbox(document: Document): HTMLInputElement {
        const input = document.createElement("input");
        input.className = "ui-check native-check";
        input.type = "checkbox";
        return input;
    }
</script>


<script lang="ts">
    import { Checkbox } from "bits-ui";
    import Icon from "../utils/Icon.svelte";
    import "./controls.css";

    type Props = {
        label: string;
        hideLabel?: boolean;
        native?: boolean;
        checked?: boolean;
        indeterminate?: boolean;
        disabled?: boolean;
        onclick?: (event: MouseEvent) => void;
        onchange?: (checked: boolean) => void;
    };

    let {
        label,
        hideLabel = false,
        native = false,
        checked = $bindable(false),
        indeterminate = $bindable(false),
        disabled = false,
        onclick,
        onchange
    }: Props = $props();
    let pointerFocus = $state(false);
</script>