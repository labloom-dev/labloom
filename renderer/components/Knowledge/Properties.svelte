{#if page.kind === "feed"}<SourceDialog bind:this={sourceDialog} />{/if}
<section class="properties">
    {#if page.kind === "annotation"}
        <div class="property"><span class="property-label">{t("property.sourcePaper")}</span>
            <div class="value">
                {#if paper}
                    <TextButton
                        text={paper.title || t("shell.untitled")}
                        suffix={paper.recycled ? t("editor.recycledSuffix") : ""}
                        onclick={() => services.open(paper!.id)}
                    />
                {:else if paper === null}
                    {t("property.sourcePaperDeleted")}
                {/if}
            </div>
        </div>
    {/if}
    {#if paperTitle}
        <section class="paper-section">
            <h3>{t("reader.commonInformation")}</h3>
            {@render propertyRows(visible.filter(item => paperBasics.includes(item.id)))}
        </section>
        {#if paperFiles}{@render paperFiles()}{/if}
        <section class="paper-section">
            <h3>{t("reader.publicationInformation")}</h3>
            {@render propertyRows(visible.filter(item => publicationFields.includes(item.id)))}
        </section>
        <section class="paper-section">
            <h3>{t("reader.otherProperties")}</h3>
            {@render propertyRows(visible.filter(item => !paperBasics.includes(item.id) && !publicationFields.includes(item.id)))}
            {@render propertyPicker()}
        </section>
    {:else}
        {@render propertyRows(visible)}
        {@render propertyPicker()}
    {/if}
    {#if error}<div data-paragraph role="alert">{message(error)}</div>{/if}
    {#if page.attributes.deleted}
        {#key page.id}<RelatedPages rootId={page.id} />{/key}
    {/if}
</section>

{#snippet propertyRows(rows: AttributeDefinition[])}
    {#each rows as definition (definition.id)}
        {@const label = propertyName(definition)}
        {@const repeatable = page.kind === "editable" && !isBuiltin(definition.id) && isRepeatPrecision(definition.type)}
        {@const active = rule?.field === definition.id}
        {@const seriesDate = !!ownRule && !isBuiltin(definition.id) && isTimeType(definition.type)}
        <div class="property" data-search-property={definition.id}>
            <Tooltip text={label} canOpen={element => element.scrollWidth > element.clientWidth}>
                {#snippet trigger({ props })}<span {...props} class="property-label">{label}</span>{/snippet}
            </Tooltip>
            <div class="value" class:repeatable-date={repeatable && !seriesDate && !locked}>
                <div class="value-input">{#if isFeedSetting(definition.id)}
                    <TextButton
                        text={propertyText(definition, page.attributes[definition.id], currentTimeZone()) || label}
                        disabled={locked}
                        onclick={() => void sourceDialog?.editSetting(page.id, definition.id)}
                    />
                {:else if definition.id === "tags"}<TagInput {definition} value={page.attributes.tags} disabled={locked} onchange={value => onattr("tags", value)} />
                {:else}<AttributeInput
                    {definition}
                    {session}
                    value={page.attributes[definition.id]}
                    disabled={locked || seriesDate}
                    onchange={value => onattr(definition.id, value)}
                />{/if}</div>
                {#if isTimeType(definition.type)}<TimerMenu pageId={page.id} {definition} disabled={locked} />{/if}
                {#if repeatable}
                    <RepeatMenu
                        pageId={page.id}
                        {definition}
                        source={session?.source ?? { kind: "page", id: page.id }}
                        {active}

                        disabled={locked || !window.api || relatedLoading || (!!rule && (!active || !!related?.deleted)) ||
                            !ownRule && typeof page.attributes[definition.id] !== "number"}
                    />
                {/if}
                {#if !definition.readonly && !isFeedSetting(definition.id) && (!seriesDate || !active)}
                    <div class="property-actions">
                        {#if !seriesDate && nullable(definition.type) && definition.type !== "file" && definition.type !== "files"}
                            <IconButton
                                icon="close"
                                label={t("property.clear", { name: label })}
                                disabled={locked}
                                onclick={() => onattr(definition.id, emptyValue(definition.type))}
                            />
                        {/if}
                        {#if !isBuiltin(definition.id)}
                            <IconButton
                                icon="dash"
                                label={t("property.remove", { name: label })}
                                disabled={locked}
                                onclick={() => ondetach(definition.id)}
                            />
                        {/if}
                    </div>
                {/if}
            </div>
        </div>
        {#if definition.id === "paper_type" && paperTitle}{@render paperTitle()}{/if}
    {/each}
{/snippet}

{#snippet propertyPicker()}
    <Popover
        label={t("property.add")}
        bind:open={() => adding, toggle}
        contentProps={{ class: "property-picker", onOpenAutoFocus: event => {
            event.preventDefault();
            void tick().then(() => input?.focus());
        } }}
    >
        {#snippet trigger({ props })}
            <Button {...props} variant="text" icon="add" disabled={locked}>{t("property.add")}</Button>
        {/snippet}
        <SearchList
            bind:query
            bind:input
            bind:selected
            {options}
            label={name || t("property.search")}
            onchoose={index => options[index]?.run()}
            onback={name ? () => {
                query = name;
                name = "";
                selected = 0;
            } : undefined}
        />
    </Popover>
{/snippet}


<style>
    .properties {
        padding: var(--ui-space-4);
        color: var(--ui-text);
        background: var(--ui-surface-window);
        font-size: var(--ui-font-small);
    }
    .properties > :global(section + section) {
        margin-block-start: var(--ui-space-5);
    }
    .paper-section h3 {
        margin: 0 0 var(--ui-space-2);
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
    }
    .property {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
        align-items: center;
        min-height: var(--ui-row-height);
        padding-block: var(--ui-space-1);
        gap: var(--ui-space-3);
        border-bottom: var(--ui-stroke) solid var(--ui-divider);
    }
    .property-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        color: var(--ui-text-secondary);
    }
    .value, .property-actions {
        display: flex;
        align-items: center;
        min-width: 0;
    }
    .value > :global(.ui-icon-button) {
        flex-shrink: 0;
    }
    .repeatable-date {
        flex-wrap: wrap;
    }
    .repeatable-date .value-input {
        min-width: var(--ui-button-height);
    }
    .repeatable-date .property-actions {
        flex: none;
        margin-inline-start: auto;
    }
    .value-input {
        flex: 1;
        min-width: 0;
    }
    .property-actions {
        width: 0;
        overflow: hidden;
        opacity: 0;
        pointer-events: none;
    }
    .property:is(:hover, :focus-within) .property-actions {
        width: auto;
        overflow: visible;
        opacity: 1;
        pointer-events: auto;
    }
    .property-actions :global(.ui-icon-button) {
        width: var(--ui-icon-large);
    }
    :global(.ui-popover.property-picker) {
        padding: 0;
        width: min(var(--ui-properties-width), calc(100vw - var(--ui-space-5)));
    }
    :where([data-paragraph]) {
        color: var(--ui-danger);
    }
</style>


<script lang="ts">
    import { tick, type Snippet } from "svelte";
    import { bibliographyFields } from "../../../shared/papers/bibliography";
    import { t, failure, message, type ErrorValue } from "../../i18n.svelte";
    import { isRepeatPrecision, type RepeatRule } from "../../../shared/content/repeat";
    import { isTimeType } from "../../../shared/content/time";
    import { isBuiltin } from "../../../shared/attrs/builtins";
    import { defaultMetadata, defaultValue, emptyValue, nullable } from "../../../shared/attrs/values";
    import { attributeTypes, type AttributeType, type AttributeDefinition, type AttributeValue } from "../../../shared/types/attributes";
    import { type PageRecord, type Backlink } from "../../../shared/types/content";
    import { type AnnotationPaper } from "../../../shared/types/papers";
    import { type PageSession } from "./pageSession.svelte";
    import { propertyControls } from "./propertyControls";
    import { recoveryState } from "../layout/recoveryState.svelte";
    import { propertyName, propertyText } from "./attributeLabels";
    import { currentTimeZone } from "../layout/preferences.svelte";
    import { isFeedSetting } from "../../../shared/types/feed";
    import SourceDialog from "../Feed/SourceDialog.svelte";
    import Popover from "../base/Popover.svelte";
    import Button from "../base/Button.svelte";
    import RelatedPages from "./RelatedPages.svelte";
    import TextButton from "../base/TextButton.svelte";
    import Tooltip from "../base/Tooltip.svelte";
    import IconButton from "../base/IconButton.svelte";
    import SearchList from "../globalSearch/SearchList.svelte";
    import AttributeInput from "./AttributeInput.svelte";
    import TagInput from "./TagInput.svelte";
    import TimerMenu from "./TimerMenu.svelte";
    import RepeatMenu from "./RepeatMenu.svelte";

    type Props = {
        page: PageRecord;
        definitions: AttributeDefinition[];
        sourcePaper?: Backlink;
        annotationSource?: { current?: AnnotationPaper };
        session?: PageSession;
        disabled?: boolean;
        exclude?: readonly string[];
        paperTitle?: Snippet;
        paperFiles?: Snippet;
        onattr: (id: string, value: AttributeValue) => void;
        ondetach: (id: string) => void;
    };

    let {
        page,
        definitions,
        sourcePaper,
        annotationSource,
        session,
        disabled = false,
        exclude = [],
        paperTitle,
        paperFiles,
        onattr,
        ondetach
    }: Props = $props();
    const services = propertyControls();
    let sourceDialog = $state<SourceDialog>();
    const locked = $derived(disabled || !!page.attributes.deleted || !!recoveryState.current);
    const annotationId = $derived(page.kind === "annotation" ? page.id : "");
    let original = $state.raw<AnnotationPaper["paper"]>();
    const paper = $derived(annotationSource ? annotationSource.current?.paper : original === undefined && sourcePaper
        ? { id: sourcePaper.sourceId, title: sourcePaper.title, recycled: sourcePaper.deleted } : original);
    $effect(() => {
        const id = annotationId;
        original = undefined;
        if (!id || annotationSource) return;
        let active = true;
        let version = 0;
        function read(): void {
            const request = ++version;
            void window.api.papers.annotationPaper(id).then(result => {
                if (active && request === version) original = result?.paper ?? null;
            }).catch(problem => {
                if (active && request === version) error = failure(problem);
            });
        }
        read();
        const stop = window.api.pages.onChanged(change => {
            const owner = paper?.id;
            if (owner && change.purged?.includes(owner)) {
                version++;
                original = null;
            }
            else if (owner && (change.titlePages?.includes(owner) || change.recycledPages?.includes(owner))
                || change.highlightPages?.some(id => (!owner || id === owner) && change.pages.includes(id))) read();
        });
        return () => {
            active = false;
            stop();
        };
    });
    const ownRule = $derived(page.attributes.repeat_rule as RepeatRule | null | undefined);
    const relatedId = $derived(typeof page.attributes.repeat_series === "string" ? page.attributes.repeat_series : undefined);
    let related = $state.raw<{ id: string; rule: RepeatRule | null; deleted: boolean }>();
    let relatedLoading = $state(false);
    const rule = $derived(ownRule ?? (related?.id === relatedId ? related?.rule : undefined));
    $effect(() => {
        const id = relatedId;
        related = undefined;
        relatedLoading = !!id && !!window.api;
        if (!id || !window.api) return;
        let request = 0;
        function read(): void {
            const version = ++request;
            void window.api.pages.readObjects(id!, [id!]).then(({ page }) => {
                if (version !== request) return;
                related = page && Object.hasOwn(page.attributes, "deleted")
                    ? { id: id!, rule: page.attributes.repeat_rule as RepeatRule | null, deleted: !!page.attributes.deleted } : undefined;
            }).catch(problem => {
                if (version === request) error = failure(problem);
            })
                .finally(() => {
                    if (version === request) relatedLoading = false;
                });
        }
        read();
        const stop = window.api.pages.onChanged(change => {
            if (change.pages.includes(id)) read();
        });
        return () => {
            request++;
            stop();
        };
    });
    const paperBasics = ["paper_type", "paper_authors", "paper_doi", "paper_url"];
    const publicationFields = ["paper_venue", "paper_year", "paper_volume", "paper_issue", "paper_pages", "paper_publisher"];
    const visible = $derived(definitions.filter(item => Object.hasOwn(page.attributes, item.id) &&
        !item.hidden && item.id !== "deleted" && !exclude.includes(item.id) &&
        (item.id !== "repeat_rule" || !!ownRule) && (item.id !== "repeat_series" || !!related))
        .sort((a, b) => propertyOrder(a.id) - propertyOrder(b.id)));
    function propertyOrder(id: string): number {
        if (paperTitle) {
            const index = bibliographyFields.findIndex(field => field === id);
            if (index !== -1) return index - bibliographyFields.length;
        }
        return Number(id === "created_at" || id === "modified_at");
    }
    let adding = $state(false);
    let query = $state("");
    let name = $state("");
    let selected = $state(0);
    let error = $state<ErrorValue>("");
    let input = $state<HTMLInputElement>();
    type Option = { id: string; title: string; run: () => void };
    const options = $derived.by(() => {
        const needle = query.trim().toLocaleLowerCase();
        if (name) return attributeTypes.filter(type => type !== "recurrence" && type !== "repeat-rule").map(type => ({
            id: type, title: t(`attributeType.${type}`), run: () => void create(type)
        })).filter(row => row.title.toLocaleLowerCase().includes(needle));
        const rows: Option[] = definitions.filter(item => !isBuiltin(item.id) && !Object.hasOwn(page.attributes, item.id) && propertyName(item).toLocaleLowerCase().includes(needle))
            .map(item => ({ id: item.id, title: propertyName(item), run: () => attach(item) }));
        if (needle && !definitions.some(item => propertyName(item) === query.trim())) rows.push({ id: "create", title: t("property.create", { name: query.trim() }), run: () => {
            name = query.trim();
            query = "";
            selected = 0;
            input?.focus();
        } });
        rows.push({ id: "manage", title: t("property.manage"), run: () => {
            adding = false;
            services.manage();
        } });
        return rows;
    });
    function toggle(value: boolean): void {
        adding = value;
        if (value) {
            query = "";
            name = "";
            selected = 0;
        }
    }
    function attach(item: AttributeDefinition): void {
        onattr(item.id, defaultValue(item.type));
        adding = false;
    }
    async function create(type: AttributeType): Promise<void> {
        const definition: AttributeDefinition = { id: `custom:${crypto.randomUUID()}`, type, name, metadata: defaultMetadata(type) };
        try {
            if (await services.saveDefinition(definition)) attach(definition);
        }
        catch (problem) {
            error = failure(problem);
        }
    }
</script>