<Popover label={t("savedView.choose")} bind:open>
    {#snippet trigger({ props })}
        <span class="view-trigger" {@attach rememberButton}>
            <Button {...props} class="view-picker" icon="layout">
                <span class="view-name">{t("savedView.caption", { name: views.active?.name ?? t("savedView.all") })}</span>
                <Icon name="chevron-down" size="var(--ui-icon-small)" />
            </Button>
        </span>
    {/snippet}
    <div class="choices">
        {#each choices as item (item.id)}
            <ListRow
                title={item.name}
                selected={item.id === (views.active?.id ?? null)}
                buttonProps={{ onauxclick: event => choose(event, item.id) }}
                onclick={event => choose(event, item.id)}
            />
        {/each}
    </div>
    <div class="actions">
        {#if views.active}
            <ListRow
                title={t("savedView.rename")}
                icon={actionIcons.rename}
                onclick={() => nameAction("rename", views.active?.name ?? "", views.rename)}
            />
            <ListRow title={t("savedView.copy")} icon={actionIcons.duplicate} onclick={() => nameAction("copy", "", views.copy)} />
            <ListRow title={t("savedView.temporary")} icon={actionIcons.detach} onclick={() => run(views.temporary)} />
            <ListRow
                title={t(views.active.pinned ? "savedView.unpin" : "savedView.pin")}
                icon={views.active.pinned ? actionIcons.unpin : actionIcons.pin}
                onclick={() => run(() => void perform(views.pin))}
            />
            <ListRow title={t("savedView.delete")} icon={actionIcons.remove} onclick={remove} />
        {:else}
            <ListRow title={t("savedView.save")} icon={actionIcons.save} onclick={() => nameAction("save", "", views.save)} />
        {/if}
    </div>
</Popover>

<SavedViewDialogs bind:nameRequest bind:deleteRequest restoreFocus={() => button?.querySelector("button")} />


<style>
    .view-name {
        max-width: var(--ui-editor-preview-width);
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }
    .choices {
        max-height: 40vh;
        overflow: auto;
    }
    .actions {
        border-top: var(--ui-stroke) solid var(--ui-divider);
    }
</style>


<script module lang="ts">
    import { type SavedView, type TableViewType } from "../../../shared/workspace/table";

    export type TableViewActions = {
        source: TableViewType;
        items: SavedView[];
        active?: SavedView;
        select: (id: SavedView["id"] | null, newTab: boolean) => void;
        save: (name: string) => Promise<void>;
        rename: (name: string) => Promise<void>;
        copy: (name: string) => Promise<void>;
        temporary: () => void;
        pin: () => Promise<void>;
        remove: () => Promise<void>;
    };
</script>


<script lang="ts">
    import { actionIcons } from "../utils/commandIcons";
    import { primaryModifier } from "../../keys";
    import { t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import ListRow from "../base/ListRow.svelte";
    import Popover from "../base/Popover.svelte";
    import Icon from "../utils/Icon.svelte";
    import { perform } from "./feedback.svelte";
    import SavedViewDialogs, { type DeleteRequest, type NameRequest } from "./SavedViewDialogs.svelte";

    let { views }: { views: TableViewActions } = $props();
    let open = $state(false);
    let button: HTMLElement | null = null;
    let nameRequest = $state.raw<NameRequest | null>(null);
    let deleteRequest = $state.raw<DeleteRequest | null>(null);
    const choices = $derived([{ id: null, name: t("savedView.all") }, ...views.items.filter(item => item.source === views.source)]);

    function rememberButton(element: HTMLElement): void {
        button = element;
    }

    function choose(event: MouseEvent, id: SavedView["id"] | null): void {
        if (event.button !== 0 && event.button !== 1) return;
        if (event.button === 1) event.preventDefault();
        run(() => views.select(id, event.button === 1 || primaryModifier(event)));
    }

    function run(action: () => void): void {
        open = false;
        action();
    }

    function nameAction(kind: NameRequest["kind"], name: string, action: NameRequest["run"]): void {
        run(() => nameRequest = { kind, name, run: action });
    }

    function remove(): void {
        const active = views.active;
        if (active) run(() => deleteRequest = { name: active.name, run: views.remove });
    }
</script>