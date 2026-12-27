import { confirmationText, recycledPageNames } from "../../../shared/content/confirmation";
import { LabloomError } from "../../../shared/failure";
import { type AttributeDefinition } from "../../../shared/types/attributes";
import { type ChangePreview, type CommitResult } from "../../../shared/types/content";
import * as i18n from "../../i18n.svelte";

type PageGroup = { label: Parameters<typeof i18n.t>[0]; names: string[] };
type Request = {
    heading: () => string;
    text: () => string;
    groups: PageGroup[];
    // Pages that currently contain the deleted blocks, listed apart from the pages about to be recycled.
    owners: string[];
    danger: boolean;
    resolve: (value: boolean) => void;
};
export const confirmation = $state<{ current: Request | null }>({ current: null });
export function ask(heading: () => string, text: () => string, groups: PageGroup[] = [], danger = false, owners: string[] = []): Promise<boolean> {
    if (confirmation.current) return Promise.resolve(false);
    return new Promise(resolve => {
        confirmation.current = { heading, text, groups: groups.filter(group => group.names.length), owners, danger, resolve };
    });
}
export function answer(value: boolean): void {
    const request = confirmation.current;
    confirmation.current = null;
    request?.resolve(value);
}
export function confirmChange(preview: ChangePreview, heading = (): string => i18n.t(preview.sharedRemoval ? "editor.removeHere" : preview.deletedBlocks.length ? "dialog.deleteBlock" : "dialog.change")): Promise<boolean> {
    const { selected, owners } = preview;
    const names = recycledPageNames(preview);
    const groups: PageGroup[] = selected ? [
        { label: "dialog.selectedPages", names: preview.direct.filter(page => selected.includes(page.id)).map(page => page.title) },
        { label: "dialog.alsoRecycledPages", names: preview.recycled.filter(page => !selected.includes(page.id)).map(page => page.title) }
    ] : [{ label: owners?.length ? "dialog.recycledPages" : "dialog.affectedPages", names }];
    return ask(heading, () => [preview.sharedRemoval ? i18n.t("editor.removeSynced") : "",
        confirmationText(preview, i18n.t, names.length)].filter(Boolean).join("\n"), groups, false, owners?.map(page => page.title));
}
export async function confirmed(commit: (token?: string) => Promise<CommitResult>): Promise<boolean> {
    let result = await commit();
    while (result.status === "confirmation") {
        const { preview } = result;
        if (!await confirmChange(preview)) return false;
        result = await commit(preview.token);
    }
    return true;
}
export async function define(id: string, value: AttributeDefinition | null, expected?: AttributeDefinition): Promise<boolean> {
    let impact = await window.api.attributes.define(id, value, undefined, undefined, expected);
    while (impact) {
        if (impact.conversion) throw new LabloomError({ kind: "attribute-conversion-stale" });
        const { pages, recycled, token } = impact;
        if (!await ask(() => i18n.t("dialog.sharedAttribute"),
            () => i18n.t("dialog.attributeImpact") + (recycled?.length ? "\n" + i18n.t("dialog.attributeRecycle", { count: recycled.length }) : ""),
            [
                { label: "dialog.changedAttributePages", names: pages.map(page => page.title) },
                { label: "dialog.attributeRecycledPages", names: (recycled ?? []).map(page => page.title) }
            ], value === null)) return false;
        impact = await window.api.attributes.define(id, value, token, undefined, expected);
    }
    return true;
}