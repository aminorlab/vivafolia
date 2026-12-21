// Editing a country: its details, the Live and Coming soon switches, and merging spellings of a city. Every write
// goes into one db.batch() with its audit row, like listings (ADMIN.md §6b).
import { auditStatement, diffOf } from './audit';
import {
  countryInputSchema,
  parseCountryInput,
  readyChecks,
  type CountryImage,
  type CountryInput,
  type ReadyCheck,
} from './country-input';
import { KEY_PATTERN } from './images';
import type { Failure } from './listing-service';

export interface CountryDetails {
  id: string;
  is_live: boolean;
  input: CountryInput;
  updated_at: string | null;
  counts: { festivals: number; events: number; drafts: number };
  checks: ReadyCheck[];
}

export interface CityRow {
  name: string;
  region: string;
  festivals: number;
  events: number;
  drafts: number;
  example: string;
}

export interface Suggestion {
  from: string;
  to: string;
  drafts: number;
  published: number;
}

export interface Change {
  text: string;
  who: string;
  at: string;
}

type Row = Record<string, string | number | null>;

function fail(status: Failure['status'], message: string, extra: Partial<Failure> = {}): Failure {
  return { ok: false, status, message, ...extra };
}

export async function loadCountry(db: D1Database, id: string): Promise<CountryDetails | null> {
  const row = await db.prepare('SELECT * FROM countries WHERE id = ?').bind(id).first<Row>();
  if (!row) return null;
  const counts = await db
    .prepare(
      `SELECT SUM(CASE WHEN status = 'published' AND kind = 'festival' THEN 1 ELSE 0 END) AS festivals,
              SUM(CASE WHEN status = 'published' AND kind = 'event' THEN 1 ELSE 0 END) AS events,
              SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS drafts
       FROM listings WHERE country_id = ?`,
    )
    .bind(id)
    .first<{ festivals: number | null; events: number | null; drafts: number | null }>();
  const last = await db
    .prepare(
      "SELECT created_at FROM audit_log WHERE entity = 'country' AND entity_id = ? ORDER BY id DESC LIMIT 1",
    )
    .bind(id)
    .first<{ created_at: string }>();
  // A photo that isn't one of ours (the sample ones) is shown as no photo until a real one is uploaded.
  const ours = typeof row.image_key === 'string' && KEY_PATTERN.test(row.image_key);
  const image: CountryImage | null = ours
    ? {
        key: row.image_key as string,
        w: Number(row.image_w ?? 1200),
        h: Number(row.image_h ?? 1),
        alt: String(row.image_alt ?? ''),
        credit: String(row.image_credit ?? ''),
        focus_x: Number(row.image_focus_x ?? 50),
        focus_y: Number(row.image_focus_y ?? 50),
      }
    : null;
  const input: CountryInput = {
    name: String(row.name),
    slug: String(row.slug),
    region: String(row.region),
    tz: String(row.tz),
    intro: String(row.intro ?? ''),
    image,
    coming_soon: row.coming_soon === 1,
  };
  const festivals = counts?.festivals ?? 0;
  const events = counts?.events ?? 0;
  return {
    id,
    is_live: row.is_live === 1,
    input,
    updated_at: last?.created_at ?? null,
    counts: { festivals, events, drafts: counts?.drafts ?? 0 },
    checks: readyChecks({ published: festivals + events, tz: input.tz, intro: input.intro, image }),
  };
}

export async function regionChoices(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare('SELECT DISTINCT region FROM countries ORDER BY region')
    .all<{ region: string }>();
  return results.map((r) => r.region);
}

export async function zoneChoices(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare('SELECT DISTINCT tz FROM countries ORDER BY tz')
    .all<{ tz: string }>();
  return results.map((r) => r.tz);
}

/** The last few changes to this country: who and when, in words. */
export async function recentChanges(db: D1Database, id: string): Promise<Change[]> {
  const { results } = await db
    .prepare(
      `SELECT action, diff, user_email, created_at FROM audit_log
       WHERE entity = 'country' AND entity_id = ? ORDER BY id DESC LIMIT 6`,
    )
    .bind(id)
    .all<{ action: string; diff: string | null; user_email: string; created_at: string }>();
  const FIELD: Record<string, string> = {
    name: 'Name',
    slug: 'Page address',
    region: 'Region',
    tz: 'Time zone',
    intro: 'Intro',
    coming_soon: '“Coming soon” page',
  };
  return results.map((r) => {
    const keys = r.diff ? Object.keys(JSON.parse(r.diff) as object) : [];
    let text: string;
    if (r.action === 'publish') text = 'Went live';
    else if (r.action === 'unpublish') text = 'Hidden';
    else if (r.action === 'merge') text = 'Merged city spellings';
    else if (keys.includes('image')) {
      const d = JSON.parse(r.diff!) as { image: [unknown, unknown] };
      text = d.image[1] ? (d.image[0] ? 'Photo replaced' : 'Photo added') : 'Photo removed';
    } else if (keys.length === 1) text = `${FIELD[keys[0]] ?? keys[0]} updated`;
    else text = 'Details updated';
    return { text, who: r.user_email, at: r.created_at };
  });
}

// ───────────────────────── saving ─────────────────────────

/** Saves the details of a country. `patch` holds only the fields that changed. */
export async function saveCountry(
  db: D1Database,
  email: string,
  id: string,
  patch: Record<string, unknown>,
  now: Date = new Date(),
): Promise<{ ok: true; slugChanged: boolean; oldSlug: string } | Failure> {
  const stored = await loadCountry(db, id);
  if (!stored) return fail(404, 'That country doesn’t exist.');
  const merged = { ...stored.input, ...patch };
  const parsed = parseCountryInput(merged);
  if (!parsed.ok) return fail(422, 'Some fields need fixing.', { errors: parsed.errors });
  const input = parsed.input;

  const errors: Record<string, string> = {};
  if (input.slug !== stored.input.slug) {
    if (stored.is_live) errors.slug = 'Hide the country before changing its page address.';
    else {
      const taken = await db
        .prepare('SELECT 1 AS x FROM countries WHERE slug = ? AND id <> ?')
        .bind(input.slug, id)
        .first();
      if (taken) errors.slug = 'Another country already uses this address.';
    }
  }
  if (stored.is_live && !input.intro.trim()) errors.intro = 'A live country needs an intro.';
  if (Object.keys(errors).length) return fail(422, 'Some fields need fixing.', { errors });
  if (input.coming_soon && stored.is_live) input.coming_soon = false; // going live turns it off

  const diff = diffOf({ ...stored.input }, { ...input });
  if (Object.keys(diff).length === 0)
    return { ok: true, slugChanged: false, oldSlug: stored.input.slug };

  const img = input.image;
  await db.batch([
    db
      .prepare(
        `UPDATE countries SET name = ?, slug = ?, region = ?, tz = ?, intro = ?, coming_soon = ?,
           image_key = ?, image_w = ?, image_h = ?, image_alt = ?, image_credit = ?,
           image_focus_x = ?, image_focus_y = ? WHERE id = ?`,
      )
      .bind(
        input.name,
        input.slug,
        input.region,
        input.tz,
        input.intro,
        input.coming_soon ? 1 : 0,
        img?.key ?? null,
        img?.w ?? null,
        img?.h ?? null,
        img ? img.alt : null,
        img ? img.credit : null,
        img?.focus_x ?? 50,
        img?.focus_y ?? 50,
        id,
      ),
    auditStatement(db, { email, action: 'update', entity: 'country', entityId: id, diff }, now),
  ]);
  return { ok: true, slugChanged: input.slug !== stored.input.slug, oldSlug: stored.input.slug };
}

/** Switches a country live or hidden. Going live needs the "Ready to be live" checks; hiding is always allowed. */
export async function setCountryLive(
  db: D1Database,
  email: string,
  id: string,
  live: boolean,
  now: Date = new Date(),
): Promise<{ ok: true; is_live: boolean; slug: string } | Failure> {
  const stored = await loadCountry(db, id);
  if (!stored) return fail(404, 'That country doesn’t exist.');
  if (stored.is_live === live) return { ok: true, is_live: live, slug: stored.input.slug };
  if (live) {
    const missing = stored.checks.filter((c) => !c.ok);
    if (missing.length) {
      return fail(422, `Not ready to go live yet: ${missing.map((c) => c.label).join(', ')}.`, {
        errors: { live: 'Finish the “Ready to be live” list first.' },
      });
    }
  }
  await db.batch([
    db
      .prepare(
        'UPDATE countries SET is_live = ?, coming_soon = CASE WHEN ? = 1 THEN 0 ELSE coming_soon END WHERE id = ?',
      )
      .bind(live ? 1 : 0, live ? 1 : 0, id),
    auditStatement(
      db,
      { email, action: live ? 'publish' : 'unpublish', entity: 'country', entityId: id },
      now,
    ),
  ]);
  return { ok: true, is_live: live, slug: stored.input.slug };
}

// ───────────────────────── cities ─────────────────────────

export async function loadCities(db: D1Database, id: string): Promise<CityRow[]> {
  const { results } = await db
    .prepare(
      `SELECT locality AS name, MAX(admin_area) AS region,
              SUM(CASE WHEN status = 'published' AND kind = 'festival' THEN 1 ELSE 0 END) AS festivals,
              SUM(CASE WHEN status = 'published' AND kind = 'event' THEN 1 ELSE 0 END) AS events,
              SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS drafts,
              MIN(name) AS example
       FROM listings
       WHERE country_id = ? AND status IN ('published', 'draft') AND location_scope <> 'country' AND locality <> ''
       GROUP BY locality ORDER BY (festivals + events) DESC, locality`,
    )
    .bind(id)
    .all<CityRow>();
  return results;
}

/** 'sapporo-shi' and 'Sapporo' are the same place; so are 'Zürich' and 'Zurich'. */
function squash(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[-\s](shi|ku|city|ken)$/, '')
    .replace(/[^a-z0-9]/g, '');
}

/** One edit apart (a typo): true for 'singapor' and 'singapore'. */
function oneApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.slice(i) === l.slice(i + 1);
}

/** Spellings that look like the same city, with the one that has more listings as the one to keep. */
export function duplicateSpellings(cities: CityRow[]): Suggestion[] {
  const out: Suggestion[] = [];
  const weight = (c: CityRow) => c.festivals + c.events + c.drafts * 0.5;
  for (let i = 0; i < cities.length; i++) {
    for (let j = i + 1; j < cities.length; j++) {
      const a = cities[i];
      const b = cities[j];
      const x = squash(a.name);
      const y = squash(b.name);
      if (x === y || (Math.min(x.length, y.length) >= 5 && oneApart(x, y))) {
        const [keep, drop] = weight(a) >= weight(b) ? [a, b] : [b, a];
        out.push({
          from: drop.name,
          to: keep.name,
          drafts: drop.drafts,
          published: drop.festivals + drop.events,
        });
      }
    }
  }
  return out;
}

/** Rewrites one spelling of a city to another on every listing in the country, and logs it. */
export async function mergeCity(
  db: D1Database,
  email: string,
  id: string,
  from: string,
  to: string,
  now: Date = new Date(),
): Promise<{ ok: true; changed: number; slug: string } | Failure> {
  const stored = await loadCountry(db, id);
  if (!stored) return fail(404, 'That country doesn’t exist.');
  const cities = await loadCities(db, id);
  const names = new Set(cities.map((c) => c.name));
  if (!from || !to || from === to || !names.has(from) || !names.has(to)) {
    return fail(422, 'Choose two spellings from this country’s cities.');
  }
  const stamp = now.toISOString();
  const [update] = await db.batch([
    db
      .prepare(
        'UPDATE listings SET locality = ?, updated_at = ? WHERE country_id = ? AND locality = ?',
      )
      .bind(to, stamp, id, from),
    auditStatement(
      db,
      { email, action: 'merge', entity: 'country', entityId: id, diff: { locality: [from, to] } },
      now,
    ),
  ]);
  return { ok: true, changed: update.meta.changes ?? 0, slug: stored.input.slug };
}

export { countryInputSchema };
