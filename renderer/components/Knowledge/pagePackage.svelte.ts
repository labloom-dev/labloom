import { type AttachmentProblem } from "../../../shared/workspace/backup";
import { type PackageImportResult, type PackagePreview, type PackageRange, type PackageSelection } from "../../../shared/pagePackage/ipc";
import { copyData } from "../copyData";
import { openDestination, openPage } from "../layout/navigation";
import * as libraryImport from "./libraryImport.svelte";
import { saveAll, write } from "./pageSessions";
import { rangeChoices } from "./pagePackageRange";
import * as i18n from "../../i18n.svelte";

type ExportScope = {
    kind: "export";
    input: PackageSelection;
    range?: PackageRange;
    choices: PackageRange["pages"];
    pending: boolean;
    error: i18n.ErrorValue;
};

type State = ExportScope | { kind: "missing"; input: PackageSelection; files: AttachmentProblem[]; error: i18n.ErrorValue }
    | { kind: "preview"; preview: PackagePreview; pending: boolean }
    | { kind: "invalid"; errors: Extract<PackageImportResult, { status: "invalid" }>["errors"] }
    | { kind: "removed"; values: Extract<PackageImportResult, { status: "imported" }>["removed"] };

let current = $state.raw<State | null>(null);
let running = false, generation = 0;

export function pagePackageDialog(): State | null {
    return current;
}

export function supportsPagePackage(page: { kind: string; attributes: { deleted?: unknown } }): boolean {
    return page.kind !== "feed" && !page.attributes.deleted;
}

export function resetPagePackage(): void {
    generation++;
    running = false;
    current = null;
}

export async function closePagePackage(): Promise<void> {
    const state = current;
    if (!state || state.kind === "preview" && state.pending) return;
    resetPagePackage();
    if (state?.kind === "preview") await window.api.pagePackage.discard(state.preview.token);
}

export async function choosePagePackage(ids: string[]): Promise<void> {
    if (current || running || !ids.length) return;
    const request = ++generation;
    running = true;
    try {
        if (!await saveAll() || generation !== request) return;
        const input: PackageSelection = { ids: ids.slice(), depth: 0, excluded: [] };
        const state: ExportScope = { kind: "export", input, choices: [], pending: true, error: "" };
        await readScope(state, input);
    }
    finally {
        if (generation === request) running = false;
    }
}

async function readScope(state: ExportScope, input: PackageSelection): Promise<void> {
    const next = { ...state, input, pending: true, error: "" as const };
    current = next;
    try {
        const range = await window.api.pagePackage.range(copyData(input));
        if (current === next) current = { ...next, range, choices: rangeChoices(range, next.choices, input.excluded), pending: false };
    }
    catch (error) {
        if (current === next) current = { ...next, range: undefined, pending: false, error: i18n.failure(error) };
    }
}

export async function packageDepth(depth: PackageSelection["depth"]): Promise<void> {
    const state = current;
    if (state?.kind !== "export" || state.input.depth === depth) return;
    await readScope(state, { ...state.input, depth, excluded: [] });
}

export async function packageIncluded(id: string, include: boolean): Promise<void> {
    const state = current;
    if (state?.kind !== "export" || state.pending || state.input.excluded.includes(id) === !include) return;
    const excluded = include ? state.input.excluded.filter(value => value !== id) : [...state.input.excluded, id];
    await readScope(state, { ...state.input, excluded });
}

export async function exportPagePackage(): Promise<void> {
    const state = current;
    if (running || !state || state.kind !== "missing" && (state.kind !== "export" || state.pending || !state.range?.pages.length)) return;
    const request = ++generation;
    running = true;
    current = null;
    try {
        if (!await saveAll()) {
            if (generation === request) current = state;
            return;
        }
        if (generation !== request) return;
        const result = await window.api.pagePackage.save(copyData(state.input), state.kind === "missing");
        if (generation === request && result.status === "missing")
            current = { kind: "missing", input: state.input, files: result.missing, error: "" };
    }
    catch (error) {
        if (generation === request) current = { ...state, error: i18n.failure(error) };
    }
    finally {
        if (generation === request) running = false;
    }
}

function showImport(result: PackageImportResult): void {
    if (result.status === "preview") current = { kind: "preview", preview: result, pending: false };
    else if (result.status === "invalid") current = { kind: "invalid", errors: result.errors };
    else if (result.status === "imported") {
        if (result.roots.length === 1) openPage(result.roots[0], { currentGroup: true });
        else if (result.roots.length > 1) libraryImport.importedPages.set(openDestination("library").id, result.roots);
        current = result.removed.length ? { kind: "removed", values: result.removed } : null;
    }
    else current = null;
}

export async function openPagePackage(): Promise<void> {
    if (current || running) return;
    const request = ++generation;
    running = true;
    try {
        const result = await window.api.pagePackage.open();
        if (generation === request) showImport(result);
    }
    finally {
        if (generation === request) running = false;
    }
}

export async function importPagePackage(): Promise<void> {
    const state = current;
    if (state?.kind !== "preview" || state.pending) return;
    const { token } = state.preview, request = ++generation;
    current = { ...state, pending: true };
    try {
        const result = await write(() => window.api.pagePackage.confirm(token));
        if (generation === request) showImport(result);
    }
    catch (error) {
        await window.api.pagePackage.discard(token).catch(() => {});
        if (generation === request) current = { kind: "invalid", errors: [i18n.failure(error)] };
    }
}