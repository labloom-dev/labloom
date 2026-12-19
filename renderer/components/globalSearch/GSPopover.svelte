<SearchList
    {options}
    {label}
    bind:query
    bind:input
    bind:selected
    {needle}
    reset={scope}
    {pending}
    error={message(error) || (stale ? t("quickOpen.stale") : "")}
    empty={commandMode ? t("quickOpen.noCommands") : loaded ? t("quickOpen.noPages") : ""}
    onchoose={choose}
    onmore={nextPage}
    onbranch={onbrowse ? index => {
        if (lookup.status === "ready" && pages[index]) onbrowse?.(pages[index]);
    } : undefined}
>
    {#snippet beforeResults()}
        {#if scoped && !commandMode}
            <div class="search-scopes">
                {#each scopes as option (option)}
                    <Button
                        variant={scope === option ? "primary" : "text"}
                        onmousedown={event => event.preventDefault()}
                        onclick={() => {
                            scope = option;
                            input?.focus();
                        }}
                    >
                        {t(`quickOpen.scope.${option}`)}
                    </Button>
                {/each}
            </div>
        {/if}
    {/snippet}
</SearchList>


<style>
    .search-scopes {
        display: flex;
        flex-wrap: wrap;
        gap: var(--ui-space-1);
        margin: 0 var(--ui-space-1) var(--ui-space-2);
    }
    .search-scopes :global(.ui-control) {
        transition: none;
    }
</style>


<script module lang="ts">
    import { type PageKind, type PageMatch, type PageSummary, type PageSearchResult } from "../../../shared/types/content";
    import { type SearchHit } from "./location";
    import { type Command } from "../../../shared/content/commands";
    type PageOption = Pick<PageSummary, "id" | "title" | "kind"> & { attributes?: PageSummary["attributes"]; match?: PageMatch; openedAt?: number };
    export type SearchChoice = ({ page: string; otherGroup: boolean; hit?: SearchHit }) | ({ command: Command });
</script>


<script lang="ts">
    import { commandIcon } from "../utils/commandIcons";
    import { commandShortcut } from "../../keybindings.svelte";
    import { commandIds } from "../../../shared/content/commands";
    import { isBuiltin } from "../../../shared/attrs/builtins";
    import { pageKinds } from "../../../shared/types/content";
    import Button from "../base/Button.svelte";
    import { onMount } from "svelte";
    import { commandLabel, t, failure, message, type ErrorValue } from "../../i18n.svelte";
    import { pageIcon } from "../Knowledge/labels";
    import SearchList from "./SearchList.svelte";

    type Lookup = {
        keyword: string;
        kind?: PageKind;
        status: "waiting" | "ready" | "failed" | "cancelled";
        enter?: { otherGroup: boolean };
    };

    type Props = {
        query?: string;
        input?: HTMLInputElement;
        search: (keyword: string, offset: number, kind?: PageKind, pageId?: string) => Promise<{ items: PageSearchResult[]; total: number }>;
        scoped?: boolean;
        recent: () => Promise<PageOption[]>;
        formatTime: (ms: number) => string;
        disabled?: (id: Command) => boolean;
        onchoose?: (choice: SearchChoice) => void;
        label?: string;
        onpage?: (page: PageOption) => void;
        onbrowse?: (page: PageOption) => void;
    };

    let {
        query = $bindable(""),
        input = $bindable(),
        search,
        scoped = false,
        recent,
        formatTime,
        disabled = () => false,
        onchoose,
        onpage,
        onbrowse,
        label = t("quickOpen.input")
    }: Props = $props();
    const scopes = ["all", ...pageKinds] as const;
    let scope = $state<typeof scopes[number]>("all");
    let choosing = false;
    let stale = $state(false);
    $effect(() => {
        void query;
        void scope;
        stale = false;
    });
    let pages = $state.raw<PageOption[]>([]);
    let selected = $state(0);
    let shown = $state("");
    let pending = $state(false);
    let loaded = $state(false);
    let more = $state(false);
    let error = $state<ErrorValue>("");
    let offset = 0;
    let recycleRevision = $state(0);
    const lookup = $derived.by((): Lookup => {
        void recycleRevision;
        return { keyword: query.trim(), kind: scope === "all" ? undefined : scope, status: "waiting" };
    });
    onMount(() => window.api?.pages.onChanged(change => {
        if (!change.recycledPages?.length && !change.purged?.length) return;
        const changed = new Set([...(change.recycledPages ?? []), ...(change.purged ?? [])]);
        if (scoped && pages.some(page => changed.has(page.id))) stale = true;
        pages = pages.filter(page => !changed.has(page.id));
        recycleRevision++;
    }));
    const commandMode = $derived(!onpage && query.startsWith(">"));
    const needle = $derived(commandMode ? query.slice(1).trim() : shown);
    const options = $derived(commandMode ? commandIds.map(id => ({
        id, title: commandLabel(id), detail: commandShortcut(id), snippet: "", icon: commandIcon(id), disabled: disabled(id), choice: { command: id } as SearchChoice
    })).filter(row => row.title.toLocaleLowerCase().includes(needle.toLocaleLowerCase())) : pages.map(page => ({
        id: page.id, title: page.title || t("shell.untitled"), icon: pageIcon(page.kind, !!page.attributes?.repeat_rule), detail: detail(page),
        snippet: page.match && page.match.field !== "title" ? page.match.snippet : "",
        disabled: false, choice: { page: page.id, otherGroup: false } as SearchChoice
    })));

    function detail(page: PageOption): string {
        const match = page.match;
        if (!match) return page.openedAt === undefined ? "" : formatTime(page.openedAt);
        if (match.field === "attribute") return isBuiltin(match.id) ? t(`attributeName.${match.id}`) : match.name;
        return t(match.field === "title" ? "quickOpen.title" : "quickOpen.body");
    }
    $effect(() => {
        const current = lookup, commandsOnly = commandMode;
        more = false;
        error = "";
        pending = !commandsOnly;
        if (commandsOnly) {
            selected = 0;
        }
        const timer = commandsOnly ? undefined : setTimeout(() => void load(current, false), current.keyword ? 120 : 0);
        return () => {
            current.status = "cancelled";
            clearTimeout(timer);
        };
    });

    function isCurrent(current: Lookup): boolean {
        return current.status !== "cancelled" && current === lookup;
    }
    async function load(current: Lookup, append: boolean): Promise<void> {
        const { keyword } = current;
        pending = true;
        try {
            const result = keyword ? await search(keyword, append ? offset : 0, current.kind) : { items: (await recent()).filter(page => !current.kind || current.kind === page.kind), total: 0 };
            if (!isCurrent(current)) return;
            if (append) {
                const existing = new Set(pages.map(page => page.id));
                pages = [...pages, ...result.items.filter(page => !existing.has(page.id))];
            }
            else {
                pages = result.items;
                loaded = true;
                selected = 0;
            }
            offset = (append ? offset : 0) + result.items.length;
            more = !!result.items.length && offset < result.total;
            shown = keyword;
            error = "";
            if (!append) {
                current.status = "ready";
                if (current.enter && result.items.length) choose(0, current.enter.otherGroup);
            }
        }
        catch (problem) {
            if (isCurrent(current)) {
                if (!append) current.status = "failed";
                error = failure(problem);
                more = false;
            }
        }
        finally {
            if (isCurrent(current)) pending = false;
        }
    }
    function nextPage(): void {
        if (more && !pending && lookup.status === "ready") void load(lookup, true);
    }
    function choose(index: number, otherGroup: boolean, keyboard = false): void {
        if (!commandMode && lookup.status === "waiting") {
            if (keyboard && !stale) lookup.enter = { otherGroup };
            return;
        }
        const option = options[index];
        if (!option || option.disabled || (!commandMode && lookup.status !== "ready")) return;
        const choice = option.choice;
        if ("page" in choice && onpage) {
            onpage(pages[index]);
            return;
        }
        if ("page" in choice && scoped) {
            if (!choosing) void confirmPage(choice.page, lookup, otherGroup);
            return;
        }
        onchoose?.("page" in choice ? { ...choice, otherGroup } : choice);
    }

    async function confirmPage(page: string, current: Lookup, otherGroup: boolean): Promise<void> {
        choosing = true;
        try {
            const { keyword, kind } = current;
            const result = keyword ? (await search(keyword, 0, kind, page)).items[0] : undefined;
            const exists = keyword ? !!result : (await recent()).some(item => item.id === page);
            if (!isCurrent(current)) return;
            if (!exists) {
                stale = true;
                pages = pages.filter(item => item.id !== page);
                recycleRevision++;
                return;
            }
            onchoose?.({ page, otherGroup, ...(result ? { hit: { keyword, kind: result.kind, match: result.match } } : {}) });
        }
        catch (problem) {
            if (isCurrent(current)) error = failure(problem);
        }
        finally {
            choosing = false;
        }
    }
</script>