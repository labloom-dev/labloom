<Popover
    label={commandLabel("showOperations")}
    side="right"
    align="end"
    bind:open={() => shell.operationsOpen, value => shell.operationsOpen = value}
    contentProps={{ class: "operations-popup" }}
>
    {#snippet trigger({ props })}
        <IconButton
            {...props}
            class="operations-toggle"
            icon={commandIcons.showOperations}
            size="var(--ui-icon-activity)"
            label={commandLabel("showOperations")}
            badge={active}
            pressed={shell.operationsOpen}
        />
    {/snippet}
    {#if shell.operationsOpen}<OperationList onopen={openOperationPage} />{/if}
</Popover>


<style>
    :global(.operations-popup.ui-popover) {
        width: min(30em, var(--bits-popover-content-available-width, calc(100vw - 2 * var(--ui-space-3))));
        max-height: var(--bits-popover-content-available-height);
        padding: 0;
        overflow: auto;
    }
</style>


<script lang="ts">
    import { commandIcons } from "../utils/commandIcons";
    import { commandLabel } from "../../i18n.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Popover from "../base/Popover.svelte";
    import { openPage } from "./navigation";
    import OperationList from "./OperationList.svelte";
    import { activeOperation, operations } from "./operations.svelte";
    import { shell } from "./shell.svelte";
    const active = $derived([...operations.local, ...operations.remote].filter(activeOperation).length);
    function openOperationPage(id: string): void {
        shell.operationsOpen = false;
        openPage(id);
    }
</script>