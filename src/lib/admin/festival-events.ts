// Events during a festival (ADMIN.md §5 and §4a): the festival's list of events, adding a new one with the
// festival, country and address filled in, and carrying last year's events over to the new edition.
import { COPIED } from '../../jobs/next-edition';
import { auditStatement } from './audit';
import { createDraft, randomId, type Failure } from './listing-service';

export interface FestivalEvent {
  id: string;
  name: string;
  type_label: string;
  status: 'draft' | 'published' | 'archived';
  date_status: 'confirmed' | 'expected' | 'tba';
  start_date: string | null;
  end_date: string | null;
  month_hint: number | null;
  /** Why it needs a re-check, or null. */
  recheck_reason: string | null;
}

/** The events that are during this festival, soonest first, each with its own freshness. */
export async function listFestivalEvents(
  db: D1Database,
  festivalId: string,
): Promise<FestivalEvent[]> {
  const { results } = await db
    .prepare(
      `SELECT l.id, l.name, l.type_label, l.status, l.date_status, l.start_date, l.end_date,
              COALESCE(l.typical_month, s.usual_month) AS month_hint, f.recheck_reason
       FROM listings l
       LEFT JOIN series s ON s.id = l.series_id
       LEFT JOIN v_listing_freshness f ON f.id = l.id
       WHERE l.festival_id = ? AND l.status <> 'archived'
       ORDER BY l.start_date IS NULL, l.start_date, l.name COLLATE NOCASE, l.id`,
    )
    .bind(festivalId)
    .all<FestivalEvent>();
  return results;
}

/**
 * A new draft event that starts with this festival, its country and its place filled in. A festival that covers
 * the whole country has no single place, so its events start as an area to fill in.
 */
export async function addEventDuring(
  db: D1Database,
  email: string,
  festivalId: string,
  now = new Date(),
): Promise<{ ok: true; id: string } | Failure> {
  const f = await db
    .prepare(
      `SELECT kind, status, country_id, location_scope, venue_name, street, street2, locality, admin_area,
              postal_code, latitude, longitude, map_url FROM listings WHERE id = ?`,
    )
    .bind(festivalId)
    .first<Record<string, string | number | null>>();
  if (!f) return { ok: false, status: 404, message: 'That festival doesn’t exist.' };
  if (f.kind !== 'festival') {
    return { ok: false, status: 409, message: 'Only a festival can have events during it.' };
  }
  if (f.status === 'archived') {
    return { ok: false, status: 409, message: 'This festival is archived. Restore it first.' };
  }
  const wholeCountry = f.location_scope === 'country';
  const made = await createDraft(
    db,
    email,
    {
      kind: 'event',
      festival_id: festivalId,
      country_id: f.country_id,
      location_scope: wholeCountry ? 'area' : f.location_scope,
      venue_name: wholeCountry ? '' : f.venue_name,
      street: f.street,
      street2: f.street2,
      locality: f.locality,
      admin_area: f.admin_area,
      postal_code: f.postal_code,
      latitude: f.latitude,
      longitude: f.longitude,
      map_url: f.map_url,
    },
    now,
  );
  return made.ok ? { ok: true, id: made.id } : made;
}

// ───────────────────────── carrying events over ─────────────────────────

export interface CarryItem {
  id: string;
  name: string;
  /** ready: can be carried now. done: already carried. waiting: its own next edition doesn't exist yet. */
  state: 'ready' | 'done' | 'waiting';
  /** How: 'link' moves its own next edition under this festival; 'copy' makes a new draft from it. */
  how: 'link' | 'copy';
  /** The edition to link, for 'link'. */
  target: string | null;
  note: string;
}
export interface CarryOver {
  fromId: string;
  fromYear: number;
  items: CarryItem[];
}

interface OldEvent {
  id: string;
  name: string;
  series_id: string | null;
  edition_year: number | null;
}

/** Last year's events of this festival's series, and what can be done with each. Null when there is nothing to offer. */
export async function carryOverFor(db: D1Database, festivalId: string): Promise<CarryOver | null> {
  const f = await db
    .prepare('SELECT kind, series_id, edition_year FROM listings WHERE id = ?')
    .bind(festivalId)
    .first<{ kind: string; series_id: string | null; edition_year: number | null }>();
  if (!f || f.kind !== 'festival' || !f.series_id || f.edition_year === null) return null;

  const prev = await db
    .prepare(
      `SELECT id, edition_year FROM listings WHERE series_id = ? AND edition_year < ?
       ORDER BY edition_year DESC LIMIT 1`,
    )
    .bind(f.series_id, f.edition_year)
    .first<{ id: string; edition_year: number }>();
  if (!prev) return null;

  const old = (
    await db
      .prepare(
        `SELECT id, name, series_id, edition_year FROM listings
         WHERE festival_id = ? AND status <> 'archived' ORDER BY start_date IS NULL, start_date, name`,
      )
      .bind(prev.id)
      .all<OldEvent>()
  ).results;
  if (old.length === 0) return null;

  const items: CarryItem[] = [];
  for (const e of old) {
    if (e.series_id && e.edition_year !== null) {
      const next = await db
        .prepare('SELECT id, festival_id FROM listings WHERE series_id = ? AND edition_year = ?')
        .bind(e.series_id, e.edition_year + 1)
        .first<{ id: string; festival_id: string | null }>();
      if (!next) {
        items.push({
          id: e.id,
          name: e.name,
          state: 'waiting',
          how: 'link',
          target: null,
          note: `Its ${e.edition_year + 1} edition isn’t created yet`,
        });
      } else if (next.festival_id === festivalId) {
        items.push({
          id: e.id,
          name: e.name,
          state: 'done',
          how: 'link',
          target: next.id,
          note: 'Carried over',
        });
      } else {
        items.push({
          id: e.id,
          name: e.name,
          state: 'ready',
          how: 'link',
          target: next.id,
          note: `Its ${e.edition_year + 1} edition will be during this festival`,
        });
      }
    } else {
      const copy = await db
        .prepare(
          `SELECT 1 AS x FROM listings WHERE festival_id = ? AND kind = 'event'
           AND lower(name) = lower(?) AND status <> 'archived'`,
        )
        .bind(festivalId, e.name)
        .first();
      items.push({
        id: e.id,
        name: e.name,
        state: copy ? 'done' : 'ready',
        how: 'copy',
        target: null,
        note: copy ? 'Carried over' : 'A new draft with dates to be announced',
      });
    }
  }
  return { fromId: prev.id, fromYear: prev.edition_year, items };
}

/** Carries the chosen events over (or all that are ready when `ids` is null). Returns what was done. */
export async function carryOver(
  db: D1Database,
  email: string,
  festivalId: string,
  ids: string[] | null,
  now = new Date(),
): Promise<{ ok: true; done: { id: string; how: 'link' | 'copy'; to: string }[] } | Failure> {
  const offer = await carryOverFor(db, festivalId);
  if (!offer) {
    return { ok: false, status: 404, message: 'There are no events to carry over.' };
  }
  const chosen = offer.items.filter((i) => i.state === 'ready' && (!ids || ids.includes(i.id)));
  if (ids && chosen.length !== new Set(ids).size) {
    return { ok: false, status: 409, message: 'One of those events can’t be carried over now.' };
  }
  const stamp = now.toISOString();
  const statements: D1PreparedStatement[] = [];
  const done: { id: string; how: 'link' | 'copy'; to: string }[] = [];

  for (const item of chosen) {
    if (item.how === 'link' && item.target) {
      statements.push(
        db
          .prepare('UPDATE listings SET festival_id = ?, updated_at = ? WHERE id = ?')
          .bind(festivalId, stamp, item.target),
        auditStatement(
          db,
          {
            email,
            action: 'update',
            entity: 'listing',
            entityId: item.target,
            diff: { festival_id: [null, festivalId] },
          },
          now,
        ),
      );
      done.push({ id: item.id, how: 'link', to: item.target });
    } else {
      const id = randomId();
      const cols = [
        ...COPIED,
        'id',
        'festival_id',
        'date_status',
        'typical_month',
        'status',
        'created_at',
        'updated_at',
      ];
      statements.push(
        db
          .prepare(
            `INSERT INTO listings (${cols.join(', ')})
             SELECT ${[...COPIED, '?', '?', "'tba'", `CAST(strftime('%m', start_date) AS INTEGER)`, "'draft'", '?', '?'].join(', ')}
             FROM listings WHERE id = ?`,
          )
          .bind(id, festivalId, stamp, stamp, item.id),
        db
          .prepare(
            `INSERT INTO listing_sources (listing_id, url, domain, note, last_checked, is_primary)
             SELECT ?, url, domain, note, NULL, is_primary FROM listing_sources WHERE listing_id = ?`,
          )
          .bind(id, item.id),
        db
          .prepare(
            `INSERT INTO listing_times (listing_id, days, start_time, end_time, last_entry, sort)
             SELECT ?, days, start_time, end_time, last_entry, sort FROM listing_times WHERE listing_id = ?`,
          )
          .bind(id, item.id),
        auditStatement(
          db,
          {
            email,
            action: 'create',
            entity: 'listing',
            entityId: id,
            diff: { carried_from: [null, item.id] },
          },
          now,
        ),
      );
      done.push({ id: item.id, how: 'copy', to: id });
    }
  }
  if (statements.length) await db.batch(statements);
  return { ok: true, done };
}
