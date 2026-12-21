// The nightly job that rolls a yearly series over (ADMIN.md §4a, DATABASE.md "Creating the next edition").
// The day after an edition ends (on the venue's calendar) the next one is created, copying the name, category,
// address, cost, link, times, sources and picture. Its dates come from the series' date pattern (src/lib/series.ts).
// Only dates that never move (`fixed`) go live by themselves, and only while the setting allows it.
import { todayInTz } from '../lib/format';
import { planEdition, type DatePattern } from '../lib/series';

export interface RolledEdition {
  id: string;
  from: string;
  status: 'draft' | 'published';
}
export interface RollResult {
  created: RolledEdition[];
  failed: { id: string; error: string }[];
}

interface Candidate {
  id: string;
  series_id: string;
  edition_year: number;
  name: string;
  end_date: string | null;
  start_date: string | null;
  venue_tz: string;
  date_pattern: DatePattern;
  pattern_rule: string | null;
  usual_month: number | null;
}

// What the next edition keeps from the one before. Dates, status, repeats, notices and claims start afresh.
export const COPIED = [
  'kind',
  'name',
  'type_label',
  'category_id',
  'one_line',
  'country_id',
  'location_scope',
  'venue_name',
  'street',
  'street2',
  'locality',
  'admin_area',
  'postal_code',
  'latitude',
  'longitude',
  'map_url',
  'tz',
  'times_mode',
  'cost_text',
  'is_free',
  'official_url',
  'organiser_name',
  'image_key',
  'image_w',
  'image_h',
  'image_alt',
  'image_credit',
  'image_source',
  'image_source_note',
  'image_focus_x',
  'image_focus_y',
] as const;

async function autoPublishOn(db: D1Database): Promise<boolean> {
  const row = await db
    .prepare("SELECT value FROM settings WHERE key = 'auto_publish_fixed_editions'")
    .first<{ value: string }>();
  return (row?.value ?? '1') === '1';
}

async function freeId(db: D1Database, base: string): Promise<string> {
  for (let n = 1; n < 50; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    const taken = await db.prepare('SELECT 1 AS x FROM listings WHERE id = ?').bind(id).first();
    if (!taken) return id;
  }
  throw new Error('No free id for ' + base);
}

export async function createNextEditions(
  db: D1Database,
  now: Date = new Date(),
): Promise<RollResult> {
  const result: RollResult = { created: [], failed: [] };
  const autoPublish = await autoPublishOn(db);

  // The newest edition of each series, if it is on the site.
  const { results } = await db
    .prepare(
      `SELECT l.id, l.series_id, l.edition_year, l.name, l.start_date, l.end_date,
              COALESCE(l.tz, c.tz) AS venue_tz, s.date_pattern, s.pattern_rule, s.usual_month
       FROM listings l
       JOIN series s ON s.id = l.series_id
       JOIN countries c ON c.id = l.country_id
       WHERE l.status = 'published'
         AND COALESCE(l.end_date, l.start_date) IS NOT NULL
         AND l.edition_year = (SELECT MAX(edition_year) FROM listings WHERE series_id = l.series_id)
       ORDER BY l.series_id`,
    )
    .all<Candidate>();

  const stamp = now.toISOString();
  for (const old of results) {
    const last = (old.end_date ?? old.start_date)!;
    if (last >= todayInTz(old.venue_tz, now)) continue; // still on, or ends today

    try {
      const year = old.edition_year + 1;
      const calendar = (
        await db
          .prepare('SELECT year, start_date, end_date FROM calendar_dates WHERE series_id = ?')
          .bind(old.series_id)
          .all<{ year: number; start_date: string; end_date: string | null }>()
      ).results;
      const plan = planEdition(
        {
          date_pattern: old.date_pattern,
          pattern_rule: old.pattern_rule,
          usual_month: old.usual_month,
          calendar,
        },
        year,
      );
      const publish = plan.publish && autoPublish;
      const id = await freeId(db, `${old.series_id}-${year}`);
      const cols = [
        ...COPIED,
        'id',
        'series_id',
        'edition_year',
        'date_status',
        'start_date',
        'end_date',
        'status',
        'published_at',
        'created_at',
        'updated_at',
      ];
      const select = [...COPIED.map((c) => c), '?', '?', '?', '?', '?', '?', '?', '?', '?', '?'];
      await db.batch([
        db
          .prepare(
            `INSERT INTO listings (${cols.join(', ')}) SELECT ${select.join(', ')} FROM listings WHERE id = ?`,
          )
          .bind(
            id,
            old.series_id,
            year,
            plan.date_status,
            plan.start_date,
            plan.end_date,
            publish ? 'published' : 'draft',
            publish ? stamp : null,
            stamp,
            stamp,
            old.id,
          ),
        db
          .prepare(
            `INSERT INTO listing_sources (listing_id, url, domain, note, last_checked, is_primary)
             SELECT ?, url, domain, note, NULL, is_primary FROM listing_sources WHERE listing_id = ?`,
          )
          .bind(id, old.id),
        db
          .prepare(
            `INSERT INTO listing_times (listing_id, days, start_time, end_time, last_entry, sort)
             SELECT ?, days, start_time, end_time, last_entry, sort FROM listing_times WHERE listing_id = ?`,
          )
          .bind(id, old.id),
        db
          .prepare(
            `INSERT INTO audit_log (user_email, action, entity, entity_id, diff, created_at)
             VALUES ('system', 'create', 'listing', ?, ?, ?)`,
          )
          .bind(
            id,
            JSON.stringify({
              edition: [old.id, id],
              status: [null, publish ? 'published' : 'draft'],
            }),
            stamp,
          ),
      ]);
      result.created.push({ id, from: old.id, status: publish ? 'published' : 'draft' });
    } catch (error) {
      result.failed.push({
        id: old.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return result;
}

/** What the Cron Trigger runs. Never throws: a failure is logged and tomorrow's run tries again. */
export async function runNightly(env: { DB: D1Database }, now: Date = new Date()): Promise<void> {
  try {
    const r = await createNextEditions(env.DB, now);
    for (const e of r.created)
      console.log(`Next edition ${e.id} created from ${e.from} (${e.status}).`);
    for (const f of r.failed) console.error(`Next edition for ${f.id} failed: ${f.error}`);
  } catch (error) {
    console.error('Next-edition job failed:', error);
  }
}
