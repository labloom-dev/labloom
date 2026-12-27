import { type PurgeResult } from "../../../shared/types/knowledge";
import * as confirmation from "./confirmation.svelte";
import * as i18n from "../../i18n.svelte";

export async function purgePages(ids: string[] | null): Promise<boolean> {
    const submit = (token?: string): Promise<PurgeResult> => ids === null ? window.api.pages.emptyTrash(token) : window.api.pages.purge(ids, token);
    let result = await submit();
    while (result.status === "confirmation") {
        const preview = result;
        const count = preview.pages.length;
        const text = (): string => i18n.t(count === 1 ? "dialog.purgeOne" : "dialog.purgeImpact", { count })
            + (preview.links ? "\n" + i18n.t("dialog.deletedLinks", { count: preview.links }) : "");
        const selected = ids === null ? null : new Set(ids);
        if (!await confirmation.ask(() => i18n.t("dialog.purge"), text, [
            { label: selected ? "dialog.selectedPages" : "dialog.affectedPages",
                names: preview.pages.filter(page => !selected || selected.has(page.id)).map(page => page.title) },
            { label: "dialog.alsoPurgedPages", names: preview.pages.filter(page => selected && !selected.has(page.id)).map(page => page.title) }
        ], true)) return false;
        result = await submit(result.token);
    }
    return true;
}