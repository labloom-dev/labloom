import { recurrenceMinutes } from "../../shared/content/timers";
import { type AttributeValue } from "../../shared/types/attributes";
import { type WorkspaceDatabase } from "../storage/database";

export function reconcileFeedTimer(db: WorkspaceDatabase, pageId: string, values: Record<string, AttributeValue>, now: number, reset: boolean, restoring: boolean): void {
    // Advance in the same transaction as the configuration. Failed writes leave old requests valid.
    const policy = db.$client.prepare(`INSERT INTO feed_schedule(source_id,revision) VALUES (?,1)
        ON CONFLICT(source_id) DO UPDATE SET revision=revision+1 RETURNING automatic,retry_after`).get(pageId) as {
        automatic: number; retry_after: number | null;
    };
    if (values.deleted) return;
    const enabled = values.feed_status === "enabled" && values.feed_refresh !== null && policy.automatic;
    if (!enabled) {
        db.$client.prepare("DELETE FROM timers WHERE page_id=? AND attr_id='feed_refresh'").run(pageId);
        return;
    }
    const interval = recurrenceMinutes(values.feed_refresh);
    if (interval === null) return;
    const previous = restoring ? db.$client.prepare("SELECT due_at FROM timers WHERE page_id=? AND attr_id='feed_refresh' AND lead_seconds=0").pluck().get(pageId) as number | null | undefined : null;
    const due = previous ?? (reset && values.feed_last_checked == null ? now : now + interval * 60);
    db.$client.prepare(`INSERT INTO timers(page_id,attr_id,lead_seconds,due_at) VALUES (?,'feed_refresh',0,?)
        ON CONFLICT(page_id,attr_id,lead_seconds) WHERE exact_at IS NULL DO UPDATE SET due_at=excluded.due_at`).run(pageId, Math.max(now, due, policy.retry_after ?? 0));
}