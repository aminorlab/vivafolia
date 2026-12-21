// Re-check rules (ADMIN.md §4). The rules themselves live in the v_listing_freshness view; this file reads them,
// words them for the admin, and records "Checked today".
import { todayUtc } from '../months';
import { auditStatement } from './audit';
import type { Failure } from './listing-service';

/** How many listings need a re-check today (archived ones never do). */
export async function dueCount(db: D1Database): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM v_listing_freshness WHERE recheck_reason IS NOT NULL')
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** 'Checked today', 'Checked 1 day ago', 'Checked 12 days ago', or 'Not checked yet'. */
export function checkedLabel(days: number | null): string {
  if (days === null) return 'Not checked yet';
  if (days <= 0) return 'Checked today';
  return days === 1 ? 'Checked 1 day ago' : `Checked ${days} days ago`;
}

export interface Freshness {
  /** Why it needs a re-check, or null when it doesn't. */
  reason: string | null;
  /** Days since the newest check on any source; null when never checked. */
  days_since_check: number | null;
  /** Days since the primary source was checked; null when never. */
  days_since_primary: number | null;
  /** The primary source's address, for "Open source". */
  source_url: string | null;
}

export async function readFreshness(db: D1Database, id: string): Promise<Freshness | null> {
  const row = await db
    .prepare(
      `SELECT f.recheck_reason AS reason, f.days_since_check,
              CAST(julianday('now') - julianday((SELECT MAX(last_checked) FROM listing_sources
                WHERE listing_id = f.id AND is_primary = 1)) AS INTEGER) AS days_since_primary,
              (SELECT url FROM listing_sources WHERE listing_id = f.id
                ORDER BY is_primary DESC, id LIMIT 1) AS source_url
       FROM v_listing_freshness f WHERE f.id = ?`,
    )
    .bind(id)
    .first<Freshness>();
  return row ?? null;
}

/** The banner's second line: what was last checked, and what to do about it. */
export function bannerDetail(f: Freshness): string {
  const when =
    f.days_since_primary === null
      ? 'The primary source hasn’t been checked yet.'
      : f.days_since_primary <= 0
        ? 'Primary source last checked today.'
        : `Primary source last checked ${f.days_since_primary} ${f.days_since_primary === 1 ? 'day' : 'days'} ago.`;
  return `${when} Confirm the date, time and cost on the official site.`;
}

/** The banner's headline: 'Needs re-check · starts in 26 days'. */
export function bannerTitle(reason: string): string {
  return `Needs re-check · ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`;
}

/**
 * "Checked today": the primary source (or the first one) was looked at again. Doesn't touch the listing's own
 * `updated_at`, so a page open in the editor can still save.
 */
export async function markChecked(
  db: D1Database,
  email: string,
  id: string,
  now = new Date(),
): Promise<{ ok: true; id: string; checked: string } | Failure> {
  const listing = await db
    .prepare('SELECT status FROM listings WHERE id = ?')
    .bind(id)
    .first<{ status: string }>();
  if (!listing) return { ok: false, status: 404, message: 'That listing doesn’t exist.' };
  if (listing.status === 'archived') {
    return { ok: false, status: 409, message: 'Archived listings aren’t checked.' };
  }
  const source = await db
    .prepare(
      'SELECT id, last_checked FROM listing_sources WHERE listing_id = ? ORDER BY is_primary DESC, id LIMIT 1',
    )
    .bind(id)
    .first<{ id: number; last_checked: string | null }>();
  if (!source) {
    return { ok: false, status: 409, message: 'Add a source first, then mark it as checked.' };
  }
  const today = todayUtc(now);
  await db.batch([
    db.prepare('UPDATE listing_sources SET last_checked = ? WHERE id = ?').bind(today, source.id),
    auditStatement(
      db,
      {
        email,
        action: 'check',
        entity: 'listing',
        entityId: id,
        diff: { last_checked: [source.last_checked, today] },
      },
      now,
    ),
  ]);
  return { ok: true, id, checked: today };
}
