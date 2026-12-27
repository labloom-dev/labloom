{#snippet editCell(entry: TablePage, id: string, contents: import("svelte").Snippet)}
    {#if editing?.entry.key === entry.key && editing.column === id}
        {@const sequence = editing.sequence}
        {#key sequence}
            <TableCellEditor
                label={label(id)}
                definition={id === "title" ? undefined : defs.get(id)}
                value={editing.value}
                {contents}
                onchange={editValue}
                onstage={ids => stageFiles(sequence, ids)}
                onfinish={(save, focus, step) => void finishEdit(save, focus, step)}
            />
        {/key}
    {:else}
        {@render contents()}
    {/if}
{/snippet}

<section class="library" data-table-view={preset} data-history-page={user?.pageId} bind:this={root}>
    <TableToolbar
        {views}
        query={trash ? undefined : query}
        {sort}
        bind:keyword
        bind:filterOpen={() => filterOpen, open => {
            filterOpen = open;
            if (!open) {
                focusFilter = undefined;
                focusAdd = false;
            }
        }}
        busy={busy || !!user && resultsPending}
        {readonly}
        addConditionFocus={focusAdd ? addConditionId : undefined}
        pending={resultsPending}
        empty={resultsPending || !layout.ids.size && !applied.trim()}
        oncreate={trash || readonly ? undefined : newRow}
        onimport={canImport ? () => importPDF() : undefined}
        onpackage={preset === "library" ? () => void operate(openPagePackage) : undefined}
        onidentifier={canImport ? addByIdentifier : undefined}
        onbibtex={canImport ? addBibTeX : undefined}
        onempty={trash ? () => remove(true) : undefined}
    >
        {#snippet head()}
            {#if user}
                {#if naming}
                    <Input
                        label={t("viewBlock.name")}
                        placeholder={t(board ? "viewBlock.board" : "viewBlock.table")}
                        value={user.block.name ?? ""}
                        inputProps={{ "data-view-name": "", onblur: () => naming = false, onkeydown: event => {
                            if (isComposingKey(event)) return;
                            if (event.key === "Enter") event.currentTarget.blur();
                            if (event.key === "Escape") {
                                event.preventDefault();
                                event.stopPropagation();
                                naming = false;
                                focusView();
                            }
                        } }}
                        onchange={name => updateBlock({ name: name.trim() || undefined })}
                    />
                {:else}
                    <span class="view-name" class:unnamed={!user.block.name}>{title}</span>
                    <IconButton
                        icon={actionIcons.rename}
                        label={t("viewBlock.name")}
                        disabled={readonly}
                        onclick={() => {
                            naming = true;
                            void tick().then(() => root.querySelector<HTMLInputElement>("[data-view-name]")?.focus());
                        }}
                        onkeydown={guardButton}
                    />
                {/if}
            {/if}
        {/snippet}
        {#snippet tail()}
            {#if user}
                {#if user.onexpand}
                    <IconButton
                        icon={actionIcons.openExternal}
                        label={t("viewBlock.openTab")}
                        onkeydown={guardButton}
                        onclick={user.onexpand}
                    />
                {/if}
                <Menu
                    items={[
                        ...readonly ? [] : viewBlockTypeItems(board ? "board" : "table", switchType),
                        ...readonly || !board ? [] : [{ label: t("viewBlock.cardProperties"), icon: actionIcons.cardProperties, onselect: () => propertiesOpen = true }],
                        { label: t("editor.properties"), icon: commandIcons.toggleProperties, checked: props.params.showProperties !== false,
                            onselect: () => user?.onparams({ ...user.params, showProperties: user.params.showProperties === false }) },
                        ...readonly ? [] : [{ label: t("editor.delete"), icon: actionIcons.remove, onselect: user.onremove }]
                    ]}
                >
                    {#snippet trigger({ props })}
                        <IconButton {...props} icon="ellipsis" data-view-options label={t("shell.more")} onkeydown={guardButton} />
                    {/snippet}
                </Menu>
            {/if}
        {/snippet}
        {#snippet filters()}
            <TableFilters
                conditions={query.conditions}
                {choices}
                definitions={defs}
                {label}
                {names}
                {zone}
                {addConditionId}
                focus={focusFilter}
                currentPage={!!user}
                onchange={changeConditions}
            />
        {/snippet}
        {#snippet sorts()}<TableSorts {sort} {choices} {label} onchange={changeSort} />{/snippet}
        {#snippet groups()}
            <TableGrouping
                {group}
                {choices}
                definitions={defs}
                {label}
                required={board}
                onchange={group => changeQuery({ ...query, group })}
            />
        {/snippet}
    </TableToolbar>
    {#if board && !readonly}
        <TableColumns
            cardProperties
            bind:open={propertiesOpen}
            anchor={() => root.querySelector("[data-view-options]")}
            {columns}
            choices={choices.filter(id => id !== "title")}
            {label}
            onchange={changeCardProperties}
        />
    {/if}
    <div class="library-body" bind:clientWidth={bodyWidth}>
        <div class="library-content">
            <ViewConditions
                conditions={query.conditions}
                definitions={defs}
                {label}
                {zone}
                {names}
                {readonly}
                {invalidConditions}
                total={layout.ids.size}
                onchange={changeConditions}
                onfocus={index => {
                    focusFilter = { index };
                    filterOpen = true;
                }}
            />
            {#each viewWarnings as warning (warning.key)}
                <div class="view-warning">{t(warning.message, { view: warning.view, field: warning.field })}</div>
            {/each}
            {#if configError}<div class="error">{message(configError)}</div>{/if}
            {#if error}
                <div class="error" role="alert">{message(error)} <Button onclick={() => subscriptions?.refresh()}>{t("dialog.retry")}</Button></div>
            {/if}
            {#if board}
                <BoardGrid
                    bind:this={boardGrid}
                    {layout}
                    {rows}
                    {columns}
                    bind:selected={() => displayedSelection, next => selected = next}
                    pending={resultsPending}
                    {title}
                    {groupLabel}
                    {cell}
                    onrange={range}
                    ongroup={toggleGroup}
                    {actions}
                    onopen={open}
                    ondelete={() => remove()}
                    onedit={readonly ? undefined : beginEdit}
                    editor={editCell}
                    {canDrag}
                    onmove={moveCards}
                    onposition={user?.onlocation ? queuePosition : undefined}
                    collapsible={!!group && !readonly}
                />
            {:else}
                <TableGrid
                    bind:this={grid}
                    {layout}
                    {rows}
                    {columns}
                    {choices}
                    {sort}
                    bind:selected={() => displayedSelection, next => selected = next}
                    pending={resultsPending}
                    {label}
                    {cell}
                    {title}
                    {groupLabel}
                    {readonly}
                    commitWidth={!!user}
                    onsort={sortBy}
                    oncolumns={columns => changeLayout({ columns })}
                    onreset={() => changeLayout({ columns: defaultColumns(tablePreset) })}
                    onrange={range}
                    onposition={user?.onlocation ? queuePosition : undefined}
                    ongroup={toggleGroup}
                    onfiles={canImport && !busy ? importPDF : undefined}
                    {actions}
                    paperActions={trash || user ? undefined : paperActions}
                    onopen={open}
                    ondelete={() => remove()}
                    onedit={trash || readonly ? undefined : beginEdit}
                    editor={editCell}
                />
            {/if}
        </div>
        {#if props.params.showProperties !== false}
            <Resizer
                direction="vertical"
                label={t("library.panelWidth")}
                origin={bodyWidth - paneWidth}
                min={bodyWidth * .2}
                max={bodyWidth * .85}
                changeCB={width => changeLayout({ infoWidth: Math.max(1, Math.round(bodyWidth - width)) })}
            />
            <aside style:width={paneWidth + "px"} aria-label={t("editor.properties")}>
                {#if displayedSelection.size > 1}
                    <div data-paragraph>{t("library.selected", { count: displayedSelection.size })}</div>
                {:else if detail && detail === single}
                    {#key detail}<PageInformation {tabId} pageId={detail} source={user?.source} readonly={trash || readonly} />{/key}
                {/if}
            </aside>
        {/if}
    </div>
</section>
<SourceDialog bind:this={sourceDialog} />


<style>
    .view-name {
        max-width: var(--ui-tab-max-width);
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .library {
        height: 100%;
        min-height: 0;
        display: flex;
        flex-direction: column;
        color: var(--ui-text);
        background: var(--ui-surface-window);
        font-family: var(--ui-font-family);
    }
    .unnamed {
        color: var(--ui-text-secondary);
    }
    .error {
        display: flex;
        align-items: center;
        gap: var(--ui-space-2);
        padding-inline: var(--ui-space-3);
        min-height: var(--ui-row-height);
        font-size: var(--ui-font-small);
        color: var(--ui-danger);
    }
    aside {
        background: var(--ui-surface-window);
        border-inline-start: var(--ui-stroke) solid var(--ui-divider);
        flex: none;
        overflow: auto;
        min-width: 0;
    }
    aside > :where([data-paragraph]) {
        padding: var(--ui-space-3);
        color: var(--ui-text-secondary);
        font-size: var(--ui-font-small);
    }
    .view-warning {
        padding: var(--ui-space-2);
        color: var(--ui-text-secondary);
    }
    .library-body {
        --ui-sash-line: transparent;
        flex: 1;
        display: flex;
        min-width: 0;
        min-height: 0;
    }
    .library-content {
        flex: 1;
        display: flex;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
        background: var(--ui-surface-window);
    }
</style>


<script module lang="ts">
    import { tabState } from "../Tab/state.svelte";
    import { type Tab } from "../Tab/defs";
    import { type TablePosition } from "./tableRows";

    type Location = {
        selected: ReadonlySet<string>;
        keyword: string;
        top?: TablePosition;
        boardPosition?: BoardPosition;
    };
    // Splitting/moving a group remounts its components, but keeps its tab objects.
    const locations = new WeakMap<Tab, Location>();
    function tabLocation(tabId: string): Location {
        const tab = tabState.groups.flatMap(group => group.tabs).find(tab => tab.id === tabId);
        const saved = tab && locations.get(tab);
        if (saved) return saved;
        const fresh: Location = { selected: new Set(), keyword: "" };
        if (tab) locations.set(tab, fresh);
        return fresh;
    }
</script>


<script lang="ts">
    import { actionIcons, commandIcons } from "../utils/commandIcons";
    import { onMount, tick, untrack } from "svelte";
    import { SvelteMap, SvelteSet } from "svelte/reactivity";
    import { libraryText } from "../../../shared/attrs/format";
    import { builtinAttrsByPageKind, isBuiltin } from "../../../shared/attrs/builtins";
    import { defaultValue } from "../../../shared/attrs/values";
    import { isComposingKey } from "../../../shared/content/commands";
    import { isTimeType, nowSeconds, secondsPerDay, secondsToDay, secondsToMonth, secondsToYear } from "../../../shared/content/time";
    import { type AttributeDefinition, type AttributeValue } from "../../../shared/types/attributes";
    import { pageKinds, type PageSummary, type KnowledgeChange } from "../../../shared/types/content";
    import { groupGranularity, repairFilterPages, repairViewQuery, resolveCurrentPage, type GroupValue, type ViewCondition, type ViewQuery, type ViewSort } from "../../../shared/workspace/query";
    import { allowedPageKinds, columnField, defaultColumns, defaultTable, fieldColumn, invalidViewFilters, repairTableFields, repairTrashFields,
        tableBatchSize, type SavedView, type TableParams, type ViewResult } from "../../../shared/workspace/table";
    import { viewCreation } from "../../../shared/workspace/queryCreate";
    import { switchBlockView, type BlockView, type BoardMove } from "../../../shared/workspace/viewBlock";
    import { type BoardPosition, type ViewBlockLocation } from "../../../shared/workspace/View";
    import { type HistorySource } from "../../../shared/history/ipc";
    import { currentLanguage, failure, message, t, type ErrorValue } from "../../i18n.svelte";
    import Button from "../base/Button.svelte";
    import IconButton from "../base/IconButton.svelte";
    import Input from "../base/Input.svelte";
    import Menu from "../base/Menu.svelte";
    import { hasOpenLayer } from "../base/topLayer";
    import { registerEditing } from "../layout/commands";
    import { openPage } from "../layout/navigation";
    import { currentTimeZone, currentWeekStart } from "../layout/preferences.svelte";
    import { settleTab } from "../Tab/activity.svelte";
    import { type ViewProps } from "../Tab/views";
    import { copyData } from "../copyData";
    import { propertyName } from "./attributeLabels";
    import { isFeedSetting } from "../../../shared/types/feed";
    import SourceDialog from "../Feed/SourceDialog.svelte";
    import { pageMenu } from "./pageMenu";
    import { registerPageView } from "./pageVisits";
    import { write } from "./pageSessions";
    import { confirmed } from "./confirmation.svelte";
    import { purgePages } from "./purge";
    import Resizer from "../utils/Resizer.svelte";
    import PageInformation from "./PageInformation.svelte";
    import TableGrid from "./TableGrid.svelte";
    import BoardGrid from "./BoardGrid.svelte";
    import TableColumns from "./TableColumns.svelte";
    import { registerViewMenu } from "../Tab/viewMenu";
    import { bibliographyActions, registerPaperScope } from "./paperExport";
    import { type PaperExportScope } from "../../../shared/papers/import";
    import { refreshBibliography } from "./paperRefresh";
    import { importIdentifiers } from "./identifierImport";
    import { importBibTeX, importedPages, importPaperFiles } from "./libraryImport.svelte";
    import TableToolbar from "./TableToolbar.svelte";
    import { openPagePackage, supportsPagePackage } from "./pagePackage.svelte";
    import { type TableViewActions } from "./SavedViewMenu.svelte";
    import { copySavedView, createSavedView, openSavedView, pinSavedView, removeSavedView, renameSavedView, savedView,
        savedViews, updateSavedView } from "./savedViews.svelte";
    import { patchSavedView, viewParameters, type SavedViewPatch } from "./savedViewConfig";
    import TableFilters from "./TableFilters.svelte";
    import TableSorts from "./TableSorts.svelte";
    import TableGrouping from "./TableGrouping.svelte";
    import TableCellEditor from "./TableCellEditor.svelte";
    import ViewConditions from "./ViewConditions.svelte";
    import { viewBlockTypeItems } from "./viewBlockState";
    import { tableRows, type RetainedRow, type TablePage } from "./tableRows";

    type UserProps = {
        tabId: string;
        viewType: "user";
        pageId: string;
        blockId: string;
        block: BlockView;
        source: HistorySource;
        readonly?: boolean;
        params: Pick<TableParams, "infoWidth" | "showProperties">;
        onparams: (params: UserProps["params"]) => void;
        onsettings: (view: BlockView) => void;
        onundo: (direction: "undo" | "redo") => void;
        onexit?: () => void;
        onexpand?: () => void;
        onremove: () => void;
        initialFilter?: boolean;
        initialDefinitions?: AttributeDefinition[];
        initialLocation?: ViewBlockLocation;
        onlocation?: (location: ViewBlockLocation) => void;
    };
    type Props = ViewProps<"library" | "papers"> | ViewProps<"trash"> | UserProps;
    let props: Props = $props();
    const tabId = $derived(props.tabId);
    const preset = $derived(props.viewType);
    const trash = $derived(preset === "trash");
    const paper = $derived(preset === "papers");
    const user = $derived(props.viewType === "user" ? props : undefined);
    const readonly = $derived(!!user?.readonly);
    const board = $derived(user?.block.type === "board");
    const tablePreset = $derived(preset === "user" ? "library" : preset);
    const session = crypto.randomUUID();
    const addConditionId = $props.id();
    const location: Location = untrack(() => props.viewType === "user"
        ? { selected: new Set(props.initialLocation?.selected), keyword: props.initialLocation?.keyword ?? "",
            top: props.initialLocation?.top, boardPosition: props.initialLocation?.boardPosition }
        : tabLocation(props.tabId));
    let root: HTMLElement;
    let grid = $state<TableGrid>();
    let boardGrid = $state<BoardGrid>();
    let index = $state.raw<ViewResult>({ ids: [], titles: [] });
    const nonEditable = $derived(new Set(index.nonEditable));
    const feedIds = $derived(new Set(index.feedIds));
    let definitions = $state.raw<AttributeDefinition[]>(untrack(() => user?.initialDefinitions ?? []));
    const rows = new SvelteMap<string, PageSummary>();
    let names = $state.raw<Record<string, string>>({});
    let selected = $state.raw<ReadonlySet<string>>(location.selected);
    let pending = $state(true);
    let busy = $state(false);
    let error = $state<ErrorValue>("");
    let configError = $state<ErrorValue>("");
    const defs = $derived(new Map(definitions.map(def => [def.id, trash && def.id === "recycled_at" ? { ...def, hidden: false } : def])));
    const table = $derived(props.viewType === "library" || props.viewType === "papers" ? props : undefined);
    const binding = $derived(table?.params.viewId);
    const activeView = $derived(savedView(binding));
    let draft = $state.raw<{ id: SavedView["id"]; patch: SavedViewPatch }>();
    const rawConfig = $derived(activeView ? patchSavedView(activeView, draft?.id === binding ? draft?.patch : undefined) : undefined);
    const displayedConfig = $derived(rawConfig && table && activeView && viewParameters({ ...activeView, ...rawConfig }, table.params));
    const repairedConfig = $derived(displayedConfig && table && definitions.length ? repairTableFields(displayedConfig, defs, table.viewType) : displayedConfig);
    $effect(() => {
        const current = table;
        if (!draft || draft.id !== binding || !current || !displayedConfig) return;
        if (JSON.stringify(current.params) !== JSON.stringify(displayedConfig)) current.onparams(copyData(displayedConfig));
    });
    const views = $derived<TableViewActions | undefined>(table && {
        source: table.viewType,
        items: savedViews.items.filter(item => item.source === table.viewType),
        active: activeView,
        select: selectView,
        save: saveView,
        rename: async name => {
            if (activeView) await renameSavedView(activeView.id, name);
        },
        copy: duplicateView,
        temporary: openTemporaryView,
        pin: async () => {
            if (activeView) await pinSavedView(activeView.id, !activeView.pinned);
        },
        remove: async () => {
            if (activeView) await removeSavedView(activeView.id);
        }
    });
    let keyword = $state(location.keyword);
    let applied = $state(location.keyword);
    let locationTimer: ReturnType<typeof setTimeout> | undefined;
    function saveLocation(): void {
        user?.onlocation?.({ keyword: location.keyword, selected: [...location.selected], top: location.top, boardPosition: location.boardPosition });
    }
    function queuePosition(): void {
        if (!user?.onlocation || pending) return;
        clearTimeout(locationTimer);
        locationTimer = setTimeout(() => {
            if (grid) location.top = grid.position();
            if (boardGrid) location.boardPosition = boardGrid.position();
            saveLocation();
        }, 100);
    }
    $effect(() => {
        location.selected = selected;
        location.keyword = keyword;
        untrack(saveLocation);
    });
    let subscriptions: ReturnType<typeof registerPageView> | undefined;
    let generation = 0, schemaDirty = untrack(() => !definitions.length), labelRevision = 0, lastLabels = 0, alive = true, loading = new SvelteSet<string>();
    const choices = $derived(["title", ...(paper ? [] : ["kind"]), ...[...defs.values()].filter(def => !def.hidden).map(def => def.id)]);
    const noQuery: ViewQuery = { conditions: [], sort: [] };
    let missingPages = $state.raw<ReadonlySet<string>>(new Set());
    const lookupQuery = $derived(props.viewType === "user" ? definitions.length ? repairViewQuery(props.block.query, defs) : props.block.query
        : props.viewType === "trash" ? noQuery : repairedConfig?.query ?? props.params.query);
    const invalidFilters = $derived(!!binding && !!definitions.length && invalidViewFilters(lookupQuery, defs));
    const invalidConditions = $derived(new Set(invalidFilters ? lookupQuery.conditions.flatMap((condition, index) =>
        invalidViewFilters({ conditions: [condition], sort: [] }, defs) ? [index] : []) : []));
    type ViewWarning = { key: string; message: "savedView.invalidSort" | "savedView.invalidGroup"; view: string; field: string };
    const seenWarnings = new SvelteSet<string>();
    const formerLabels = new SvelteMap<string, string>();
    let viewWarnings = $state.raw<ViewWarning[]>([]);
    $effect(() => {
        void binding;
        viewWarnings = [];
    });
    $effect(() => {
        const view = activeView, fields = defs;
        if (!view || !fields.size) return;
        const current = view.query, valid = repairViewQuery(current, fields);
        const warnings: ViewWarning[] = [];
        const add = (message: ViewWarning["message"], field: string): void => {
            const key = view.id + ":" + message + ":" + field;
            if (seenWarnings.has(key)) return;
            seenWarnings.add(key);
            warnings.push({ key, message, view: view.name, field: formerLabels.get(field) ?? label(field) });
        };
        untrack(() => {
            for (const item of current.sort) if (!valid.sort.includes(item)) add("savedView.invalidSort", fieldColumn(item.field));
            if (current.group && !valid.group) add("savedView.invalidGroup", fieldColumn(current.group.field));
            if (warnings.length) viewWarnings = [...viewWarnings, ...warnings];
        });
    });
    const query = $derived(user ? repairFilterPages(lookupQuery, defs, missingPages) : lookupQuery);
    const sort = $derived(props.viewType === "trash" ? props.params.sort : query.sort);
    const zone = $derived(currentTimeZone());
    const language = $derived(currentLanguage());
    const title = $derived(user ? user.block.name || t(board ? "viewBlock.board" : "viewBlock.table")
        : t(trash ? "shell.trashView" : paper ? "command.papers" : "command.library"));
    const storedColumns = $derived(((props.viewType === "user" ? props.block.columns : repairedConfig?.columns ?? props.params.columns) ?? defaultColumns(tablePreset))
        .filter(c => !definitions.length || choices.includes(c.id)));
    const columns = $derived(board ? storedColumns.filter(c => c.id !== "title") : storedColumns);
    const group = $derived(query.group);
    const canImport = $derived(!user && !trash && (paper || allowedPageKinds(query).includes("paper")));
    let filterOpen = $state(untrack(() => !!user?.initialFilter));
    let focusFilter = $state<{ index: number }>();
    let focusAdd = $state(untrack(() => filterOpen));
    let naming = $state(false);
    let propertiesOpen = $state(false);
    const criteriaKey = $derived(JSON.stringify([applied, query.conditions, sort, group?.field, group?.granularity]));
    const lookupKey = $derived(JSON.stringify([binding, user ? [user.pageId, board, lookupQuery.conditions, applied, sort, group?.field, group?.granularity] : criteriaKey, zone, currentWeekStart(), language]));
    const columnKey = $derived(columns.map(c => c.id).join("\n"));
    let retained = $state.raw<{ criteria: string; rows: RetainedRow[] }>({ criteria: "", rows: [] });
    const keptRows = $derived(retained.criteria === criteriaKey ? retained.rows : []);
    const unfolded: GroupValue[] = [];
    type LayoutOptions = {
        grouped: boolean;
        board: boolean;
        collapsed: GroupValue[];
        retained: RetainedRow[];
        result: ReturnType<typeof tableRows>;
    };
    const layouts = new WeakMap<ViewResult, LayoutOptions>();
    function layoutFor(index: ViewResult, grouped: boolean, collapsed: GroupValue[], retained: RetainedRow[]): ReturnType<typeof tableRows> {
        const previous = layouts.get(index);
        if (previous?.grouped === grouped && previous.board === board && previous.collapsed === collapsed && previous.retained === retained) return previous.result;
        const result = tableRows(index, grouped, collapsed, retained, board);
        layouts.set(index, { grouped, board, collapsed, retained, result });
        return result;
    }
    const emptyIndex: ViewResult = { ids: [], titles: [] };
    const layout = $derived(invalidFilters ? layoutFor(emptyIndex, false, unfolded, []) :
        layoutFor(index, !!group || board, group?.collapsed ?? unfolded, keptRows));
    const displayedSelection = $derived(binding ? new Set([...selected].filter(id => layout.ids.has(id))) : selected);
    const checkRecycled = new SvelteSet<string>();
    $effect(() => {
        const key = criteriaKey;
        untrack(() => {
            if (retained.rows.length && retained.criteria !== key) {
                retained = { criteria: key, rows: [] };
                checkRecycled.clear();
            }
        });
    });
    type CellDraft = {
        sequence: number;
        entry: TablePage;
        column: string;
        original: AttributeValue;
        value: AttributeValue;
        handoffs: string[];
    };
    let sourceDialog: SourceDialog;
    let editing = $state.raw<CellDraft>();
    let editSequence = 0;
    const creationWrites = new SvelteSet<string>();
    let pendingCreation = $state.raw<{
        id: string; kind: PageSummary["kind"]; initial: PageSummary["attributes"]; source: HistorySource;
        request?: Promise<PageSummary>;
    }>();

    let bodyWidth = $state(0);
    let detail = $state("");
    const paneWidth = $derived(Math.min(bodyWidth * .8, props.params.infoWidth ?? bodyWidth / 3));
    const inspected = $derived(props.params.showProperties !== false && displayedSelection.size === 1 ? displayedSelection.values().next().value ?? "" : "");
    const single = $derived(inspected === pendingCreation?.id ? "" : inspected);
    $effect(() => {
        const id = single;
        detail = "";
        if (!id) return;
        const timer = setTimeout(() => detail = id, 80);
        return () => clearTimeout(timer);
    });
    let lastLookup = $state("");
    let lastCriteria = "";
    let lastApplied = "";
    let lastBinding: SavedView["id"] | undefined;
    let lastColumns = "";
    $effect(() => {
        const target = keyword;
        const timer = setTimeout(() => applied = target, 200);
        return () => clearTimeout(timer);
    });
    function bindView(view: SavedView): void {
        if (!table) return;
        draft = undefined;
        configError = "";
        table.onparams(copyData(viewParameters(view, table.params)));
    }
    function selectView(id: SavedView["id"] | null, newTab: boolean): void {
        if (!table) return;
        if (newTab) {
            openSavedView(table.viewType, id ?? undefined, true);
            return;
        }
        if (id === binding) return;
        const view = savedView(id ?? undefined);
        if (view) bindView(view);
        else {
            const { showProperties, infoWidth } = table.params;
            draft = undefined;
            configError = "";
            table.onparams({ ...defaultTable(table.viewType), showProperties, infoWidth });
        }
    }
    async function saveView(name: string): Promise<void> {
        if (!table) return;
        bindView(await createSavedView(table.viewType, name, { query, columns }));
    }
    async function duplicateView(name: string): Promise<void> {
        if (activeView) bindView(await copySavedView(activeView.id, name));
    }
    function openTemporaryView(): void {
        if (!table) return;
        const group = query.group && { ...query.group, collapsed: [] };
        openSavedView(table.viewType, undefined, true, copyData({ query: { ...query, group }, columns }));
    }
    function persistConfig(view: SavedView, patch: SavedViewPatch): void {
        const previous = draft?.id === view.id ? draft.patch : undefined;
        const next = { id: view.id, patch: { ...previous, ...patch, query: { ...previous?.query, ...patch.query } } };
        draft = next;
        configError = "";
        void updateSavedView(view, next.patch).then(() => {
            if (draft === next) draft = undefined;
        }).catch(problem => {
            if (draft === next) configError = failure(problem);
        });
    }
    function changeLayout(patch: Pick<Partial<TableParams>, "columns" | "infoWidth">): void {
        if (props.viewType === "user") {
            if (patch.columns) updateBlock({ columns: patch.columns });
            if (patch.infoWidth !== undefined) props.onparams({ ...props.params, infoWidth: patch.infoWidth });
        }
        else if (props.viewType === "trash") props.onparams({ ...props.params, ...patch });
        else if (activeView) {
            if (patch.columns) persistConfig(activeView, { columns: patch.columns });
            if (patch.infoWidth !== undefined) props.onparams({ ...props.params, infoWidth: patch.infoWidth });
        }
        else props.onparams({ ...props.params, ...patch });
    }
    function updateBlock(patch: Partial<BlockView>): void {
        if (!user || readonly) return;
        const next = { ...user.block, columns: storedColumns, query, ...patch };
        if (JSON.stringify(next) !== JSON.stringify(user.block)) user.onsettings(copyData(next));
    }
    export function resizeView(height: number): void {
        updateBlock({ height });
    }
    export function focusView(): void {
        (boardGrid ?? grid)?.focusGrid();
    }
    function switchType(type: BlockView["type"]): void {
        if (user) updateBlock(switchBlockView({ ...user.block, columns: storedColumns, query }, type, defs.values()));
    }
    function changeQuery(next: ViewQuery): void {
        if (props.viewType === "user") updateBlock({ query: next });
        else if (props.viewType !== "trash") {
            if (!activeView) {
                props.onparams({ ...props.params, query: next });
                return;
            }
            const patch: Partial<ViewQuery> = {};
            if (next.conditions !== query.conditions) patch.conditions = next.conditions;
            if (next.sort !== query.sort) patch.sort = next.sort;
            if (next.group !== query.group) {
                const stored = next.group && { ...next.group, collapsed: [] };
                const previous = query.group && { ...query.group, collapsed: [] };
                if (JSON.stringify(stored) !== JSON.stringify(previous)) patch.group = stored;
                props.onparams({ ...props.params, query: { ...props.params.query, group: next.group } });
            }
            if (Object.keys(patch).length) persistConfig(activeView, { query: patch });
        }
    }
    function changeConditions(conditions: ViewCondition[]): void {
        changeQuery({ ...query, conditions });
    }
    function changeSort(next: ViewSort[]): void {
        if (props.viewType === "trash") props.onparams({ ...props.params, sort: next });
        else changeQuery({ ...query, sort: next });
    }
    function label(id: string): string {
        if (id === "title") return t("quickOpen.title");
        if (id === "kind") return t("library.type");
        if (id === "created_at") return t("library.added");
        if (id === "paper_year") return t("library.year");
        if (id === "paper_venue") return t("library.venue");
        const def = defs.get(id);
        return def ? propertyName(def) : id;
    }
    function valueText(id: string, value: AttributeValue | undefined): string {
        const def = defs.get(id);
        return def ? libraryText(def, value, language, zone, t, names) : "";
    }
    function cell(page: PageSummary, id: string): string {
        if (id === "title") return page.title || t("shell.untitled");
        if (id === "kind") return t(`library.${page.kind}`);
        return valueText(id, page.attributes[id]);
    }
    function groupLabel(value: GroupValue): string {
        if (!group) return t("viewBlock.ungrouped");
        const id = fieldColumn(group.field), def = defs.get(id);
        if (value === null) return t("table.noGroupValue", { name: label(id) });
        if (group.field.kind === "page-type") {
            const kind = pageKinds.find(kind => kind === value);
            return kind ? t(`library.${kind}`) : "";
        }
        if (def && typeof value === "number" && isTimeType(def.type)) {
            const granularity = groupGranularity(def.type, group.granularity);
            if (granularity === "year") return secondsToYear(value);
            if (granularity === "month") return secondsToMonth(value);
            if (granularity === "week") return secondsToDay(value) + " – " + secondsToDay(value + 6 * secondsPerDay);
            return secondsToDay(value);
        }
        return valueText(id, def?.type === "multiselect" || def?.type === "page-links" ? [value] : value) || String(value);
    }
    function sortBy(id: string, extend: boolean): void {
        const ordered = sort.findIndex(item => fieldColumn(item.field) === id);
        const type = defs.get(id)?.type, current = sort[ordered];
        const desc = current ? current.direction === (extend || sort.length === 1 ? "asc" : "desc") : !!type && isTimeType(type);
        const level: ViewSort = { field: columnField(id), direction: desc ? "desc" : "asc" };
        changeSort(!extend ? [level] : ordered < 0 ? [...sort, level] : sort.map((item, i) => i === ordered ? level : item));
    }
    function toggleGroup(value: GroupValue, collapsed: boolean): void {
        if (!group || group.collapsed.includes(value) === collapsed) return;
        const next = collapsed ? [...group.collapsed, value] : group.collapsed.filter(item => item !== value);
        changeQuery({ ...query, group: { ...group, collapsed: next } });
    }
    async function fetchRows(ids: string[], version: number, refresh?: ReadonlySet<string>): Promise<Set<string> | undefined> {
        const batch = loading, needed = [...new Set(ids)].filter(id => !batch.has(id) && (!rows.has(id) || refresh?.has(id)));
        if (!needed.length) return;
        needed.forEach(id => batch.add(id));
        try {
            const updates = await window.api.pages.listUpdates({ ids: needed, limit: needed.length, deleted: trash }, [], columns.map(c => c.id), paper);
            if (!alive || generation !== version) return;
            if (updates.names) names = { ...names, ...updates.names };
            for (const page of updates.items) rows.set(page.id, page);
            return new Set(updates.items.map(page => page.id));
        }
        finally {
            needed.forEach(id => batch.delete(id));
        }
    }
    const rowIds = (value: typeof layout, from: number, to: number): string[] =>
        value.items.slice(from, to).flatMap(item => item.kind === "page" ? [item.id] : []);
    const boardRange = new SvelteSet<string>();
    let rangeQueued = false;
    function range(first: number, end: number): void {
        if (board) {
            rowIds(layout, first, end).forEach(id => boardRange.add(id));
            if (!rangeQueued) {
                rangeQueued = true;
                queueMicrotask(() => {
                    rangeQueued = false;
                    const ids = [...boardRange];
                    boardRange.clear();
                    const version = generation;
                    if (alive) void fetchRows(ids, version).catch(problem => {
                        if (alive && generation === version) error = failure(problem);
                    });
                });
            }
            return;
        }
        if (editing) {
            const position = layout.positions.get(editing.entry.key);
            if (position === undefined || position < first || position >= end) void finishEdit(true);
        }
        const version = generation;
        const from = Math.floor(first / tableBatchSize) * tableBatchSize, to = Math.ceil((end + 12) / tableBatchSize) * tableBatchSize;
        void fetchRows(rowIds(layout, from, to), version).catch(problem => {
            if (alive && generation === version) error = failure(problem);
        });
    }
    function repair(): boolean {
        if (props.viewType === "user" || binding) return false;
        if (props.viewType === "trash") {
            const current = props.params, repaired = repairTrashFields(current, defs);
            if (repaired === current) return false;
            props.onparams(repaired);
        }
        else {
            const current = props.params, repaired = repairTableFields(current, defs, props.viewType);
            if (repaired === current) return false;
            props.onparams(repaired);
        }
        return true;
    }
    async function load(ids: string[]): Promise<void> {
        let key = lookupKey;
        const currentBinding = binding;
        let criteria = criteriaKey, reset = criteria !== lastCriteria && (!currentBinding || currentBinding !== lastBinding || applied !== lastApplied);
        const version = ++generation, schema = schemaDirty, labels = labelRevision;
        let at = !lastLookup ? location.top : reset ? undefined : grid?.position();
        const boardAt = !lastLookup ? location.boardPosition : reset ? undefined : boardGrid?.position();
        loading = new SvelteSet();
        pending = true;
        try {
            if (schema) {
                schemaDirty = false;
                try {
                    const next = await window.api.attributes.definitions();
                    if (!alive) return;
                    for (const field of definitions) formerLabels.set(field.id, label(field.id));
                    definitions = next;
                    key = lookupKey;
                    criteria = criteriaKey;
                    reset = criteria !== lastCriteria && (!currentBinding || currentBinding !== lastBinding || applied !== lastApplied);
                }
                catch (problem) {
                    schemaDirty = true;
                    throw problem;
                }
            }
            if (repair()) {
                await tick();
                subscriptions?.refresh();
                return;
            }

            const refreshAll = columnKey !== lastColumns || schema || labels !== lastLabels, changed = new SvelteSet(ids);
            const fields = columns.map(c => c.id), requested = board ? ["title", ...fields] : !at?.index ? fields : undefined;
            const known = !board && requested && key === lastLookup && !refreshAll && ids.length
                ? [...new Set(rowIds(layout, 0, tableBatchSize + 12))].filter(id => !changed.has(id) && rows.has(id)) : undefined;
            const type = props.viewType;
            const common = { keyword: applied, language, session, known };
            const { initial, missingPages: missing, ...next } = type === "trash" ? await window.api.pages.trashIndex(copyData({ sort, ...common }), requested)
                : await window.api.pages.viewIndex(copyData(type === "user" ? { type, pageId: user!.pageId, board, query: lookupQuery, ...common }
                    : { type, query, ...(binding ? { viewId: binding } : {}), ...common }), requested, board ? boardGrid?.visibleColumns() : undefined);
            if (!alive || key !== lookupKey) return;
            if (user && (missing?.length || missingPages.size)) missingPages = new Set(missing);
            if (user) {
                criteria = criteriaKey;
                reset = criteria !== lastCriteria;
            }
            if (!reset && grid) at = grid.position();
            if (next.names) names = { ...names, ...next.names };
            for (const page of initial ?? []) {
                rows.set(page.id, page);
                changed.delete(page.id);
            }
            const checking = keptRows.filter(row => checkRecycled.has(row.id)).map(row => row.id);
            if (checking.length) {
                const present = await fetchRows(checking, version, new Set(checking));
                if (!alive || key !== lookupKey) return;
                const missing = new Set(checking.filter(id => present && !present.has(id)));
                checking.forEach(id => checkRecycled.delete(id));
                if (missing.size) retained = { ...retained, rows: retained.rows.filter(row => !missing.has(row.id)) };
            }
            const nextLayout = layoutFor(next, !!group || board, group?.collapsed ?? unfolded, keptRows);
            const anchor = (at?.key ? nextLayout.positions.get(at.key) : undefined) ?? (at?.id ? nextLayout.firstOccurrences.get(at.id) : undefined);
            const first = anchor ?? Math.max(0, Math.min(at?.index ?? 0, nextLayout.items.length - 1));
            const viewport = new SvelteSet(board ? [] : rowIds(nextLayout, Math.max(0, first - 12), first + (grid?.viewportSize() || tableBatchSize)));
            const prefetched = new Set(initial?.map(page => page.id));
            for (const id of rows.keys()) {
                if (!nextLayout.ids.has(id) || !viewport.has(id) && !prefetched.has(id) && (refreshAll || changed.has(id))) rows.delete(id);
            }
            if (initial) for (const page of initial) viewport.delete(page.id);
            if (!board) await fetchRows([...viewport], version, refreshAll ? viewport : changed);
            if (!alive || key !== lookupKey) return;
            index = next;
            if ((!binding || binding !== lastBinding) && [...selected].some(id => !nextLayout.ids.has(id)))
                selected = new SvelteSet([...selected].filter(id => nextLayout.ids.has(id)));
            lastCriteria = criteria;
            lastBinding = currentBinding;
            lastApplied = applied;
            lastLookup = key;
            lastColumns = fields.join("\n");
            lastLabels = labels;
            await tick();
            if (grid && (reset || at && grid.position().key !== at.key)) grid.restorePosition(first, at?.offset);
            if (boardGrid) boardGrid.restorePosition(boardAt);
            error = "";
        }
        catch (problem) {
            error = failure(problem);
            throw problem;
        }
        finally {
            if (alive && generation === version) pending = false;
        }
    }
    function refreshVisibleSplit(): void {
        const group = tabState.groups.find(group => group.activeTabId === tabId);
        if (group && group.id !== tabState.focusedGroupId) {
            queueMicrotask(() => {
                if (alive && group.activeTabId === tabId) void settleTab(tabId);
            });
        }
    }
    onMount(() => {
        const offEditing = registerEditing(root, command => {
            if (command === "selectAll") (boardGrid ?? grid)?.selectAll();
            else if ((command === "undo" || command === "redo") && !readonly) user?.onundo(command);
        }, { history: !!user });
        root.addEventListener("keydown", viewKeys);
        const flush = (): void => {
            if (editing) void finishEdit(true);
        };
        window.addEventListener("workspace-flush", flush);
        const observer = {
            changed(event: KnowledgeChange) {
                schemaDirty ||= !!event.definition;
                if ([...(event.titlePages ?? []), ...(event.purged ?? [])].some(id => Object.hasOwn(names, id))) labelRevision++;
                if (event.purged?.some(id => Object.hasOwn(names, id))) {
                    const next = { ...names };
                    for (const id of event.purged) delete next[id];
                    names = next;
                }
                for (const id of [...(event.recycledPages ?? []), ...(event.purged ?? [])]) {
                    if (retained.rows.some(row => row.id === id)) checkRecycled.add(id);
                }
                const changed = event.summaryPages ?? event.pages;
                if (event.writeId && creationWrites.delete(event.writeId) && changed.length === 1 && !event.definition &&
                    !event.purged?.length && (event.recycledPages ?? []).every(id => id === changed[0])) {
                    return [];
                }
                refreshVisibleSplit();
                return [...changed, ...(event.purged ?? []), ...(event.definition ? [event.definition] : [])];
            }, read: load, pending: () => !!editing, flush: () => finishEdit(true)
        };
        if (user) {
            const dirty = new SvelteSet<string>();
            let running = false, requested = false;
            const refresh = (): void => {
                requested = true;
                if (running) return;
                running = true;
                queueMicrotask(async () => {
                    try {
                        while (alive && requested) {
                            requested = false;
                            const ids = [...dirty];
                            dirty.clear();
                            await load(ids);
                        }
                    }
                    catch (problem) {
                        if (alive) error = failure(problem);
                    }
                    finally {
                        running = false;
                        if (alive && requested) refresh();
                    }
                });
            };
            subscriptions = Object.assign(window.api.pages.onChanged(event => {
                const affected = observer.changed(event);
                if (!affected.length) return;
                affected.forEach(id => dirty.add(id));
                refresh();
            }), { refresh });
            refresh();
        }
        else subscriptions = registerPageView(tabId, observer);
        return () => {
            if (layout.ids.size) location.top = grid?.position() ?? location.top;
            if (layout.ids.size) location.boardPosition = boardGrid?.position() ?? location.boardPosition;
            clearTimeout(locationTimer);
            saveLocation();
            root.removeEventListener("keydown", viewKeys);
            window.removeEventListener("workspace-flush", flush);
            alive = false;
            subscriptions?.();
            offEditing();
            void window.api.pages.releaseView(session).catch(() => {});
        };
    });
    $effect(() => {
        void lookupKey;
        void columnKey;
        untrack(() => {
            subscriptions?.refresh();
            refreshVisibleSplit();
        });
    });
    function open(ids: string[], side: boolean): void {
        ids.forEach((id, i) => {
            const show = (): void => openPage(id, { currentGroup: true, otherGroup: side && i === 0 });
            if (pendingCreation?.id === id) void pendingCreation.request?.then(show, () => {});
            else show();
        });
    }
    async function operate(action: () => Promise<unknown>): Promise<void> {
        if (busy) return;
        busy = true;
        try {
            await action();
            error = "";
        }
        catch (problem) {
            error = failure(problem);
        }
        finally {
            busy = false;
        }
    }
    const resultsPending = $derived(pending || lookupKey !== lastLookup || keyword.trim() !== applied.trim());
    function remove(all = false): void {
        if (readonly) return;
        if (all && (resultsPending || !layout.ids.size && !applied.trim())) return;
        const ids = [...displayedSelection];
        void operate(() => write(() => trash ? purgePages(all ? null : ids)
            : confirmed(token => window.api.pages.trash(ids, props.source, token))));
    }
    function exportScope(): PaperExportScope {
        return { kind: "papers", ids: index.ids };
    }
    $effect(() => {
        if (user || trash) return;
        const stopMenu = registerViewMenu(tabId, () => bibliographyActions(exportScope, resultsPending || !index.ids.length));
        const stopScope = registerPaperScope(tabId, exportScope);
        return () => {
            stopMenu();
            stopScope();
        };
    });
    function paperActions(ids: string[], hasDOI: boolean): import("../base/Menu.svelte").MenuItem[] {
        const papers = new SvelteSet(ids), ordered = index.ids.filter(id => papers.delete(id)).concat([...papers]);
        return [
            { label: t("command.refreshBibliography"), icon: commandIcons.refreshBibliography, disabled: readonly || !hasDOI,
                onselect: () => void operate(() => refreshBibliography(ordered, props.source)) },
            ...bibliographyActions(() => ({ kind: "papers", ids: ordered }))
        ];
    }
    function actions(row: PageSummary): ReturnType<typeof pageMenu> {
        const ids = displayedSelection.has(row.id) ? [...displayedSelection] : [row.id];
        const allEditable = !readonly && !paper && !trash && ids.every(id => {
            const page = rows.get(id);
            return page ? page.kind === "editable" && !page.attributes.deleted : !nonEditable.has(id);
        });
        const exportable = !trash && ids.some(id => {
            const page = rows.get(id);
            return page ? supportsPagePackage(page) : !feedIds.has(id);
        });
        return pageMenu(row, props.source, ids, true, allEditable, exportable).filter(item => !readonly || item.id === "open" || item.id === "openSide")
            .map(item => item.id === "open" || item.id === "openSide" ? { ...item, run: () => open(ids, item.id === "openSide") } : item);
    }
    function groupForNew(value?: GroupValue): GroupValue | undefined {
        if (!group) return undefined;
        if (value !== undefined) return value;
        const selectedGroup = (boardGrid ?? grid)?.selectedGroup(), first = layout.groups.values().next().value;
        return selectedGroup !== undefined ? selectedGroup : first ? first.value : index.groups?.[0]?.value ?? null;
    }
    function retainPages(pages: PageSummary[], criteria: string, value?: GroupValue): boolean {
        if (!alive || criteria !== criteriaKey || !pages.length) return false;
        const valid = pages.filter(page => !page.attributes.deleted);
        if (!valid.length) return false;
        for (const page of valid) rows.set(page.id, page);
        retained = { criteria, rows: [...valid.map(({ id, title }) => ({ id, title, group: value })), ...keptRows] };
        if (value !== undefined && !board) toggleGroup(value, false);
        return true;
    }
    async function newRow(): Promise<void> {
        if (trash || readonly || busy || pendingCreation) return;
        if (editing && !await finishEdit(true)) return;
        const criteria = criteriaKey, value = groupForNew();
        const { kind, initial } = viewCreation(user ? resolveCurrentPage(query, user.pageId) : query, defs, zone, nowSeconds(), currentWeekStart(), value, paper ? "paper" : undefined);
        const id = crypto.randomUUID();
        if (!retainPages([{ id, kind, title: "", excerpt: "", attributes: initial }], criteria, value)) return;
        pendingCreation = { id, kind, initial, source: props.source };
        await tick();
        const entry = (boardGrid ?? grid)?.focusPage(id);
        if (entry) beginEdit(entry, "title");
        else discardNewRow(id);
    }
    function discardNewRow(id: string): void {
        pendingCreation = undefined;
        retained = { ...retained, rows: retained.rows.filter(row => row.id !== id) };
        rows.delete(id);
        if (selected.has(id)) selected = new SvelteSet([...selected].filter(page => page !== id));
    }
    async function createRow(edit: CellDraft, creation: NonNullable<typeof pendingCreation>): Promise<boolean> {
        const { id, kind, source, initial } = creation;
        const writeId = crypto.randomUUID();
        busy = true;
        creationWrites.add(writeId);
        try {
            const request = write(() => window.api.pages.create(source, String(edit.value), copyData(initial), undefined, kind, { id, writeId }));
            pendingCreation = { ...creation, request };
            const page = await request;
            pendingCreation = undefined;
            if (alive && layout.ids.has(id)) rows.set(id, page);
            error = "";
            return true;
        }
        catch (problem) {
            creationWrites.delete(writeId);
            pendingCreation = creation;
            error = failure(problem);
            if (alive && layout.ids.has(id)) editing = { ...edit, sequence: ++editSequence };
            return false;
        }
        finally {
            busy = false;
        }
    }
    async function placeImported(ids: string[], criteria: string, value?: GroupValue): Promise<void> {
        if (!ids.length || !alive || criteria !== criteriaKey) return;
        const { items, names: references } = await window.api.pages.listUpdates({ ids, limit: ids.length }, [], columns.map(c => c.id), paper);
        const byId = new Map(items.map(item => [item.id, item]));
        const ordered = ids.flatMap(id => byId.has(id) ? [byId.get(id)!] : []);
        if (!retainPages(ordered, criteria, value)) return;
        if (references) names = { ...names, ...references };
        await tick();
        grid?.focusPage(ordered[0].id);
        selected = new SvelteSet(ordered.map(item => item.id));
    }
    function addBibTeX(): void {
        const criteria = criteriaKey;
        void operate(() => importBibTeX(props.source, ids => placeImported(ids, criteria)));
    }
    function addByIdentifier(): void {
        const criteria = criteriaKey;
        void operate(() => importIdentifiers(props.source, ids => placeImported(ids, criteria)));
    }
    function importPDF(paths?: string[], pageId?: string, fromDrop?: GroupValue): void {
        const criteria = criteriaKey, value = groupForNew(fromDrop);
        void operate(() => importPaperFiles(pageId ? { kind: "page", id: pageId } : props.source, {
            paths, pageId, select: ids => placeImported(ids, criteria, value)
        }));
    }
    $effect(() => {
        const ids = importedPages.get(tabId);
        if (ids) untrack(() => {
            importedPages.delete(tabId);
            void operate(() => placeImported(ids, criteriaKey, groupForNew()));
        });
    });
    function editable(page: PageSummary, id: string): boolean {
        const def = defs.get(id);
        return !readonly && !trash && !page.attributes.deleted && (id === "title" || !!def && !def.readonly && id !== "deleted" &&
            !(page.attributes.repeat_rule && isTimeType(def.type) && !isBuiltin(id)) &&
            (!isBuiltin(id) || (builtinAttrsByPageKind[page.kind] as readonly string[]).includes(id)));
    }
    function beginEdit(entry: TablePage, column: string): void {
        const page = rows.get(entry.id);
        if (!page || !editable(page, column) || editing?.entry.key === entry.key && editing.column === column ||
            pendingCreation && (pendingCreation.request || pendingCreation.id !== entry.id || column !== "title")) return;
        if (editing) void finishEdit(true);
        if (page.kind === "feed" && isFeedSetting(column)) {
            void sourceDialog.editSetting(page.id, column);
            return;
        }
        const value = column === "title" ? page.title : page.attributes[column] ?? defaultValue(defs.get(column)!.type);
        editing = { sequence: ++editSequence, entry, column, value, original: value, handoffs: [] };
    }
    function editValue(value: AttributeValue): void {
        if (editing) editing = { ...editing, value };
    }
    function stageFiles(sequence: number, ids: string[]): boolean {
        if (!editing || editing.sequence !== sequence || !ids.length) return false;
        const def = defs.get(editing.column);
        if (!def || def.type !== "file" && def.type !== "files") return false;
        const value = def.type === "file" ? ids[0] : [...new Set([...(Array.isArray(editing.value) ? editing.value : []), ...ids])];
        editing = { ...editing, value, handoffs: [...editing.handoffs, ...ids] };
        return true;
    }
    async function finishEdit(save: boolean, focus = false, step?: number): Promise<boolean> {
        const edit = editing;
        if (!edit) return true;
        editing = undefined;
        const { column, value, entry, handoffs } = edit;
        let saved = true;
        const creation = pendingCreation?.id === entry.id ? pendingCreation : undefined;
        if (creation) {
            if (save && !readonly) saved = await createRow(edit, creation);
            else discardNewRow(entry.id);
        }
        if (focus && saved) focusView();
        try {
            if (!creation && save && JSON.stringify(edit.original) !== JSON.stringify(value)) {
                const source = props.source;
                saved = await write(() => confirmed(token => column === "title" ? window.api.pages.rename(entry.id, String(value), source, token)
                    : window.api.pages.commitEdit({ pageId: entry.id, batch: 0, blocks: [], attributes: { [column]: copyData(value) } }, source, token)));
            }
        }
        catch (problem) {
            error = failure(problem);
            saved = false;
        }
        finally {
            if (handoffs.length) {
                try {
                    await window.api.attachments.releaseHandoffs(handoffs, true);
                }
                catch (problem) {
                    error = failure(problem);
                    saved = false;
                }
            }
        }
        if (saved && step && !board && await settleTab(tabId) && alive && !editing) {
            const page = rows.get(entry.id);
            if (page) {
                const editableColumns = columns.filter(item => editable(page, item.id));
                const next = editableColumns[editableColumns.findIndex(item => item.id === column) + step];
                const row = next && grid?.focusPage(entry.id);
                if (row) beginEdit(row, next.id);
            }
        }
        return saved;
    }
    function guardButton(event: KeyboardEvent): void {
        if (isComposingKey(event) && (event.key === "Enter" || event.key === " ")) event.preventDefault();
    }
    function viewKeys(event: KeyboardEvent): void {
        if (!user || event.defaultPrevented || isComposingKey(event)) return;
        if (event.key === "Escape" && !hasOpenLayer() && !editing && !naming && user.onexit) {
            event.preventDefault();
            event.stopPropagation();
            user.onexit();
        }
    }
    const dragField = $derived(group?.field.kind === "attribute" ? defs.get(group.field.id) : undefined);
    function canDrag(page?: PageSummary): boolean {
        const def = dragField;
        return !!def && !def.readonly && !def.hidden && def.id !== "deleted" && !readonly && !busy && !resultsPending &&
            (!isBuiltin(def.id) || !!page && (builtinAttrsByPageKind[page.kind] as readonly string[]).includes(def.id));
    }
    function moveCards(cards: BoardMove["cards"], to: GroupValue): void {
        if (!user || !group || readonly) return;
        const { pageId, blockId } = user;
        void operate(async () => {
            const saved = await write(() => confirmed(token => window.api.pages.moveViewCards({ pageId, blockId, cards, to }, token)));
            if (saved && keptRows.length) {
                const moved = new Set(cards.filter(card => card.from !== to).map(card => card.id));
                retained = { ...retained, rows: keptRows.filter(row => !moved.has(row.id)) };
            }
        });
    }
    function changeCardProperties(next: typeof columns): void {
        const title = storedColumns.find(column => column.id === "title");
        changeLayout({ columns: title ? [title, ...next] : next });
    }
</script>