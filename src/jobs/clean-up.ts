// The nightly clean-up (Privacy, "How long I keep things"). Two promises are kept here, with the numbers from
// RETENTION in src/config/site.ts, the same ones the Privacy page prints:
//   1. Someone who unsubscribes from the organiser early-access list has their details deleted the next night after RETENTION.unsubscribeDays (a day), so within the
//      2 working days the Privacy page promises.
//   2. Messages from the forms (suggestions, corrections, removals, claims) are deleted 3 months (RETENTION.messageMonths) after they were
//      handled, along with the replies sent about them. A message that hasn't been handled is never deleted.
// Each run that deletes anything leaves one entry in the Audit log, by "system", with counts only, never names.
import { RETENTION } from '../config/site';
import { auditStatement } from '../lib/admin/audit';

const DAY_MS = 86_400_000;

export interface CleanUpResult {
  earlyAccess: number;
  messages: number;
}

/** The moment `months` calendar months before `now`, as an ISO timestamp. */
export function monthsBefore(now: Date, months: number): string {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString();
}

export async function cleanUp(db: D1Database, now: Date = new Date()): Promise<CleanUpResult> {
  const unsubscribedBefore = new Date(
    now.getTime() - RETENTION.unsubscribeDays * DAY_MS,
  ).toISOString();
  const handledBefore = monthsBefore(now, RETENTION.messageMonths);

  const early = await db
    .prepare(
      "SELECT COUNT(*) AS n FROM submissions WHERE type = 'early' AND unsubscribed_at IS NOT NULL AND unsubscribed_at <= ?",
    )
    .bind(unsubscribedBefore)
    .first<{ n: number }>();
  const messages = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM submissions
        WHERE type <> 'early' AND status IN ('done', 'rejected') AND handled_at IS NOT NULL AND handled_at <= ?`,
    )
    .bind(handledBefore)
    .first<{ n: number }>();
  const result = { earlyAccess: early?.n ?? 0, messages: messages?.n ?? 0 };
  if (!result.earlyAccess && !result.messages) return result;

  // Replies go with their message (ON DELETE CASCADE), and a draft made from a suggestion is left alone.
  const diff: Record<string, [unknown, unknown]> = {};
  if (result.earlyAccess) diff['Early-access sign-ups deleted'] = [result.earlyAccess, 0];
  if (result.messages) diff['Handled messages deleted'] = [result.messages, 0];
  await db.batch([
    db
      .prepare(
        "DELETE FROM submissions WHERE type = 'early' AND unsubscribed_at IS NOT NULL AND unsubscribed_at <= ?",
      )
      .bind(unsubscribedBefore),
    db
      .prepare(
        `DELETE FROM submissions
          WHERE type <> 'early' AND status IN ('done', 'rejected') AND handled_at IS NOT NULL AND handled_at <= ?`,
      )
      .bind(handledBefore),
    auditStatement(
      db,
      { email: 'system', action: 'delete', entity: 'submission', entityId: 'clean-up', diff },
      now,
    ),
  ]);
  return result;
}

/** What the Cron Trigger runs. Never throws: a failure is logged and tomorrow's run tries again. */
export async function runCleanUp(env: { DB: D1Database }, now: Date = new Date()): Promise<void> {
  try {
    const r = await cleanUp(env.DB, now);
    if (r.earlyAccess || r.messages) {
      console.log(
        `Clean-up: ${r.earlyAccess} early-access sign-ups and ${r.messages} handled messages deleted.`,
      );
    }
  } catch (error) {
    console.error('Clean-up job failed:', error);
  }
}
