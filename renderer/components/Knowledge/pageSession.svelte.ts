import { watchHistory } from "./history";
import { type HistorySource } from "../../../shared/history/ipc";
import { PageWrites, fallbackFields, fields, reviewEdit, type Fields } from "./pageWrites";
import { publishTitle } from "../Tab/pageTitles";
import { blockText } from "../../../shared/content/blocks";
import { blockListRows } from "../../../shared/content/blockList";
import { type UnsavedPage } from "../../../shared/workspace/unsaved";
import { type AttributeDefinition, type AttributeValue } from "../../../shared/types/attributes";
import { type Backlink, type Changed, type CommitResult, type KnowledgeChange, type PageRecord } from "../../../shared/types/content";
import { type HistoryState } from "../../../shared/types/knowledge";
import { PendingInput } from "../Editor/pendingInput";
import * as activity from "../Tab/activity.svelte";
import { registerPageView } from "./pageVisits";
import { WriteReceipts } from "./writeTracker";
import * as confirmation from "./confirmation.svelte";
import { copyData } from "../copyData";
import * as feedback from "./feedback.svelte";
import * as i18n from "../../i18n.svelte";
import { LabloomError } from "../../../shared/failure";
import { propertyName } from "./attributeLabels";
import * as recoveryState from "../layout/recoveryState.svelte";

class PageState {
    page = $state.raw<PageRecord | null>(null);
    loading = $state(true);
    saving = $state(false);
    slowSave = $state(false);
    dirty = $state(false);
    error = $state<i18n.ErrorValue>("");
    history = $state<HistoryState>({ canUndo: false, canRedo: false });
    definitions = $state.raw<AttributeDefinition[]>([]);
    backlinks = $state.raw<Backlink[]>([]);
    showUnsaved(): boolean {
        return this.slowSave || this.dirty && !!this.error;
    }
}
export type PageSession = {
    state: PageState;
    refresh(): Promise<void>;
    reread(ids: string[]): Promise<void>;
    objects(ids: string[]): Promise<void>;
    tabId: string;
    source: HistorySource;
    input: PendingInput;
    release(): void;
    flush(): Promise<boolean>;
    reschedule(): void;
    unsaved(): UnsavedPage | undefined;
    checkpoint(): void;
    stage(edit: Fields): void;
    review(edit: Fields, rollback: () => void, accept: (saved: boolean) => void, finish: () => void): void;
    action(commit: SessionCommit): Promise<void>;
    watchObject(id: string, read: () => Promise<void>, own?: boolean, initial?: boolean): () => void;
    undo(direction: "undo" | "redo", historySource?: HistorySource): Promise<void>;
    composition(active: boolean): void;
    attr(id: string, value: AttributeValue): void;
    detach(id: string): void;
    listen(fn: Listener): () => void;
};
type Listener = (ids: string[], whole: boolean) => void;
type SessionCommit = (confirmation: string | undefined, writeId: string) => Promise<CommitResult>;
export function makeSession(tabId: string, pageId: string, source: HistorySource,
    write: (action: () => Promise<void>) => Promise<void>, unregister: () => void): PageSession {
    const receipts = new WriteReceipts();
    const state = new PageState(), api = window.api, input = new PendingInput();
    const stopHistory = watchHistory(source, value => {
        state.history = value;
    });
    let readingObjects = false;
    // Cache membership follows containment, including every occurrence of a synchronous block.
    function pruneDetached(): void {
        const page = state.page;
        if (!page) return;
        // Traversal is local to this call and never observed by the UI.
        // eslint-disable-next-line svelte/prefer-svelte-reactivity
        const visible = new Set<string>(), stack = [page.titleBlockId, ...page.children];
        while (stack.length) {
            const id = stack.pop()!;
            if (visible.has(id)) continue;
            visible.add(id);
            stack.push(...(page.blocks[id]?.children ?? []));
        }
        for (const id of Object.keys(page.blocks)) if (!visible.has(id)) {
            if (newBlocks.delete(id)) writes.dropNew(id);
            delete page.blocks[id];
        }
    }
    // Subscription bookkeeping is independent of Svelte rendering.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const listeners = new Set<Listener>();
    // Mounted reference cards and PDF resources have their own object dependencies.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const observers = new Map<string, Map<() => Promise<void>, boolean>>();
    function watchObject(id: string, read: () => Promise<void>, own = false, initial = true): () => void {
        // eslint-disable-next-line svelte/prefer-svelte-reactivity
        const group = observers.get(id) ?? new Map();
        group.set(read, own);
        observers.set(id, group);
        if (initial) void activity.settleTab(tabId).then(ok => {
            if (ok && group.has(read)) return read();
            return undefined;
        }).catch(error => {
            feedback.knowledgeState.error = i18n.failure(error);
        });
        return () => {
            group.delete(read);
            if (!group.size) observers.delete(id);
        };
    }
    function ownChange(change: KnowledgeChange): void {
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- Subscription bookkeeping.
        const reads = new Set<() => Promise<void>>();
        for (const id of [...(change.summaryPages ?? change.pages), ...change.blocks]) {
            for (const [read, own] of observers.get(id) ?? []) if (own || change.highlightPages?.includes(id)) reads.add(read);
        }
        for (const read of reads) void feedback.perform(read);
        if (change.backlinks?.includes(pageId)) void feedback.perform(async () => {
            state.backlinks = await api.pages.backlinks(pageId);
        });
    }
    // Only uncommitted newly allocated IDs can disappear entirely within a debounce interval.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const newBlocks = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined, composing = false;
    let reviewing: Promise<void> | undefined, load = 0;
    function updateCounts(ids: string[], uses: Record<string, number>): void {
        if (!ids.length || !state.page) return;
        const counts = state.page.sharedUses ??= {};
        let changed = false;
        for (const id of ids) {
            if (counts[id] === uses[id]) continue;
            changed = true;
            if (uses[id]) counts[id] = uses[id];
            else delete counts[id];
        }
        if (changed) for (const listener of listeners) listener([], false);
    }
    const writes = new PageWrites(pageId, async input => {
        let result = await receipts.submit(id => api.pages.commitEdit(input, source, undefined, id));
        while (result.status === "confirmation") {
            // Retention can change between preview and commit. Restore only the disputed fields.
            // eslint-disable-next-line svelte/prefer-svelte-reactivity -- Temporary lookup for this request.
            const causes = new Set(result.preview.causes);
            const disputed = input.blocks.filter(b => causes.has(b.id));
            const ids = [pageId, ...disputed.map(b => b.id)];
            const stored = await api.pages.readObjects(pageId, ids);
            const { safe, restore, proposed } = fallbackFields(input, causes, stored, key => writes.current(key));
            apply(fields(restore));
            notify(ids);
            if (!await confirmation.confirmChange(result.preview)) {
                writes.retain(fields(safe));
                return;
            }
            const token = result.preview.token;
            result = await receipts.submit(id => api.pages.commitEdit(input, source, token, id));
            if (result.status === "saved") {
                for (const key of proposed.keys()) if (!writes.current(key)) proposed.delete(key);
                apply(fields(proposed));
                notify(ids);
            }
        }
        input.blocks.forEach(block => newBlocks.delete(block.id));
        updateCounts(result.changed.blocks, result.sharedUses ?? {});
    });
    function notify(ids: string[], whole = false): void {
        for (const listener of listeners) listener(ids, whole);
    }
    function apply(edit: Fields): void {
        const page = state.page;
        if (!page) return;
        let publish = !!edit.attributes || !!edit.detach || !!edit.pageChildren;
        for (const block of edit.blocks) {
            page.blocks[block.id] = block;
            if (block.id === page.titleBlockId) {
                publish = true;
                publishTitle(pageId, blockText(block));
            }
        }
        if (edit.pageChildren) page.children = edit.pageChildren;
        if (edit.attributes || edit.detach) {
            page.attributes = { ...page.attributes, ...edit.attributes };
            for (const id of edit.detach ?? []) delete page.attributes[id];
        }
        if (publish) state.page = { ...page };
    }
    let released = false;
    function schedule(): void {
        if (released) return;
        clearTimeout(timer);
        state.dirty = writes.hasUnsavedChanges() || !!reviewing;
        if (state.dirty && !composing && !reviewing && !recoveryState.recoveryState.current) timer = setTimeout(() => void drain(false), 600);
    }
    function changedChildren(before: string[], after: string[]): boolean {
        return before.length !== after.length || after.some((id, index) => id !== before[index]);
    }
    function stage(edit: Fields): void {
        const page = state.page;
        if (released || !page) return;
        for (const block of edit.blocks) if (!page.blocks[block.id]) newBlocks.add(block.id);
        const structural = (edit.pageChildren && changedChildren(page.children, edit.pageChildren))
            || edit.blocks.some(block => changedChildren(page.blocks[block.id]?.children ?? [], block.children));
        apply(edit);
        writes.stage(edit);
        if (structural) pruneDetached();
        schedule();
    }
    let saves = 0;
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    async function drain(all = true): Promise<boolean> {
        if (released) return true;
        clearTimeout(timer);
        if (composing) return false;
        if (!writes.hasUnsavedChanges()) return true;
        if (recoveryState.recoveryState.current) {
            state.error = { kind: "workspace-saving-stopped" };
            return false;
        }
        if (saves++ === 0) {
            state.saving = true;
            slowTimer = setTimeout(() => state.slowSave = true, 1000);
        }
        try {
            await writes.flush(all, () => !composing && !recoveryState.recoveryState.current);
            state.error = "";
            return !all || !writes.hasUnsavedChanges();
        }
        catch (error) {
            state.error = i18n.failure(error);
            return false;
        }
        finally {
            if (--saves === 0) {
                clearTimeout(slowTimer);
                state.saving = false;
                state.slowSave = false;
            }
            state.dirty = writes.hasUnsavedChanges() || !!reviewing;
        }
    }
    async function flush(): Promise<boolean> {
        // Windows finalizes IME text after blur, before the next macrotask.
        if (composing) await new Promise<void>(resolve => setTimeout(resolve, 32));
        if (reviewing) await reviewing;
        return drain();
    }
    function composition(active: boolean): void {
        composing = active;
        if (active) clearTimeout(timer);
        else schedule();
    }
    async function readPage(): Promise<PageRecord> {
        const page = await api.pages.get(pageId);
        performance.clearMarks("labloom:page-read");
        performance.mark("labloom:page-read", { detail: pageId });
        return page;
    }
    async function refresh(initial = false): Promise<void> {
        const request = ++load;
        if (!await flush()) return;
        state.loading = true;
        try {
            // Publish the initial document with its metadata so Chromium lays it out once.
            const [page, definitions, backlinks] = await Promise.all([readPage(),
                initial ? api.attributes.definitions() : undefined,
                initial ? api.pages.backlinks(pageId) : undefined]);
            if (request !== load) return;
            if (definitions) state.definitions = definitions;
            if (backlinks) state.backlinks = backlinks;
            newBlocks.clear();
            state.page = page;
            state.error = "";
            notify([], true);
        }
        catch (e) {
            if (request === load) state.error = i18n.failure(e);
        }
        finally {
            if (request === load) state.loading = false;
        }
    }
    async function objects(ids: string[], prune = false): Promise<void> {
        const page = state.page;
        if (!page) return;
        // Visited objects for this read request only.
        // eslint-disable-next-line svelte/prefer-svelte-reactivity
        const seen = new Set<string>();
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- Temporary lookup for this request.
        let needed = [...new Set(ids)], structural = false;
        while (needed.length) {
            const data = await api.pages.readObjects(pageId, needed);
            if (data.mediaFiles) Object.assign(page.mediaFiles ??= {}, data.mediaFiles);
            needed.forEach(id => seen.add(id));
            page.sharedUses ??= {};
            for (const id of needed) {
                if (data.uses[id]) page.sharedUses[id] = data.uses[id];
                else delete page.sharedUses[id];
            }
            if (data.page) {
                structural ||= prune && changedChildren(page.children, data.page.children);
                page.attributes = data.page.attributes;
                page.children = data.page.children;
            }
            const children = [...(data.page?.children ?? [])];
            for (const b of data.blocks) {
                structural ||= prune && changedChildren(page.blocks[b.id]?.children ?? [], b.children);
                page.blocks[b.id] = b;
                children.push(...b.children);
            }
            // eslint-disable-next-line svelte/prefer-svelte-reactivity -- Temporary lookup for this request.
            needed = [...new Set(children.filter(id => !seen.has(id) && !page.blocks[id]))];
        }
        if (structural) pruneDetached();
    }
    async function reread(ids: string[]): Promise<void> {
        if (!state.page || !ids.length || !await flush()) return;
        await objects(ids, true);
        state.page = { ...state.page };
        notify(ids);
    }
    function review(edit: Fields, rollback: () => void, accept: (saved: boolean) => void, finish: () => void): void {
        clearTimeout(timer);
        const task = async (): Promise<void> => {
            if (!await drain()) {
                rollback();
                return;
            }
            const input = writes.input(edit);
            try {
                let savedResult: Extract<CommitResult, { status: "saved" }> | undefined;
                await reviewEdit(input, confirmation.confirmChange, async (value, token) => {
                    const result = await receipts.submit(id => api.pages.commitEdit(value, source, token, id));
                    if (result.status === "saved") savedResult = result;
                    return result;
                }, rollback, saved => {
                    if (saved) {
                        apply(edit);
                        pruneDetached();
                    }
                    accept(saved);
                    if (savedResult) {
                        updateCounts(savedResult.changed.blocks, savedResult.sharedUses ?? {});
                    }
                });
            }
            catch (e) {
                state.error = i18n.failure(e);
                accept(false);
            }
        };
        reviewing = task().finally(() => {
            reviewing = undefined;
            finish();
            schedule();
        });
        state.dirty = true;
    }
    async function applyAction(commit: SessionCommit): Promise<void> {
        let changed: Changed | undefined;
        await confirmation.confirmed(async token => {
            const result = await receipts.submit(id => commit(token, id));
            if (result.status === "saved") changed = result.changed;
            return result;
        });
        if (changed) await rereadAction(changed);
    }
    async function rereadAction(changed: Changed): Promise<void> {
        if (!state.page) return;
        const page = state.page;
        await reread([...changed.pages, ...changed.blocks].filter(id => id === pageId || Object.hasOwn(page.blocks, id)));
        if (!activity.readingTabs.has(tabId) && !state.page?.attributes.deleted && !recoveryState.recoveryState.current) input.replay();
    }
    function undo(direction: "undo" | "redo", historySource: HistorySource = source): Promise<void> {
        if (activity.readingTabs.has(tabId)) return Promise.resolve();
        return feedback.perform(() => write(async () => {
            const history = await api.history.state(historySource);
            if (direction === "undo" ? history.canUndo : history.canRedo) {
                const result = await receipts.submit(id => api.history.apply(historySource, direction, id));
                await rereadAction(result.changed);
            }
        }));
    }
    let definitionsDirty = false;
    const intersection = (change: KnowledgeChange): string[] => [
        ...change.pages.filter(id => id === pageId),
        ...(change.summaryPages ?? change.pages).filter(id => observers.has(id)),
        ...change.blocks.filter(id => !state.page || readingObjects || Object.hasOwn(state.page.blocks, id) || observers.has(id)),
        ...(change.definition ? [change.definition] : []),
        ...(change.backlinks?.includes(pageId) ? [pageId] : []),
        ...change.pages.filter(id => state.backlinks.some(link => link.sourceId === id))
    ];
    const release = registerPageView(tabId, {
        changed: change => {
            if (receipts.take(change.writeId)) {
                ownChange(change);
                return [];
            }
            definitionsDirty ||= !!change.definition;
            return intersection(change);
        },
        pending: () => composing || !!reviewing || input.isWaiting() || writes.hasUnsavedChanges(),
        flush: async () => {
            if (await flush()) return true;
            feedback.knowledgeState.error = state.error || { kind: "page-composing" };
            return false;
        },
        read: async (ids, initial) => {
            readingObjects = true;
            try {
                if (initial) {
                    definitionsDirty = false;
                    await refresh(true);
                }
                else if (state.page) {
                    if (!await flush()) throw new LabloomError({ kind: "page-unsaved" });
                    await reread(ids.filter(id => id === pageId || Object.hasOwn(state.page!.blocks, id)));
                }
                if (state.error && state.error.kind === "page-unavailable" && !state.page) return;
                if (state.error) throw new LabloomError({ kind: "page-unsaved" });
                if (definitionsDirty) {
                    definitionsDirty = false;
                    try {
                        state.definitions = await api.attributes.definitions();
                    }
                    catch (error) {
                        definitionsDirty = true;
                        throw error;
                    }
                }
                if (!initial && (ids.includes(pageId) || ids.some(id => state.backlinks.some(link => link.sourceId === id))))
                    state.backlinks = await api.pages.backlinks(pageId);
                // eslint-disable-next-line svelte/prefer-svelte-reactivity -- Subscription bookkeeping.
                const reads = new Set(ids.flatMap(id => [...(observers.get(id)?.keys() ?? [])]));
                await Promise.all([...reads].map(read => read()));
            }
            finally {
                readingObjects = false;
            }
        },
        ready: () => {
            if (!state.page?.attributes.deleted && !recoveryState.recoveryState.current) input.replay();
        }
    });
    function unsaved(): UnsavedPage | undefined {
        const batches = writes.snapshot(), buffered = input.snapshot();
        if (!batches.length && !buffered.length) return undefined;
        const page = state.page;
        const changes = new Map<string, AttributeValue | undefined>(); // eslint-disable-line svelte/prefer-svelte-reactivity -- Only used to assemble a copy.
        for (const edit of batches) {
            for (const [key, value] of Object.entries(edit.attributes ?? {})) changes.set(key, value);
            for (const key of edit.detach ?? []) changes.set(key, undefined);
        }
        const properties = [...changes].map(([key, value]) => {
            const definition = state.definitions.find(item => item.id === key);
            return {
                name: definition ? propertyName(definition) : key,
                value: value === undefined ? i18n.t("unsaved.removedProperty") : typeof value === "string" ? value : JSON.stringify(value)
            };
        });
        const titleBlock = page?.blocks[page.titleBlockId];
        const body = page ? blockListRows(page.children, id => page.blocks[id], block => {
            const target = block.payload.target;
            return target && (page.blocks[target.id] ? blockText(page.blocks[target.id]) : target.id) || "";
        }, false).map(({ depth, text }) => ({ depth, text })) : [];
        return copyData({ id: pageId, title: (titleBlock && blockText(titleBlock)) || page?.title || i18n.t("dialog.untitled"), properties, body, batches, input: buffered });
    }
    return {
        tabId, source, input, release() {
            if (released) return;
            released = true;
            clearTimeout(timer);
            stopHistory();
            release();
            unregister();
        }, state, refresh, reread, objects, flush, unsaved, reschedule: schedule, checkpoint: () => writes.checkpoint(), stage, review, undo, composition, watchObject,
        action: commit => write(() => applyAction(commit)),
        attr: (id: string, value: AttributeValue) => stage({ blocks: [], attributes: { [id]: copyData(value) } }),
        detach: (id: string) => stage({ blocks: [], detach: [id] }),
        listen(fn: Listener) {
            listeners.add(fn);
            return () => listeners.delete(fn);
        }
    };
}