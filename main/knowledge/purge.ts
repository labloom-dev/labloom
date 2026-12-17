import { type PurgeResult } from "../../shared/types/knowledge";
import * as workspace from "../workspaceState";
import { fingerprint } from "./attributes";
import { EditChanges } from "./changes";
import * as commit from "./commit";
import { reminderTimersDue } from "./events";
import * as data from "./records";
import * as retention from "./retention";

export function purge(ids: string[] | null, confirmation?: string): PurgeResult {
    workspace.requireWorkspace();
    return commit.run({ history: false, cleanup: true, confirmation }, context => {
        const plan = retention.purgePlan(ids);
        const token = fingerprint({ ids, ...plan });
        if (plan.pages.length && token !== confirmation) return { status: "confirmation", token, pages: plan.pages, links: plan.links };
        const pages = plan.pages.map(page => page.id);
        const selected = JSON.stringify(pages);
        const sources = pages.length ? data.statement(`SELECT p.id
            FROM json_each(?) j CROSS JOIN pages p ON p.id=j.value WHERE p.kind='feed'`).pluck().all(selected) as string[] : [];
        if (pages.length) {
            const members = data.statement(`SELECT DISTINCT l.source_id FROM json_each(?) j CROSS JOIN link_refs l
                ON l.target_kind='page' AND l.target_id=j.value WHERE l.source_kind='page' AND l.source_field='repeat_series'`).pluck().all(selected) as string[];
            if (members.length) {
                const unlink = new EditChanges();
                for (const member of members) unlink.attributes(member, { repeat_series: null }, [], true);
                context.persist(unlink);
            }
            data.statement("DELETE FROM pages WHERE id IN (SELECT value FROM json_each(?))").run(selected);
            context.after(reminderTimersDue);
        }
        const blocks = context.cleanup();
        context.invalidate([...pages.map(id => "page:" + id), ...blocks.map(id => "block:" + id)], true);
        context.change({ pages, blocks, backlinks: pages, purged: pages,
            ...(sources.length ? { kinds: Object.fromEntries(sources.map(id => [id, "feed" as const])) } : {}) });
        return { status: "deleted", pages, blocks };
    });
}