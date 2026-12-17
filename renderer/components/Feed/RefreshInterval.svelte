<div class="interval">
    <Input
        label={t("feed.interval")}
        {disabled}
        value={text}
        invalid={invalid}
        oninput={value => {
            draft = value;
            oninput?.(parse(value));
        }}
        inputProps={{ inputmode: "numeric", onblur: apply, onkeydown: event => {
            if (event.key === "Enter" && !event.isComposing && !oninput) {
                event.preventDefault();
                apply();
            }
        } }}
    />
    <span>{t("feed.minutesUnit")}</span>
    <Menu items={presets}>
        {#snippet trigger({ props })}
            <IconButton {...props} icon="chevron-down" label={t("feed.presets")} {disabled} />
        {/snippet}
    </Menu>
</div>
{#if invalid}<div class="interval-error">{t("failure.feed-invalid-interval")}</div>{/if}


<style>
    .interval {
        display: flex;
        align-items: center;
        gap: var(--ui-space-2);
        min-width: 0;
    }
    .interval > span {
        flex: none;
    }
    .interval-error {
        font-size: var(--ui-font-small);
        color: var(--ui-danger);
    }
</style>


<script lang="ts">
    import { definitions } from "../../../shared/settings/definitions";
    import { t } from "../../i18n.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Input from "../base/Input.svelte";
    import Menu from "../base/Menu.svelte";
    import { intervalLabel } from "./labels";

    type Props = { minutes: number; disabled?: boolean; oninput?: (value: number) => void; onchange?: (value: number) => void };
    let { minutes, disabled, oninput, onchange }: Props = $props();
    const definition = definitions.feed.intervalMinutes;
    let draft = $state<string | null>(null);
    const text = $derived(draft ?? String(minutes));
    const invalid = $derived(!definition.valid(parse(text)));
    const presets = $derived(definition.options.map(value => ({
        label: intervalLabel(value), checked: value === minutes, onselect: () => {
            draft = null;
            oninput?.(value);
            onchange?.(value);
        }
    })));
    function parse(value: string): number {
        return /^\d+$/.test(value.trim()) ? Number(value) : NaN;
    }
    function apply(): void {
        if (invalid || draft === null) return;
        const value = parse(text);
        draft = null;
        if (value !== minutes) onchange?.(value);
    }
</script>