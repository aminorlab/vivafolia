// Everything the listing editor screen needs from the database, in one place.
import { tzOffsetLabel } from '../format';
import { todayUtc } from '../months';
import { carryOverFor, listFestivalEvents } from './festival-events';
import { readListing } from './listing-service';
import { loadSettings } from './settings';

export interface CategoryOption {
  id: string;
  label: string;
  bg: string;
  ink: string;
  svg: string;
}
export interface CountryChoice {
  id: string;
  name: string;
  slug: string;
  tz: string;
  offset: string;
}
export interface FestivalChoice {
  id: string;
  name: string;
  label: string;
}
export interface ActivityItem {
  text: string;
  who: string;
  at: string;
}
/** One edition of a yearly listing, for the edition switch and the Past editions card. */
export interface EditionItem {
  id: string;
  year: number | null;
  /** 'On now · confirmed', 'Draft · to be announced'. */
  label: string;
  start_date: string | null;
  end_date: string | null;
  past: boolean;
  current: boolean;
}

export interface PlaceCount {
  name: string;
  inside: string;
  count: number;
}

const FIELD_WORDS: Record<string, string> = {
  name: 'name',
  type_label: 'type',
  category_id: 'category',
  festival_id: 'festival link',
  one_line: 'description',
  country_id: 'country',
  location_scope: 'location',
  venue_name: 'venue',
  street: 'address',
  street2: 'address',
  locality: 'city',
  admin_area: 'region',
  postal_code: 'postal code',
  latitude: 'map point',
  longitude: 'map point',
  map_url: 'map link',
  date_status: 'date status',
  start_date: 'dates',
  end_date: 'dates',
  typical_month: 'usual month',
  edition_year: 'edition year',
  times_mode: 'times',
  times: 'times',
  recurrence: 'repeats',
  change_status: 'notice',
  rescheduled_from: 'original date',
  when_override: 'dates text',
  cost_text: 'cost',
  is_free: 'free flag',
  official_url: 'official link',
  organiser_name: 'organiser',
  image: 'picture',
  sources: 'sources',
  series: 'every-year settings',
};

/** 'Changed name and dates' from an audit diff. */
function describe(action: string, diff: string | null): string {
  switch (action) {
    case 'create':
      return 'Created';
    case 'publish':
      return 'Published';
    case 'archive':
      return 'Archived';
    case 'restore':
      return 'Restored as a draft';
    case 'delete':
      return 'Deleted';
    case 'check':
      return 'Marked as checked';
    default: {
      let fields: string[];
      try {
        fields = Object.keys(JSON.parse(diff ?? '{}') as object);
      } catch {
        fields = [];
      }
      const words = [...new Set(fields.map((f) => FIELD_WORDS[f] ?? f))];
      if (words.length === 0) return 'Changed';
      const shown = words.slice(0, 3).join(', ');
      return `Changed ${shown}${words.length > 3 ? ` and ${words.length - 3} more` : ''}`;
    }
  }
}

const DATE_WORDS = {
  confirmed: 'confirmed',
  expected: 'expected',
  tba: 'to be announced',
} as const;

/** The small line under an edition's year: its state, then how sure the dates are. */
export function editionLabel(
  e: {
    status: 'draft' | 'published' | 'archived';
    date_status: keyof typeof DATE_WORDS;
    start_date: string | null;
    end_date: string | null;
  },
  today: string,
): string {
  const last = e.end_date ?? e.start_date;
  let state: string;
  if (e.status === 'draft') state = 'Draft';
  else if (e.status === 'archived') state = 'Archived';
  else if (last && last < today) state = 'Ended';
  else if (e.start_date && e.start_date <= today) state = 'On now';
  else state = 'Upcoming';
  return `${state} · ${DATE_WORDS[e.date_status]}`;
}

export async function loadEditorData(db: D1Database, id: string, me: string) {
  const read = await readListing(db, id);
  if (!read.ok) return null;

  const [categories, countries, festivals, audit] = await Promise.all([
    db
      .prepare('SELECT id, label, bg, ink, svg FROM categories ORDER BY sort')
      .all<CategoryOption>(),
    db
      .prepare('SELECT id, name, slug, tz, is_live FROM countries ORDER BY name')
      .all<{ id: string; name: string; slug: string; tz: string; is_live: number }>(),
    db
      .prepare(
        `SELECT id, name, edition_year FROM listings
         WHERE kind = 'festival' AND status <> 'archived' AND id <> ? ORDER BY name`,
      )
      .bind(id)
      .all<{ id: string; name: string; edition_year: number | null }>(),
    db
      .prepare(
        `SELECT user_email, action, diff, created_at FROM audit_log
         WHERE entity = 'listing' AND entity_id = ? ORDER BY id DESC LIMIT 6`,
      )
      .bind(id)
      .all<{ user_email: string; action: string; diff: string | null; created_at: string }>(),
  ]);

  const country = countries.results.find((c) => c.id === read.listing.country_id);
  const seriesId = await db
    .prepare('SELECT series_id FROM listings WHERE id = ?')
    .bind(id)
    .first<{ series_id: string | null }>();

  const editionRows = seriesId?.series_id
    ? (
        await db
          .prepare(
            `SELECT id, edition_year, status, date_status, start_date, end_date FROM listings
             WHERE series_id = ? ORDER BY edition_year DESC, id`,
          )
          .bind(seriesId.series_id)
          .all<{
            id: string;
            edition_year: number | null;
            status: 'draft' | 'published' | 'archived';
            date_status: keyof typeof DATE_WORDS;
            start_date: string | null;
            end_date: string | null;
          }>()
      ).results
    : [];
  const today = todayUtc();
  const editions: EditionItem[] = editionRows.map((e) => ({
    id: e.id,
    year: e.edition_year,
    label: editionLabel(e, today),
    start_date: e.start_date,
    end_date: e.end_date,
    past: (e.end_date ?? e.start_date ?? '9999') < today,
    current: e.id === id,
  }));

  const owner = seriesId?.series_id ? ['series_id', seriesId.series_id] : ['listing_id', id];
  const dedicated = await db
    .prepare(`SELECT status FROM dedicated_pages WHERE ${owner[0]} = ?`)
    .bind(owner[1])
    .first<{ status: 'draft' | 'published' }>();

  const isFestival = read.listing.kind === 'festival';
  const [events, carryOver] = isFestival
    ? await Promise.all([listFestivalEvents(db, id), carryOverFor(db, id)])
    : [[], null];

  const activity: ActivityItem[] = audit.results.map((a) => ({
    text: describe(a.action, a.diff),
    who: a.user_email === me ? 'you' : a.user_email,
    at: a.created_at,
  }));

  return {
    ...read,
    categories: categories.results,
    countries: countries.results.map((c): CountryChoice => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      tz: c.tz,
      offset: tzOffsetLabel(c.tz),
    })),
    festivals: festivals.results.map((f): FestivalChoice => ({
      id: f.id,
      name: f.name,
      label: f.edition_year ? `${f.name} · ${f.edition_year} edition` : f.name,
    })),
    activity,
    seriesId: seriesId?.series_id ?? null,
    /** The dedicated page behind this listing (or its series): none yet, a draft, or live in place of the automatic page. */
    dedicated: (dedicated?.status ?? 'none') as 'none' | 'draft' | 'published',
    /** Settings › Publishing: how recent a checked source has to be. */
    publishSourceDays: (await loadSettings(db)).publish_source_max_days!,
    editions,
    events,
    carryOver,
    lastBy: audit.results[0]?.user_email ?? null,
    /** The public address, when the listing is live on the site. */
    publicPath:
      read.status === 'published' && country?.is_live
        ? `/${country.slug}/${seriesId?.series_id ?? id}`
        : null,
  };
}

/** Cities (or regions) used by other listings in a country, with how many listings use each spelling. */
export async function placeCounts(
  db: D1Database,
  countryId: string,
  column: 'locality' | 'admin_area',
): Promise<PlaceCount[]> {
  const other = column === 'locality' ? 'admin_area' : 'locality';
  const { results } = await db
    .prepare(
      `SELECT ${column} AS name, MAX(${other}) AS inside, COUNT(*) AS count FROM listings
       WHERE country_id = ? AND ${column} <> '' AND status <> 'archived'
       GROUP BY ${column} ORDER BY count DESC, name LIMIT 60`,
    )
    .bind(countryId)
    .all<PlaceCount>();
  return results;
}
