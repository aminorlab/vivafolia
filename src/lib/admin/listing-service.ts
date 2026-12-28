// Saving listings from the admin: create a draft, save changes, publish, archive, restore and delete.
// Every write goes into ONE db.batch() together with its audit row, so a change can never be saved without
// its log entry (and the other way round). Rules live in listing-input.ts; this file applies them and talks to D1.
import { todayUtc } from '../months';
import { auditStatement, diffOf, type AuditEntry } from './audit';
import { loadSettings } from './settings';
import {
  PLACEHOLDER_NAME,
  checksToErrors,
  coerceListingInput,
  parseListingInput,
  publishChecks,
  slugify,
  domainOf,
  isHttps,
  type Check,
  type FieldErrors,
  type ListingInput,
  type SeriesInput,
} from './listing-input';

export type Status = 'draft' | 'published' | 'archived';

export interface Failure {
  ok: false;
  status: 400 | 404 | 409 | 422;
  message: string;
  errors?: FieldErrors;
  checklist?: Check[];
  /** For a page that is already listed: the listing that uses it. */
  existing?: { id: string; name: string };
}

export interface Duplicate {
  id: string;
  name: string;
  start_date: string | null;
  status: Status;
}

export interface StoredListing {
  id: string;
  status: Status;
  series_id: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  input: ListingInput;
}

/** The listing columns the form controls. Pictures, claims and imports have their own screens. */
const COLUMNS = [
  'kind',
  'name',
  'type_label',
  'category_id',
  'festival_id',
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
  'date_status',
  'start_date',
  'end_date',
  'typical_month',
  'edition_year',
  'times_mode',
  'recurrence',
  'change_status',
  'rescheduled_from',
  'when_override',
  'cost_text',
  'is_free',
  'official_url',
  'organiser_name',
] as const;

type Row = Record<string, string | number | null>;

function fail(status: Failure['status'], message: string, extra: Partial<Failure> = {}): Failure {
  return { ok: false, status, message, ...extra };
}

// ───────────────────────── reading ─────────────────────────

export async function loadListing(db: D1Database, id: string): Promise<StoredListing | null> {
  const row = await db
    .prepare(
      `SELECT l.*, s.date_pattern, s.pattern_rule, s.usually_text, s.usual_month
       FROM listings l LEFT JOIN series s ON s.id = l.series_id WHERE l.id = ?`,
    )
    .bind(id)
    .first<Row>();
  if (!row) return null;
  const [times, sources, calendar] = await Promise.all([
    db
      .prepare(
        'SELECT days, start_time, end_time, last_entry FROM listing_times WHERE listing_id = ? ORDER BY sort, id',
      )
      .bind(id)
      .all(),
    db
      .prepare(
        'SELECT url, note, last_checked, is_primary FROM listing_sources WHERE listing_id = ? ORDER BY is_primary DESC, id',
      )
      .bind(id)
      .all(),
    db
      .prepare(
        'SELECT year, start_date, end_date, source_url FROM calendar_dates WHERE series_id = ? ORDER BY year',
      )
      .bind(row.series_id ?? '')
      .all<{ year: number; start_date: string; end_date: string | null; source_url: string }>(),
  ]);
  const input = {
    kind: row.kind,
    name: row.name,
    type_label: row.type_label,
    category_id: row.category_id,
    festival_id: row.festival_id,
    one_line: row.one_line,
    country_id: row.country_id,
    location_scope: row.location_scope,
    venue_name: row.venue_name,
    street: row.street,
    street2: row.street2,
    locality: row.locality,
    admin_area: row.admin_area,
    postal_code: row.postal_code,
    latitude: row.latitude,
    longitude: row.longitude,
    map_url: row.map_url,
    date_status: row.date_status,
    start_date: row.start_date,
    end_date: row.end_date,
    typical_month: row.typical_month,
    edition_year: row.edition_year,
    times_mode: row.times_mode,
    times: times.results,
    recurrence: row.recurrence,
    change_status: row.change_status,
    rescheduled_from: row.rescheduled_from,
    when_override: row.when_override,
    cost_text: row.cost_text,
    is_free: row.is_free === 1,
    official_url: row.official_url,
    organiser_name: row.organiser_name,
    image: row.image_key
      ? {
          key: row.image_key,
          w: row.image_w,
          h: row.image_h,
          alt: row.image_alt,
          credit: row.image_credit,
          source: row.image_source,
          source_note: row.image_source_note,
          focus_x: row.image_focus_x,
          focus_y: row.image_focus_y,
        }
      : null,
    sources: sources.results.map((s) => ({ ...s, is_primary: s.is_primary === 1 })),
    series: row.series_id
      ? {
          date_pattern: row.date_pattern,
          pattern_rule: row.pattern_rule,
          usually_text: row.usually_text,
          usual_month: row.usual_month,
          calendar: calendar.results,
        }
      : null,
  };
  return {
    id,
    status: row.status as Status,
    series_id: (row.series_id as string | null) ?? null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
    published_at: (row.published_at as string | null) ?? null,
    input: coerceListingInput(input),
  };
}

// ───────────────────────── checks that need the database ─────────────────────────

async function referenceErrors(db: D1Database, input: ListingInput): Promise<FieldErrors> {
  const errors: FieldErrors = {};
  const country = await db
    .prepare('SELECT 1 AS ok FROM countries WHERE id = ?')
    .bind(input.country_id)
    .first();
  if (!country) errors.country_id = 'Choose a country from the list.';
  if (input.category_id) {
    const cat = await db
      .prepare('SELECT 1 AS ok FROM categories WHERE id = ?')
      .bind(input.category_id)
      .first();
    if (!cat) errors.category_id = 'Choose a category from the list.';
  }
  if (input.festival_id) {
    const fest = await db
      .prepare('SELECT kind, country_id FROM listings WHERE id = ?')
      .bind(input.festival_id)
      .first<{ kind: string; country_id: string }>();
    if (!fest) errors.festival_id = 'That festival doesn’t exist.';
    else if (fest.kind !== 'festival') errors.festival_id = 'Choose a festival.';
  }
  return errors;
}

/** What a yearly listing's series row needs. The usual month falls back to the start date's or the usual month. */
function seriesMonth(input: ListingInput): number | null {
  const s = input.series;
  if (!s) return null;
  return (
    s.usual_month ??
    (input.start_date ? Number(input.start_date.slice(5, 7)) : null) ??
    input.typical_month
  );
}

function words(name: string): Set<string> {
  const stop = new Set(['the', 'a', 'an', 'of', 'at', 'in', 'and', 'festival', 'fest']);
  return new Set(
    slugify(name)
      .split('-')
      .filter((w) => w && !stop.has(w)),
  );
}

export function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return slugify(a) === slugify(b) ? 1 : 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / Math.min(x.size, y.size);
}

/**
 * Possible duplicates (ADMIN.md): same country, a start date within 3 days, and a similar name. Dates still to
 * come on either side need an almost identical name instead. A warning, never a block.
 */
export async function findDuplicates(
  db: D1Database,
  id: string | null,
  input: ListingInput,
): Promise<Duplicate[]> {
  const name = input.name.trim();
  if (!name || name === PLACEHOLDER_NAME) return [];
  const { results } = await db
    .prepare(
      `SELECT id, name, start_date, status FROM listings
       WHERE country_id = ? AND status <> 'archived' AND id <> ?`,
    )
    .bind(input.country_id, id ?? '')
    .all<Duplicate>();
  return results
    .filter((other) => looksLike(name, input.start_date, other.name, other.start_date))
    .slice(0, 5);
}

/** The duplicate rule for two listings of one country (the importer uses it too). */
export function looksLike(
  name: string,
  start: string | null,
  otherName: string,
  otherStart: string | null,
): boolean {
  const sim = similarity(name, otherName);
  if (start && otherStart) {
    const apart = Math.abs(Date.parse(start) - Date.parse(otherStart)) / 86_400_000;
    return apart <= 3 && sim >= 0.6;
  }
  return sim >= 0.9;
}

// ───────────────────────── writing ─────────────────────────

export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return 'draft-' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function rowOf(input: ListingInput): Row {
  const row: Row = {};
  for (const c of COLUMNS) {
    const v = input[c];
    row[c] = typeof v === 'boolean' ? (v ? 1 : 0) : (v ?? null);
  }
  // 'Cost' text and blank fields are stored as given; blank strings stay '' (the columns are NOT NULL DEFAULT '').
  for (const c of [
    'venue_name',
    'street',
    'street2',
    'locality',
    'admin_area',
    'postal_code',
    'map_url',
    'cost_text',
    'official_url',
    'one_line',
    'type_label',
  ] as const) {
    row[c] = (input[c] as string) ?? '';
  }
  // The picture is several columns; no picture clears them all.
  const img = input.image;
  row.image_key = img?.key ?? null;
  row.image_w = img?.w ?? null;
  row.image_h = img?.h ?? null;
  row.image_alt = img?.alt ?? '';
  row.image_credit = img?.credit ?? '';
  row.image_source = img?.source ?? null;
  row.image_source_note = img?.source_note ?? '';
  row.image_focus_x = img?.focus_x ?? 50;
  row.image_focus_y = img?.focus_y ?? 50;
  return row;
}

function childStatements(db: D1Database, id: string, input: ListingInput): D1PreparedStatement[] {
  const out: D1PreparedStatement[] = [
    db.prepare('DELETE FROM listing_times WHERE listing_id = ?').bind(id),
    db.prepare('DELETE FROM listing_sources WHERE listing_id = ?').bind(id),
  ];
  input.times.forEach((t, i) =>
    out.push(
      db
        .prepare(
          'INSERT INTO listing_times (listing_id, days, start_time, end_time, last_entry, sort) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(id, t.days, t.start_time, t.end_time, t.last_entry, i),
    ),
  );
  for (const s of input.sources) {
    out.push(
      db
        .prepare(
          'INSERT INTO listing_sources (listing_id, url, domain, note, last_checked, is_primary) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(id, s.url, domainOf(s.url), s.note, s.last_checked, s.is_primary ? 1 : 0),
    );
  }
  return out;
}

function seriesUpsert(
  db: D1Database,
  seriesId: string,
  input: ListingInput,
  create: boolean,
  now: string,
  email: string,
): D1PreparedStatement[] {
  const s = input.series!;
  const month = seriesMonth(input)!;
  const row = create
    ? db
        .prepare(
          'INSERT INTO series (id, country_id, date_pattern, pattern_rule, usually_text, usual_month, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(
          seriesId,
          input.country_id,
          s.date_pattern,
          s.pattern_rule,
          s.usually_text,
          month,
          now,
        )
    : db
        .prepare(
          'UPDATE series SET country_id = ?, date_pattern = ?, pattern_rule = ?, usually_text = ?, usual_month = ? WHERE id = ?',
        )
        .bind(input.country_id, s.date_pattern, s.pattern_rule, s.usually_text, month, seriesId);
  return [row, ...calendarStatements(db, seriesId, s.calendar, now, email)];
}

/** Makes the series' calendar dates match the list: removed years go, new ones are added, changed ones are replaced. */
function calendarStatements(
  db: D1Database,
  seriesId: string,
  rows: SeriesInput['calendar'],
  now: string,
  email: string,
): D1PreparedStatement[] {
  const years = rows.map((r) => r.year);
  return [
    db
      .prepare(
        `DELETE FROM calendar_dates WHERE series_id = ?${years.length ? ` AND year NOT IN (${years.map(() => '?').join(', ')})` : ''}`,
      )
      .bind(seriesId, ...years),
    // Who entered a row, and when, only changes when the row itself does.
    ...rows.map((r) =>
      db
        .prepare(
          `INSERT INTO calendar_dates (series_id, year, start_date, end_date, source_url, entered_by, entered_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (series_id, year) DO UPDATE SET start_date = excluded.start_date,
             end_date = excluded.end_date, source_url = excluded.source_url,
             entered_by = excluded.entered_by, entered_at = excluded.entered_at
           WHERE start_date IS NOT excluded.start_date OR end_date IS NOT excluded.end_date
             OR source_url IS NOT excluded.source_url`,
        )
        .bind(seriesId, r.year, r.start_date, r.end_date, r.source_url, email, now),
    ),
  ];
}

/** The year an edition belongs to: given, else the start date's, else this year. */
function editionYear(input: ListingInput, now: string): number {
  return (
    input.edition_year ??
    (input.start_date ? Number(input.start_date.slice(0, 4)) : Number(now.slice(0, 4)))
  );
}

function flat(input: ListingInput): Record<string, unknown> {
  return { ...input };
}

function auditOf(
  email: string,
  action: AuditEntry['action'],
  id: string,
  diff?: AuditEntry['diff'],
): AuditEntry {
  return { email, action, entity: 'listing', entityId: id, diff };
}

/** Checks shared by create and save: the shape, then the database references and the yearly month. */
async function validate(
  db: D1Database,
  id: string | null,
  raw: unknown,
): Promise<{ ok: true; input: ListingInput } | Failure> {
  const parsed = parseListingInput(raw, id);
  if (!parsed.ok) return fail(422, 'Some fields need fixing.', { errors: parsed.errors });
  const input = parsed.input;
  const errors = await referenceErrors(db, input);
  if (input.series && seriesMonth(input) === null) {
    errors['series.usual_month'] = 'Choose the usual month.';
  }
  if (Object.keys(errors).length) return fail(422, 'Some fields need fixing.', { errors });
  return { ok: true, input };
}

export type Saved = {
  ok: true;
  id: string;
  updated_at: string;
  duplicates: Duplicate[];
  checklist: Check[];
};

/** The owner's publishing rules (Settings › Publishing). */
async function publishRules(db: D1Database) {
  const s = await loadSettings(db);
  return { sourceDays: s.publish_source_max_days!, duplicates: s.duplicate_warning === 1 };
}

async function savedInfo(
  db: D1Database,
  id: string,
  input: ListingInput,
  updated_at: string,
  today: string,
): Promise<Saved> {
  const rules = await publishRules(db);
  return {
    ok: true,
    id,
    updated_at,
    duplicates: rules.duplicates ? await findDuplicates(db, id, input) : [],
    checklist: publishChecks(input, today, rules.sourceDays),
  };
}

/** Where a new draft comes from: a CSV import (its id), and the yearly series it joins instead of starting one. */
export interface DraftOptions {
  id?: string;
  importId?: number | null;
  joinSeriesId?: string | null;
}

/**
 * The statements that write one new draft (its row, series, times and sources), not yet run. Used for a single new
 * draft and, many at a time in one batch, by the CSV import.
 */
export function draftStatements(
  db: D1Database,
  email: string,
  input: ListingInput,
  stamp: string,
  opts: DraftOptions = {},
): { id: string; statements: D1PreparedStatement[] } {
  const id = opts.id ?? randomId();
  const row: Row = { id, status: 'draft', ...rowOf(input), created_at: stamp, updated_at: stamp };
  if (opts.importId) row.import_id = opts.importId;
  const statements: D1PreparedStatement[] = [];
  if (input.series) {
    const seriesId = opts.joinSeriesId ?? randomId();
    row.series_id = seriesId;
    row.edition_year = editionYear(input, stamp);
    if (!opts.joinSeriesId)
      statements.push(...seriesUpsert(db, seriesId, input, true, stamp, email));
  }
  const cols = Object.keys(row);
  statements.push(
    db
      .prepare(
        `INSERT INTO listings (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      )
      .bind(...cols.map((c) => row[c] ?? null)),
    ...childStatements(db, id, input),
  );
  return { id, statements };
}

/**
 * A new draft. Needs only a kind and a country; the name starts as "Untitled draft". The address on the site
 * (the id) is chosen from the name when it is first published, so it can follow whatever the name becomes.
 */
export async function createDraft(
  db: D1Database,
  email: string,
  raw: Record<string, unknown>,
  now: Date = new Date(),
): Promise<Saved | Failure> {
  const withName = {
    ...raw,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : PLACEHOLDER_NAME,
  };
  const checked = await validate(db, null, withName);
  if (!checked.ok) return checked;
  const input = checked.input;
  const stamp = now.toISOString();
  const { id, statements } = draftStatements(db, email, input, stamp);
  statements.push(auditStatement(db, auditOf(email, 'create', id), now));
  await db.batch(statements);
  return savedInfo(db, id, input, stamp, todayUtc(now));
}

/**
 * Saves changes to a listing. `patch` holds only the fields that changed (the editor autosaves one field at a
 * time); lists (times, sources) are replaced as a whole when sent. A draft needs only to be well-formed; a
 * published listing must stay complete, so a published listing can't be saved into an unfinished state.
 */
export async function saveListing(
  db: D1Database,
  email: string,
  id: string,
  patch: Record<string, unknown>,
  opts: { ifUpdatedAt?: string; now?: Date; action?: 'update' | 'undo' } = {},
): Promise<Saved | Failure> {
  const now = opts.now ?? new Date();
  const stored = await loadListing(db, id);
  if (!stored) return fail(404, 'That listing doesn’t exist.');
  if (stored.status === 'archived')
    return fail(409, 'This listing is archived. Restore it to edit it.');
  if (opts.ifUpdatedAt && opts.ifUpdatedAt !== stored.updated_at) {
    return fail(409, 'Someone else changed this listing. Reload to see their changes.');
  }

  const merged: Record<string, unknown> = { ...stored.input };
  for (const key of Object.keys(patch)) merged[key] = patch[key];
  if (stored.status === 'draft' && typeof merged.name === 'string' && !merged.name.trim()) {
    merged.name = PLACEHOLDER_NAME;
  }
  const checked = await validate(db, id, merged);
  if (!checked.ok) return checked;
  const input = checked.input;
  const today = todayUtc(now);

  if (stored.status === 'published') {
    const checks = publishChecks(input, today, (await publishRules(db)).sourceDays);
    if (checks.some((c) => !c.ok)) {
      return fail(422, 'A published listing has to stay complete.', {
        errors: checksToErrors(checks),
        checklist: checks,
      });
    }
    if (!input.series !== !stored.input.series) {
      return fail(422, 'A published listing can’t switch between one-off and yearly.', {
        errors: { series: 'Unpublish or archive it first.' },
      });
    }
  }

  const diff = diffOf(flat(stored.input), flat(input));
  if (Object.keys(diff).length === 0) {
    return savedInfo(db, id, input, stored.updated_at, today);
  }

  const stamp = now.toISOString();
  const statements: D1PreparedStatement[] = [];
  const row = rowOf(input);
  let seriesId = stored.series_id;
  let orphanedSeries: string | null = null;

  if (input.series) {
    row.edition_year = editionYear(input, stamp);
    if (seriesId) statements.push(...seriesUpsert(db, seriesId, input, false, stamp, email));
    else {
      seriesId = randomId();
      statements.push(...seriesUpsert(db, seriesId, input, true, stamp, email));
    }
  } else {
    row.edition_year = null;
    orphanedSeries = seriesId;
    seriesId = null;
  }
  row.series_id = seriesId;
  const cols = Object.keys(row);
  statements.push(
    db
      .prepare(
        `UPDATE listings SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
      )
      .bind(...cols.map((c) => row[c] ?? null), stamp, id),
    ...childStatements(db, id, input),
  );
  if (orphanedSeries) {
    statements.push(
      db
        .prepare(
          'DELETE FROM series WHERE id = ? AND NOT EXISTS (SELECT 1 FROM listings WHERE series_id = ?)',
        )
        .bind(orphanedSeries, orphanedSeries),
    );
  }
  statements.push(auditStatement(db, auditOf(email, opts.action ?? 'update', id, diff), now));
  await db.batch(statements);
  return savedInfo(db, id, input, stamp, today);
}

// Addresses that are admin screens or API routes, so a listing called "New" can never be unreachable.
const RESERVED = new Set(['new', 'start', 'api']);

async function freeAddress(db: D1Database, base: string): Promise<string> {
  // A listing id and a series id share the same address space on the site (/{country}/{id}).
  for (let n = 1; n < 100; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    if (RESERVED.has(candidate)) continue;
    const taken = await db
      .prepare(
        'SELECT 1 AS x FROM listings WHERE id = ? UNION ALL SELECT 1 FROM series WHERE id = ?',
      )
      .bind(candidate, candidate)
      .first();
    if (!taken) return candidate;
  }
  throw new Error('No free address for ' + base);
}

/** Moves a draft's children and references from its working id to its permanent one, inside one transaction. */
function renameStatements(
  db: D1Database,
  from: { id: string; series: string | null },
  to: { id: string; series: string | null },
): D1PreparedStatement[] {
  const s: D1PreparedStatement[] = [db.prepare('PRAGMA defer_foreign_keys = ON')];
  if (from.series && to.series) {
    s.push(
      db.prepare('UPDATE series SET id = ? WHERE id = ?').bind(to.series, from.series),
      db
        .prepare('UPDATE listings SET series_id = ? WHERE series_id = ?')
        .bind(to.series, from.series),
      db
        .prepare('UPDATE calendar_dates SET series_id = ? WHERE series_id = ?')
        .bind(to.series, from.series),
      db
        .prepare('UPDATE dedicated_pages SET series_id = ? WHERE series_id = ?')
        .bind(to.series, from.series),
    );
  }
  for (const [table, col] of [
    ['listing_times', 'listing_id'],
    ['listing_sources', 'listing_id'],
    ['dedicated_pages', 'listing_id'],
    ['report_links', 'listing_id'],
    ['submissions', 'listing_id'],
    ['submissions', 'draft_listing_id'],
  ] as const) {
    s.push(db.prepare(`UPDATE ${table} SET ${col} = ? WHERE ${col} = ?`).bind(to.id, from.id));
  }
  s.push(db.prepare('UPDATE listings SET id = ? WHERE id = ?').bind(to.id, from.id));
  // After the id moves: a trigger checks that the festival an event points at exists.
  s.push(
    db.prepare('UPDATE listings SET festival_id = ? WHERE festival_id = ?').bind(to.id, from.id),
  );
  return s;
}

/**
 * Publishes a draft once every item in "Before you publish" is done. The first publish also gives the listing its
 * permanent address, taken from the name (and the year, for a yearly edition).
 */
export async function publishListing(
  db: D1Database,
  email: string,
  id: string,
  opts: { ifUpdatedAt?: string; now?: Date } = {},
): Promise<(Saved & { path_id: string }) | Failure> {
  const now = opts.now ?? new Date();
  const stored = await loadListing(db, id);
  if (!stored) return fail(404, 'That listing doesn’t exist.');
  if (stored.status === 'published') return fail(409, 'This listing is already published.');
  if (stored.status === 'archived') return fail(409, 'This listing is archived. Restore it first.');
  if (opts.ifUpdatedAt && opts.ifUpdatedAt !== stored.updated_at) {
    return fail(409, 'Someone else changed this listing. Reload to see their changes.');
  }
  const input = stored.input;
  const today = todayUtc(now);
  const checks = publishChecks(input, today, (await publishRules(db)).sourceDays);
  const errors = { ...(await referenceErrors(db, input)), ...checksToErrors(checks) };
  if (Object.keys(errors).length) {
    return fail(422, `Publish · ${checks.filter((c) => !c.ok).length} to fix`, {
      errors,
      checklist: checks,
    });
  }

  const stamp = now.toISOString();
  const statements: D1PreparedStatement[] = [];
  let finalId = id;
  let finalSeries = stored.series_id;
  if (id.startsWith('draft-')) {
    const base = slugify(input.name);
    if (stored.series_id) {
      finalSeries = await freeAddress(db, base);
      finalId = `${finalSeries}-${editionYear(input, stamp)}`;
      const clash = await db
        .prepare('SELECT 1 AS x FROM listings WHERE id = ?')
        .bind(finalId)
        .first();
      if (clash) finalId = `${finalSeries}-${editionYear(input, stamp)}-2`;
    } else {
      finalId = await freeAddress(db, base);
    }
    statements.push(
      ...renameStatements(
        db,
        { id, series: stored.series_id },
        { id: finalId, series: finalSeries },
      ),
    );
  }
  statements.push(
    db
      .prepare(
        "UPDATE listings SET status = 'published', published_at = ?, updated_at = ? WHERE id = ?",
      )
      .bind(stamp, stamp, finalId),
    auditStatement(
      db,
      auditOf(email, 'publish', finalId, {
        status: ['draft', 'published'],
        ...(finalId !== id ? { id: [id, finalId] } : {}),
      }),
      now,
    ),
  );
  await db.batch(statements);
  return {
    ...(await savedInfo(db, finalId, input, stamp, today)),
    path_id: finalSeries ?? finalId,
  };
}

async function setStatus(
  db: D1Database,
  email: string,
  id: string,
  allowed: Status[],
  next: Status,
  action: AuditEntry['action'],
  now: Date,
  tooLate: string,
): Promise<{ ok: true; id: string } | Failure> {
  const row = await db
    .prepare('SELECT status FROM listings WHERE id = ?')
    .bind(id)
    .first<{ status: Status }>();
  if (!row) return fail(404, 'That listing doesn’t exist.');
  if (!allowed.includes(row.status)) return fail(409, tooLate);
  const stamp = now.toISOString();
  await db.batch([
    db.prepare('UPDATE listings SET status = ?, updated_at = ? WHERE id = ?').bind(next, stamp, id),
    auditStatement(db, auditOf(email, action, id, { status: [row.status, next] }), now),
  ]);
  return { ok: true, id };
}

/** Takes a listing off the site but keeps its history. For removal requests. */
export function archiveListing(db: D1Database, email: string, id: string, now = new Date()) {
  return setStatus(
    db,
    email,
    id,
    ['draft', 'published'],
    'archived',
    'archive',
    now,
    'This listing is already archived.',
  );
}

/** Brings an archived listing back as a draft, to be checked and published again. */
export function restoreListing(db: D1Database, email: string, id: string, now = new Date()) {
  return setStatus(
    db,
    email,
    id,
    ['archived'],
    'draft',
    'restore',
    now,
    'Only archived listings can be restored.',
  );
}

/** Deletes a draft for good. Published listings are archived instead, so their history stays. */
export async function deleteDraft(
  db: D1Database,
  email: string,
  id: string,
  now = new Date(),
): Promise<{ ok: true; id: string } | Failure> {
  const stored = await loadListing(db, id);
  if (!stored) return fail(404, 'That listing doesn’t exist.');
  if (stored.status !== 'draft') {
    return fail(409, 'Only drafts can be deleted. Archive a published listing instead.');
  }
  const inUse = await db
    .prepare('SELECT COUNT(*) AS n FROM listings WHERE festival_id = ?')
    .bind(id)
    .first<{ n: number }>();
  if (inUse && inUse.n > 0) {
    return fail(409, 'Events are listed during this festival. Move or delete them first.');
  }
  const statements = [
    db
      .prepare('UPDATE submissions SET draft_listing_id = NULL WHERE draft_listing_id = ?')
      .bind(id),
    db.prepare('DELETE FROM listing_times WHERE listing_id = ?').bind(id),
    db.prepare('DELETE FROM listing_sources WHERE listing_id = ?').bind(id),
    db.prepare('DELETE FROM listings WHERE id = ?').bind(id),
  ];
  if (stored.series_id) {
    statements.push(
      db
        .prepare(
          'DELETE FROM series WHERE id = ? AND NOT EXISTS (SELECT 1 FROM listings WHERE series_id = ?)',
        )
        .bind(stored.series_id, stored.series_id),
    );
  }
  statements.push(
    auditStatement(db, auditOf(email, 'delete', id, { name: [stored.input.name, null] }), now),
  );
  await db.batch(statements);
  return { ok: true, id };
}

/** A listing with everything the editor needs: the fields, the checklist, and possible duplicates. */
export async function readListing(
  db: D1Database,
  id: string,
  now: Date = new Date(),
): Promise<
  | {
      ok: true;
      id: string;
      status: Status;
      updated_at: string;
      published_at: string | null;
      listing: ListingInput;
      checklist: Check[];
      duplicates: Duplicate[];
    }
  | Failure
> {
  const stored = await loadListing(db, id);
  if (!stored) return fail(404, 'That listing doesn’t exist.');
  const rules = await publishRules(db);
  return {
    ok: true,
    id,
    status: stored.status,
    updated_at: stored.updated_at,
    published_at: stored.published_at,
    listing: stored.input,
    checklist: publishChecks(stored.input, todayUtc(now), rules.sourceDays),
    duplicates: rules.duplicates ? await findDuplicates(db, id, stored.input) : [],
  };
}

// ───────────────────────── starting a listing ─────────────────────────

/** 'https://www.Example.com/Events/Lantern/?a=1#top' becomes 'example.com/events/lantern?a=1': for comparing pages. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, '').toLowerCase();
    return `${u.hostname.replace(/^www\./, '').toLowerCase()}${path}${u.search.toLowerCase()}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

/** The listing that already uses this page as its official link or as a source, if any. */
export async function findPageUser(
  db: D1Database,
  url: string,
): Promise<{ id: string; name: string; status: Status } | null> {
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  })();
  if (!host) return null;
  const like = `%${host.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
  const { results } = await db
    .prepare(
      `SELECT id, name, status, official_url AS url FROM listings WHERE official_url LIKE ? ESCAPE '\\'
       UNION ALL
       SELECT l.id, l.name, l.status, s.url FROM listing_sources s JOIN listings l ON l.id = s.listing_id
       WHERE s.url LIKE ? ESCAPE '\\'`,
    )
    .bind(like, like)
    .all<{ id: string; name: string; status: Status; url: string }>();
  const wanted = pageKey(url);
  const hit = results.find((r) => pageKey(r.url) === wanted);
  return hit ? { id: hit.id, name: hit.name, status: hit.status } : null;
}

const TLD_COUNTRY: Record<string, string> = {
  sg: 'sg',
  my: 'my',
  th: 'th',
  kr: 'kr',
  jp: 'jp',
  tw: 'tw',
};

/** A first guess at the country: the site's own country domain, else the country of the last listing edited. */
async function guessCountry(db: D1Database, url: string | null): Promise<string> {
  if (url) {
    const tld = new URL(url).hostname.split('.').pop() ?? '';
    const id = TLD_COUNTRY[tld];
    if (id) {
      const ok = await db.prepare('SELECT 1 AS x FROM countries WHERE id = ?').bind(id).first();
      if (ok) return id;
    }
  }
  const last = await db
    .prepare('SELECT country_id FROM listings ORDER BY updated_at DESC LIMIT 1')
    .first<{ country_id: string }>();
  return last?.country_id ?? 'sg';
}

/**
 * Step 1 of New listing. With a link: it must be https and not used by another listing, and becomes the official
 * link and the primary source, checked today. With no link ("Start blank") it makes an empty draft. Either way the
 * draft gets the kind and country chosen in step 1 (a festival and a guessed country if none were sent); both are changeable in step 2. Nothing is fetched.
 */
export async function startListing(
  db: D1Database,
  email: string,
  rawUrl: string | null,
  now: Date = new Date(),
  choice: { kind?: unknown; country_id?: unknown } = {},
): Promise<Saved | Failure> {
  const url = rawUrl?.trim() || null;
  if (url) {
    if (!isHttps(url)) {
      return fail(422, 'That link isn’t secure.', {
        errors: { url: 'The official page must start with https://' },
      });
    }
    const user = await findPageUser(db, url);
    if (user) {
      return fail(409, 'That page is already listed.', {
        errors: { url: `Already used by “${user.name || 'Untitled draft'}”.` },
        existing: { id: user.id, name: user.name },
      });
    }
  }
  // The kind and country chosen in step 1; if either is missing, a festival and a guessed country.
  const draft: Record<string, unknown> = {
    kind: choice.kind === 'event' ? 'event' : 'festival',
    country_id:
      typeof choice.country_id === 'string' && choice.country_id
        ? choice.country_id
        : await guessCountry(db, url),
  };
  if (url) {
    draft.official_url = url;
    draft.sources = [
      { url, note: null, last_checked: now.toISOString().slice(0, 10), is_primary: true },
    ];
  }
  return createDraft(db, email, draft, now);
}
