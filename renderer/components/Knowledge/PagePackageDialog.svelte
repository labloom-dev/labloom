<Dialog
    title={title}
    wide
    locked={state?.kind === "preview" && state.pending}
    bind:open={() => !!state, value => {
        if (!value) dismiss();
    }}
>
    {#if state}
        <div class="package-body">
            {#if state.kind === "export"}
                <div class="package-row">
                    <span>{t("pagePackage.includeLinked")}</span>
                    <Select
                        label={t("pagePackage.includeLinked")}
                        value={String(state.input.depth)}
                        options={depthOptions}
                        onchange={value => void packageDepth(value === "all" ? value : value === "2" ? 2 : value === "1" ? 1 : 0)}
                    />
                </div>
                {#if state.range}
                    <div class="counts">{t("pagePackage.counts", {
                        pages: state.range.pages.length, attachments: state.range.attachments, size: size(state.range.size)
                    })}</div>
                {/if}
                {#each state.choices as page (page.id)}
                    <div class="package-row">
                        {#if page.selected || page.required}
                            <span>{page.title || t("dialog.untitled")}</span>
                        {:else}
                            <Checkbox
                                label={page.title || t("dialog.untitled")}
                                checked={!state.input.excluded.includes(page.id)}
                                disabled={state.pending}
                                onchange={checked => void packageIncluded(page.id, checked)}
                            />
                        {/if}
                        <span class="hint">{t(page.selected ? "pagePackage.selected" : "pagePackage.included")}</span>
                    </div>
                {/each}
                {#if state.pending}<div class="hint">{t("reader.loading")}</div>{/if}
                {#if state.error}<div class="package-error">{message(state.error)}</div>{/if}
            {:else if state.kind === "missing"}
                {#each state.files as file (file)}
                    <div class="package-row select-text">
                        <span>{file.name}</span>
                        <span>{file.pages.map(page => page.title || t("dialog.untitled")).join(t("dialog.join"))}</span>
                    </div>
                {/each}
                {#if state.error}<div class="package-error">{message(state.error)}</div>{/if}
            {:else if state.kind === "preview"}
                {@const preview = state.preview}
                <div class="select-text">{preview.name}</div>
                <div class="hint">{t("pagePackage.exportedAt", { date: secondsToSecond(preview.exportedAt, currentTimeZone()) })}</div>
                <div class="counts">{t("pagePackage.counts", {
                    pages: preview.pages.length, attachments: preview.attachments, size: size(preview.size)
                })}</div>
                <section>
                    <h3>{t("pagePackage.pages")}</h3>
                    {#each preview.pages as page (page.id)}<div>{page.title || t("dialog.untitled")}</div>{/each}
                </section>
                {#if preview.added.length}
                    <section>
                        <h3>{t("pagePackage.addedAttributes")}</h3>
                        {#each preview.added as attribute (attribute)}
                            <div>{attribute.original === attribute.name ? attribute.name : t("pagePackage.renamedAttribute", {
                                original: attribute.original, name: attribute.name
                            })}</div>
                        {/each}
                    </section>
                {/if}
                {#if preview.external.length}
                    <section>
                        <h3>{t("pagePackage.externalLinks")}</h3>
                        {#each preview.external as link (link)}<div>{link.name || t("dialog.untitled")}</div>{/each}
                    </section>
                {/if}
                {#if preview.reminders}<div>{t("pagePackage.disabledReminders", { count: preview.reminders })}</div>{/if}
            {:else if state.kind === "invalid"}
                {#each state.errors as error (error)}
                    <div class="package-error select-text">{message(error)}</div>
                    {#if error.diagnostic}<div class="hint select-text">{error.diagnostic}</div>{/if}
                {/each}
            {:else}
                {#each state.values as value (value)}
                    <div>{t("pagePackage.removedValue", { page: value.page || t("dialog.untitled"), attribute: value.attribute, target: value.target })}</div>
                {/each}
            {/if}
        </div>
        <div class="ui-dialog-actions">
            {#if state.kind === "export" || state.kind === "missing"}
                <Button onclick={dismiss}>{t("dialog.cancel")}</Button>
                <Button
                    variant="primary"
                    disabled={state.kind === "export" && (state.pending || !state.range?.pages.length)}
                    onclick={() => void exportPagePackage()}
                >{t(state.kind === "missing" ? "pagePackage.readingOnly" : "pagePackage.export")}</Button>
            {:else if state.kind === "preview"}
                <Button disabled={state.pending} onclick={dismiss}>{t("dialog.cancel")}</Button>
                <Button variant="primary" disabled={state.pending} onclick={() => void importPagePackage()}>{t("pagePackage.import")}</Button>
            {:else}
                <Button variant="primary" onclick={dismiss}>{t("dialog.close")}</Button>
            {/if}
        </div>
    {/if}
</Dialog>


<style>
    .package-body {
        display: grid;
        gap: var(--ui-space-4);
        max-height: 60vh;
        overflow: auto;
        overflow-wrap: anywhere;
    }
    .package-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--ui-space-4);
        min-width: 0;
    }
    .hint, .counts {
        color: var(--ui-text-secondary);
    }
    h3 {
        margin: 0 0 var(--ui-space-1);
        font-size: var(--ui-font-body);
    }
    .select-text {
        user-select: text;
    }
    .package-error {
        color: var(--ui-text-danger);
    }
</style>


<script lang="ts">
    import { secondsToSecond } from "../../../shared/content/time";
    import { formatSize } from "../../../shared/utils/formatSize";
    import { currentLanguage, message, t } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import Checkbox from "../base/Checkbox.svelte";
    import Dialog from "../base/Dialog.svelte";
    import Select from "../base/Select.svelte";
    import { currentTimeZone } from "../layout/preferences.svelte";
    import { perform } from "./feedback.svelte";
    import { closePagePackage, exportPagePackage, importPagePackage, packageDepth, packageIncluded, pagePackageDialog } from "./pagePackage.svelte";

    const state = $derived(pagePackageDialog());
    const title = $derived(t(state?.kind === "export" ? "command.exportPagePackage" : state?.kind === "missing" ? "pagePackage.missingAttachments" :
        state?.kind === "invalid" ? "pagePackage.invalid" : state?.kind === "removed" ? "pagePackage.removedValues" : "command.importPagePackage"));
    const depthOptions = $derived([
        { value: "0", label: t("pagePackage.noLinked") },
        { value: "1", label: t("pagePackage.oneLevel") },
        { value: "2", label: t("pagePackage.twoLevels") },
        { value: "all", label: t("pagePackage.allLevels") }
    ]);
    function size(value: number): string {
        return formatSize(value, currentLanguage());
    }
    function dismiss(): void {
        void perform(closePagePackage);
    }
</script>