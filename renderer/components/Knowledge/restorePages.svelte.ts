import { type HistorySource } from "../../../shared/history/ipc";
import { type RestorePreview } from "../../../shared/types/content";
import * as i18n from "../../i18n.svelte";
import { write } from "./pageSessions";

type Operation = {
    ids: string[];
    source: HistorySource;
    resolve: (restored: boolean) => void;
};
type Request = {
    operation: Operation;
    preview: RestorePreview;
    checked: string[];
    lost: { id: string; title: string }[];
    busy: boolean;
    error: i18n.ErrorValue;
};
let current = $state.raw<Request | null>(null);
export function currentRestore(): Request | null {
    return current;
}

let starting = false;

function show(request: Request | null): void {
    current = request;
}

function applyPreview(request: Request, preview: RestorePreview): void {
    const previous = [...request.preview.direct, ...request.preview.automatic, ...request.preview.optional];
    const known = new Map([...previous, ...request.lost].map(page => [page.id, page]));
    const ids = [...new Set([...request.lost.map(page => page.id), ...preview.missing])];
    show({ ...request, preview, checked: preview.optional.filter(page => page.checked).map(page => page.id),
        lost: ids.map(id => ({ id, title: known.get(id)?.title ?? "" })), busy: false, error: "" });
}

export async function restorePages(ids: string[], source: HistorySource): Promise<boolean> {
    if (!ids.length || starting || current) return false;
    starting = true;
    try {
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- This is a snapshot for the restore request.
        const selected = [...new Set(ids)];
        const result = await write(() => window.api.pages.restoreRelated(selected, source));
        if (result.status === "saved") return true;
        return new Promise(resolve => {
            const { preview } = result;
            applyPreview({ operation: { ids: selected, source, resolve }, preview, checked: [], lost: [], busy: false, error: "" }, preview);
        });
    }
    finally {
        starting = false;
    }
}

export async function checkRestorePage(id: string, checked: boolean): Promise<void> {
    const request = current;
    if (!request || request.busy) return;
    if (checked === request.checked.includes(id)) return;
    const selected = checked ? [...request.checked, id] : request.checked.filter(page => page !== id);
    const { operation: { ids, source } } = request;
    show({ ...request, checked: selected, busy: true, error: "" });
    try {
        const result = await window.api.pages.restoreRelated(ids, source, { checked: selected, previewOnly: true });
        if (result.status === "confirmation") applyPreview(request, result.preview);
        else complete(request, true);
    }
    catch (error) {
        show({ ...request, error: i18n.failure(error) });
    }
}

function complete(request: Request, restored: boolean): void {
    show(null);
    request.operation.resolve(restored);
}

export function cancelRestore(): void {
    const request = current;
    if (request && !request.busy) complete(request, false);
}

export async function submitRestore(): Promise<void> {
    const request = current;
    if (!request || request.busy) return;
    const { operation: { ids, source }, checked, preview } = request;
    show({ ...request, busy: true, error: "" });
    try {
        const result = await write(() => window.api.pages.restoreRelated(ids, source, { checked, token: preview.token }));
        if (result.status === "confirmation") applyPreview(request, result.preview);
        else complete(request, true);
    }
    catch (error) {
        show({ ...request, error: i18n.failure(error) });
    }
}