import { derived, readable, toStore, type Readable } from "svelte/store";
import { type PageKind } from "../../../shared/types/content";
import * as i18n from "../../i18n.svelte";
import * as feedback from "../Knowledge/feedback.svelte";

type Heading = { title: string | undefined | null; kind: PageKind; series?: boolean };
const watched = new Map<string, { store: Readable<Heading>; publish: (title: string) => void }>();

export function publishTitle(id: string, title: string): void {
    watched.get(id)?.publish(title);
}

function heading(id: string): Readable<Heading> {
    return { subscribe: run => (watched.get(id)?.store ?? observe(id)).subscribe(run) };
}
export function pageTitle(id: string): Readable<string> {
    const labels = toStore(() => ({ loading: i18n.t("shell.page"), missing: i18n.t("shell.missing"), untitled: i18n.t("shell.untitled") }));
    return derived([heading(id), labels], ([page, text]) => page.title === undefined ? text.loading : page.title === null ? text.missing : page.title || text.untitled);
}
export function pageAppearance(id: string): Readable<Pick<Heading, "kind" | "series">> {
    return derived(heading(id), ({ kind, series }) => ({ kind, series }));
}

function observe(id: string): Readable<Heading> {
    const store = readable<Heading>({ title: undefined, kind: "editable" }, (_set, update) => {
        let revision = 0, edits = 0;
        async function refresh(): Promise<void> {
            const request = ++revision, before = edits;
            try {
                const query = { ids: [id], limit: 1 };
                const page = (await window.api.pages.list(query)).items[0]
                    ?? (await window.api.pages.list({ ...query, deleted: true })).items[0];
                if (request === revision) update(current => ({
                    title: before === edits ? page?.title ?? null : current.title, kind: page?.kind ?? current.kind, series: !!page?.attributes.repeat_rule
                }));
            }
            catch (problem) {
                if (request === revision) feedback.knowledgeState.error = i18n.failure(problem);
            }
        }
        watched.set(id, { store, publish: title => {
            edits++;
            update(current => ({ ...current, title }));
        } });
        const off = window.api.pages.onChanged(change => {
            if (change.titlePages?.includes(id) || change.purged?.includes(id) || change.kinds?.[id]) void refresh();
        });
        void refresh();
        return () => {
            revision++;
            off();
            watched.delete(id);
        };
    });
    return store;
}