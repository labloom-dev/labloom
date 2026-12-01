import { derived, readable, toStore, type Readable } from "svelte/store";
import { SvelteMap } from "svelte/reactivity";
import { type ContentBlock } from "../../../shared/types/content";
import { blockViewTypes, type BlockView } from "../../../shared/workspace/viewBlock";
import { pageTitle } from "../Tab/pageTitles";
import * as i18n from "../../i18n.svelte";
import * as feedback from "./feedback.svelte";
import { type IconName } from "../utils/Icon.svelte";
import { type MenuItem } from "../base/Menu.svelte";

export const viewBlockIcons = { table: "layout", board: "project", calendar: "calendar" } as const satisfies Record<BlockView["type"], IconName>;

export function viewBlockTypeItems(type: BlockView["type"], select: (type: BlockView["type"]) => void): MenuItem[] {
    return blockViewTypes.map(value => ({ label: i18n.t(`viewBlock.${value}`), icon: viewBlockIcons[value], checked: value === type, onselect: () => select(value) }));
}

type BlockObserver = { blockId: string; store: Readable<ContentBlock | null | undefined>; refresh: () => Promise<void> };
const observed = new Map<string, BlockObserver>();
const pending = new SvelteMap<string, BlockView>();

export function pendingViewSettings(blockId: string): BlockView | undefined {
    return pending.get(blockId);
}

export function stageViewSettings(blockId: string, view: BlockView): () => Promise<void> {
    pending.set(blockId, view);
    return async () => {
        if (pending.get(blockId) !== view) return;
        try {
            await Promise.all([...observed.values()].filter(observer => observer.blockId === blockId).map(observer => observer.refresh()));
        }
        finally {
            if (pending.get(blockId) === view) pending.delete(blockId);
        }
    };
}

export function observeViewBlock(pageId: string, blockId: string): Readable<ContentBlock | null | undefined> {
    const key = pageId + ":" + blockId;
    const persisted: Readable<ContentBlock | null | undefined> = { subscribe(run) {
        const existing = observed.get(key);
        if (existing) return existing.store.subscribe(run);
        const store = readable<ContentBlock | null | undefined>(undefined, set => {
            let revision = 0;
            async function refresh(): Promise<void> {
                const request = ++revision;
                try {
                    const block = await window.api.pages.viewBlock(pageId, blockId);
                    if (request === revision) set(block);
                }
                catch (error) {
                    if (request === revision) feedback.knowledgeState.error = i18n.failure(error);
                }
            }
            observed.set(key, { blockId, store, refresh });
            const off = window.api.pages.onChanged(change => {
                if (change.blocks.includes(blockId) || (change.summaryPages ?? change.pages).includes(pageId) ||
                    change.purged?.includes(pageId) || change.recycledPages?.includes(pageId)) void refresh();
            });
            void refresh();
            return () => {
                revision++;
                off();
                observed.delete(key);
            };
        });
        return store.subscribe(run);
    } };
    return derived([persisted, toStore(() => pendingViewSettings(blockId))], ([block, view]) =>
        block && view ? { ...block, payload: { ...block.payload, view } } : block);
}

export function viewBlockTitle(pageId: string, blockId: string): Readable<string> {
    const labels = toStore(() => ({ table: i18n.t("viewBlock.tableTitle"), board: i18n.t("viewBlock.boardTitle"), calendar: i18n.t("command.calendar"),
        loading: i18n.t("block.view"), missing: i18n.t("shell.missing") }));
    return derived([observeViewBlock(pageId, blockId), pageTitle(pageId), labels], ([block, page, text]) => {
        if (!block) return block === null ? text.missing : text.loading;
        const view = block.payload.view!;
        return view.name || page + " · " + text[view.type];
    });
}