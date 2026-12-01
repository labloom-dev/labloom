import { type KnowledgeChange } from "../../../shared/types/content";
import { pendingWrites } from "../Knowledge/writeTracker";
import { LabloomError } from "../../../shared/failure";

export type TabView = {
    changed(change: KnowledgeChange): string[];
    read(ids: string[], initial: boolean): Promise<void>;
    pending?(): boolean;
    flush?(): Promise<boolean>;
    ready?(): void;
};
type Visit = {
    view: TabView;
    ids: Set<string>;
    initial: boolean;
    blocked: boolean;
    reading?: Promise<boolean>;
};
type Departure = { id: string; done: Promise<boolean>; failed: boolean };

export type TabVisits = {
    register(id: string, view: TabView): () => void;
    changed(change: KnowledgeChange): void;
    refresh(id: string): void;
    focus(id: string | null): void;
    settled(id: string): Promise<boolean>;
};

export function createVisits(
    onLock: (id: string, locked: boolean) => void,
    onError: (problem: unknown) => void,
    onReadFailure?: (id: string) => void
): TabVisits {
    const views = new Map<string, Visit>();
    const departures = new Set<Departure>();
    let focused: string | null = null;

    function register(id: string, view: TabView): () => void {
        const visit: Visit = { view, ids: new Set(), initial: true, blocked: false };
        views.set(id, visit);
        void enter(id, visit, pendingWrites());
        return () => {
            if (views.get(id) === visit) {
                views.delete(id);
                onLock(id, false);
            }
        };
    }

    function changed(change: KnowledgeChange): void {
        for (const [id, visit] of views) {
            const ids = visit.view.changed(change);
            for (const object of ids) visit.ids.add(object);
            if (id === focused && visit.ids.size) void enter(id, visit);
        }
    }

    function refresh(id: string): void {
        const visit = views.get(id);
        if (!visit) return;
        visit.initial = true;
        if (focused === id) void enter(id, visit);
    }

    function focus(id: string | null): void {
        if (id === focused) return;
        const previous = focused;
        focused = null;
        if (previous) leave(previous);
        focused = id;
        if (id) {
            const next = views.get(id);
            if (next) void enter(id, next, pendingWrites());
        }
    }

    function leave(id: string): void {
        const visit = views.get(id);
        if (!visit?.view.pending?.()) return;
        const flush = async (): Promise<boolean> => {
            // This also orders buffered keys from a short visit A → B → C before C's read.
            if (visit.reading && !await visit.reading) return false;
            return await visit.view.flush?.() ?? true;
        };
        const done = flush().catch(problem => {
            onError(problem);
            return false;
        });
        const departure: Departure = { id, done, failed: false };
        departures.add(departure);
        void done.then(ok => {
            if (ok) departures.delete(departure);
            else departure.failed = true;
        });
    }

    function enter(id: string, visit: Visit, writes?: Promise<unknown>[]): Promise<boolean> | undefined {
        const previous = visit.reading;
        if (previous && !writes) return previous;
        // The author must be able to correct an invalid value after a failed save.
        const prior = [...departures].filter(d => !(d.failed && d.id === id));
        if (previous && !writes?.length && !prior.length) return previous;
        if (!writes?.length && !prior.length && !visit.initial && !visit.ids.size && !visit.blocked) return;
        visit.blocked = true;
        onLock(id, true);
        const read = async (): Promise<boolean> => {
            await Promise.all([previous, ...(writes ?? [])]);
            for (const departure of prior) {
                if (!await departure.done) {
                    const source = views.get(departure.id);
                    if (source?.view.flush && !await source.view.flush()) throw new LabloomError({ kind: "page-unsaved" });
                    departures.delete(departure);
                }
            }
            while (views.get(id) === visit && (visit.initial || visit.ids.size)) {
                const ids = [...visit.ids], initial = visit.initial;
                visit.ids.clear();
                visit.initial = false;
                try {
                    await visit.view.read(ids, initial);
                }
                catch (problem) {
                    visit.initial ||= initial;
                    for (const object of ids) visit.ids.add(object);
                    throw problem;
                }
            }
            if (views.get(id) === visit) {
                if (visit.reading === task) {
                    visit.reading = undefined;
                    visit.blocked = false;
                    onLock(id, false);
                }
                // A write can be waiting for keystrokes buffered during this read.
                visit.view.ready?.();
            }
            return true;
        };
        // Install the promise before any read can synchronously publish another change.
        const task = Promise.resolve().then(read).catch(problem => {
            if (visit.reading === task && views.get(id) === visit) {
                visit.reading = undefined;
                onReadFailure?.(id);
                onError(problem);
            }
            return false;
        });
        visit.reading = task;
        return task;
    }

    async function settled(id: string): Promise<boolean> {
        const visit = views.get(id);
        return !visit || (await enter(id, visit) ?? true);
    }

    return { register, changed, refresh, focus, settled };
}