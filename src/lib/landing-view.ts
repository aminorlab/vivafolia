// The landing page's logic: what a row needs, the three picks (what / where / when), their URL form,
// filtering and counts. Plain functions used by the server (first render) AND the Vue island, so both agree.
import {
  categoryCounts,
  groupByMonth,
  type Group,
  matches,
  monthCounts,
  type Kind,
  type Meta,
  type MonthSlot,
} from './country-view';
import {
  formatDateLong,
  formatDateRange,
  formatDateShort,
  formatTimeRange,
  monthName,
} from './format';
import { displayName, placeShort, whenShort } from './listing-view';
import { appleMapLink, mapLink } from './maps';
import type { Country, PlaceRow, PublicListing } from './types';

/** A listing slimmed to what a landing row shows and the filters read. Also a `Meta`. */
export interface LandingRow extends Meta {
  path: string;
  name: string;
  type: string; // 'Lantern festival'
  festival: string | null; // the festival this event is during
  image: string | null; // the listing's uploaded photo (R2 key), if it has one
  oneLine: string;
  official: string; // the organiser's own page
  cost: string; // 'Free', 'Ticketed', 'See official site'
  map: string | null; // Google Maps link; null for country-wide listings
  appleMap: string | null;
  source: string; // 'From visitsingapore.com · checked 27 Nov 2026'
  start_date: string | null; // same as `start`; groupByMonth reads this name
  countrySlug: string;
  countryName: string;
  when: string; // '4 – 11 Feb 2027'
  title: string; // the name without the edition year: 'Sapporo Snow Festival'
  dates: string; // '17 Nov 2026 – 3 Jan 2027', 'Fri 22 Jan 2027': the dates as a list shows them
  rowWhen: string; // the dates, plus the time for a one-day listing with one time: 'Thu 24 Dec 2026 · 8 pm – 12:15 am (next day)'
  spot: string; // 'Orchard Road', 'Cheonggyecheon Stream, Seoul', 'Across Singapore'
  rowSource: string; // 'From visitkorea.or.kr · checked 27 Nov': no year while it is this year
  place: string; // 'Sapporo, Hokkaido' or 'Across Japan'
  notice: string; // 'Postponed', 'Cancelled' or ''
  scope: PublicListing['location_scope'];
  locality: string;
  area: string;
}

export interface RowSource {
  domain: string;
  last_checked: string | null;
}

/** 'From sapporo.travel · checked 27 Nov 2026': says plainly when nothing has been checked. */
export function sourceText(src: RowSource | null | undefined): string {
  if (!src) return 'Not checked yet';
  return `From ${src.domain} · ${src.last_checked ? 'checked ' + formatDateLong(src.last_checked) : 'not checked yet'}`;
}

/** The dates as a list shows them: both years when it crosses New Year, the weekday on a single day. */
export function datesOf(l: PublicListing): string {
  let when: string;
  if (l.start_date) {
    if (l.end_date && l.end_date !== l.start_date) {
      when =
        l.start_date.slice(0, 4) === l.end_date.slice(0, 4)
          ? `${formatDateShort(l.start_date, l.end_date)} ${l.end_date.slice(0, 4)}`
          : `${formatDateLong(l.start_date)} – ${formatDateLong(l.end_date)}`;
    } else {
      when = formatDateRange(l.start_date);
    }
  } else {
    when = l.usually_text ?? 'Dates not announced yet';
  }
  return l.date_status === 'expected' ? `Expected ${when}` : when;
}

/** Where, as a list shows it: the venue (or area) and its city when that isn't the country itself. */
export function spotOf(l: PublicListing): string {
  if (l.location_scope === 'country') return `Across ${l.country_name}`;
  const venue = l.venue_name.trim();
  const city = l.locality.trim();
  const parts = venue
    ? [venue, city && city !== l.country_name && city !== venue ? city : '']
    : [city, l.admin_area.trim()];
  return parts.filter((p, i, all) => p && all.indexOf(p) === i).join(', ');
}

/** 'From visitkorea.or.kr · checked 27 Nov': the year only when the check wasn't this year. */
export function rowSourceOf(src: RowSource | null | undefined, now: Date): string {
  if (!src) return 'Not checked yet';
  if (!src.last_checked) return `From ${src.domain} · not checked yet`;
  const same = src.last_checked.slice(0, 4) === String(now.getUTCFullYear());
  const when = same ? formatDateShort(src.last_checked) : formatDateLong(src.last_checked);
  return `From ${src.domain} · checked ${when}`;
}

export interface RowTime {
  start_time: string;
  end_time: string | null;
}

export function rowOf(
  l: PublicListing,
  src?: RowSource | null,
  time?: RowTime | null,
  now: Date = new Date(),
): LandingRow {
  const dates = datesOf(l);
  const oneDay = Boolean(l.start_date) && (!l.end_date || l.end_date === l.start_date);
  const withTime =
    oneDay && l.times_mode === 'start_end' && time
      ? `${dates} · ${formatTimeRange(time.start_time, time.end_time)}`
      : dates;
  return {
    title: l.name,
    dates,
    rowWhen: withTime,
    spot: spotOf(l),
    rowSource: rowSourceOf(src, now),
    id: l.id,
    path: l.path,
    name: displayName(l),
    type: l.type_label,
    festival: l.festival_id,
    image: l.image_key,
    oneLine: l.one_line,
    official: l.official_url,
    cost: l.cost_text,
    map: mapLink(l),
    appleMap: appleMapLink(l),
    source: sourceText(src),
    start: l.start_date,
    start_date: l.start_date,
    end: l.end_date ?? l.start_date,
    hint: l.month_hint,
    category: l.category_id,
    kind: l.kind as Kind,
    countrySlug: l.country_slug,
    countryName: l.country_name,
    when: whenShort(l),
    place: placeShort(l),
    notice:
      l.change_status === 'postponed'
        ? 'Postponed'
        : l.change_status === 'cancelled'
          ? 'Cancelled'
          : '',
    scope: l.location_scope,
    locality: l.locality,
    area: l.admin_area,
  };
}

export interface CountryOpt {
  slug: string;
  name: string;
  region: string;
  count: number;
}

/** A city or region someone can pick in the where panel. */
export interface PlaceOpt {
  kind: 'city' | 'region';
  slug: string; // 'sapporo'
  name: string; // 'Sapporo'
  countrySlug: string;
  countryName: string;
  upcoming: number;
}

export interface CategoryOpt {
  id: string;
  label: string;
  phrase: string; // 'light festivals', for the sentence
  bg: string;
  ink: string; // the date's colour on that background
  svg: string;
}

export type Where = { type: 'country' | 'place'; slug: string } | null;

export interface Picks {
  category: string | null;
  where: Where;
  month: number | null; // 1 to 12: the next time that month comes round
  kind: Kind | null; // the All / Festivals / Events switch
  festival: string | null; // a festival picked in the row: show it with the events during it
}

export const NO_PICKS: Picks = {
  category: null,
  where: null,
  month: null,
  kind: null,
  festival: null,
};

export const slugify = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** How each category reads in "Show me …"; any other category falls back to its lower-case label. */
const PHRASES: Record<string, string> = {
  lights: 'light festivals',
  street: 'street parties & parades',
  heritage: 'heritage festivals',
  cultural: 'arts & culture',
  music: 'music',
  fire: 'fire & fireworks',
  food: 'food',
  seasonal: 'seasonal festivals',
};
export const categoryPhrase = (id: string, label: string): string =>
  PHRASES[id] ?? label.toLowerCase();

/** Parse ?country=&place=&category=&month= leniently: anything unknown is ignored. Place wins over country. */
export function parsePicks(
  params: URLSearchParams,
  categoryIds: string[],
  countrySlugs: string[],
  placeSlugs: string[],
  festivalIds: string[] = [],
): Picks {
  const month = Number(params.get('month'));
  const category = params.get('category');
  const country = (params.get('country') ?? '').toLowerCase();
  const place = (params.get('place') ?? '').toLowerCase();
  const kind = params.get('kind');
  const festival = params.get('festival');
  let where: Where = null;
  if (placeSlugs.includes(place)) where = { type: 'place', slug: place };
  else if (countrySlugs.includes(country)) where = { type: 'country', slug: country };
  return {
    category: category && categoryIds.includes(category) ? category : null,
    where,
    month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : null,
    kind: kind === 'festival' || kind === 'event' ? kind : null,
    festival: festival && festivalIds.includes(festival) ? festival : null,
  };
}

/** '?country=japan&category=lights&month=2&kind=festival' (empty when nothing is picked). */
export function picksToQuery(p: Picks): string {
  const q = new URLSearchParams();
  if (p.where) q.set(p.where.type, p.where.slug);
  if (p.category) q.set('category', p.category);
  if (p.month) q.set('month', String(p.month));
  if (p.kind) q.set('kind', p.kind);
  if (p.festival) q.set('festival', p.festival);
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** Does a row sit in the picked country or city/region? Country-wide festivals count for any place in their country. */
export function inWhere(row: LandingRow, where: Where, places: PlaceOpt[]): boolean {
  if (!where) return true;
  if (where.type === 'country') return row.countrySlug === where.slug;
  const place = places.find((p) => p.slug === where.slug);
  if (!place) return false;
  const name = place.name.toLowerCase();
  return (
    row.locality.toLowerCase() === name ||
    row.area.toLowerCase() === name ||
    (row.scope === 'country' && row.countrySlug === place.countrySlug)
  );
}

/** The rows the picks leave, in the order given. */
export function visibleRows(
  rows: LandingRow[],
  picks: Picks,
  places: PlaceOpt[],
  slots: MonthSlot[],
): LandingRow[] {
  // A festival picked in the row shows itself and the events during it, whatever else is picked.
  if (picks.festival)
    return rows.filter((r) => r.id === picks.festival || r.festival === picks.festival);
  const f = { month: picks.month, category: picks.category, kind: picks.kind };
  return rows.filter((r) => inWhere(r, picks.where, places) && matches(r, f, slots));
}

/** Panel counts: the where pick applies to both, and each panel ignores its own pick. */
export function panelCounts(
  rows: LandingRow[],
  picks: Picks,
  places: PlaceOpt[],
  slots: MonthSlot[],
): { categories: Map<string, number>; months: number[]; countries: Map<string, number> } {
  const f = { month: picks.month, category: picks.category, kind: picks.kind };
  const inPlace = rows.filter((r) => inWhere(r, picks.where, places));
  const countries = new Map<string, number>();
  for (const r of rows.filter((x) => matches(x, f, slots)))
    countries.set(r.countrySlug, (countries.get(r.countrySlug) ?? 0) + 1);
  return {
    categories: categoryCounts(inPlace, f, slots),
    months: monthCounts(inPlace, f, slots),
    countries,
  };
}

/** The three changeable words of the sentence. */
export function sentenceWords(
  picks: Picks,
  categories: CategoryOpt[],
  countries: CountryOpt[],
  places: PlaceOpt[],
): { what: string; where: string; when: string } {
  const cat = categories.find((c) => c.id === picks.category);
  let where = 'anywhere';
  if (picks.where?.type === 'country')
    where = `in ${countries.find((c) => c.slug === picks.where!.slug)?.name ?? 'anywhere'}`;
  if (picks.where?.type === 'place')
    where = `in ${places.find((p) => p.slug === picks.where!.slug)?.name ?? 'anywhere'}`;
  return {
    what: cat ? cat.phrase : 'everything',
    where,
    when: picks.month ? `in ${monthName(picks.month)}` : 'coming up next',
  };
}

/**
 * The list's groups. Unpicked, listings sit under the month they start in. With a month picked there is one
 * group with everything on during that month, so a festival running 17 Nov to 3 Jan appears under December
 * and under January, never under a November heading the visitor didn't ask for.
 */
export function resultGroups(
  rows: LandingRow[],
  month: number | null,
  slots: MonthSlot[],
  today: string,
): Group<LandingRow>[] {
  const grouped = groupByMonth(rows, today);
  const slot = month ? slots.find((s) => s.month === month) : null;
  if (!slot) return grouped;
  const listings = grouped.flatMap((g) => g.listings);
  if (!listings.length) return [];
  return [
    {
      key: slot.from.slice(0, 7),
      title: `${monthName(slot.month)} ${slot.year}`,
      listings,
      running: 0,
      starting: 0,
    },
  ];
}

/** The five busiest cities for "Popular:" (regions are searchable but not suggested). */
export function popularCities(places: PlaceOpt[], n = 5): PlaceOpt[] {
  return places.filter((p) => p.kind === 'city').slice(0, n);
}

export interface Suggestion {
  type: 'country' | 'place';
  slug: string;
  label: string;
  sub: string; // 'Japan', 'Region · Japan', 'Country'
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');

/**
 * Autocomplete for the where search: cities, regions and countries whose name starts with, or has a word that
 * starts with, what was typed. Names that start with it come first, then busier places. At most `max`.
 */
export function suggest(
  query: string,
  countries: CountryOpt[],
  places: PlaceOpt[],
  max = 8,
): Suggestion[] {
  const q = plain(query.trim());
  if (!q) return [];
  const rank = (name: string): number => {
    const n = plain(name);
    if (n.startsWith(q)) return 0;
    return n.split(/[\s-]+/).some((w) => w.startsWith(q)) ? 1 : -1;
  };
  const found: (Suggestion & { r: number; w: number })[] = [];
  for (const c of countries) {
    const r = rank(c.name);
    if (r >= 0)
      found.push({ type: 'country', slug: c.slug, label: c.name, sub: 'Country', r, w: c.count });
  }
  const countryNames = new Set(countries.map((c) => plain(c.name)));
  for (const p of places) {
    if (countryNames.has(plain(p.name))) continue; // "Singapore" the country already covers "Singapore" the city
    const r = rank(p.name);
    if (r >= 0)
      found.push({
        type: 'place',
        slug: p.slug,
        label: p.name,
        sub: p.kind === 'region' ? `Region · ${p.countryName}` : p.countryName,
        r,
        w: p.upcoming,
      });
  }
  return found
    .sort((a, b) => a.r - b.r || b.w - a.w || a.label.localeCompare(b.label))
    .slice(0, max)
    .map(({ type, slug, label, sub }) => ({ type, slug, label, sub }));
}

/** Festivals for the row: the where / what / when picks apply; the All / Festivals / Events switch does not. */
export function festivalsFor(
  rows: LandingRow[],
  picks: Picks,
  places: PlaceOpt[],
  slots: MonthSlot[],
): LandingRow[] {
  const f = { month: picks.month, category: picks.category, kind: 'festival' as const };
  return rows.filter((r) => inWhere(r, picks.where, places) && matches(r, f, slots));
}

/** Events listed during a festival, for "2 events listed during it". */
export function eventsDuring(rows: LandingRow[], festivalId: string): number {
  return rows.filter((r) => r.festival === festivalId).length;
}

export interface ShownGroup<T> {
  key: string;
  title: string;
  listings: T[]; // only the ones shown
  total: number; // how many the group has
}

/** The first `shown` listings across the groups, in order, so "Show 20 more" just raises the number. */
export function sliceGroups<T>(
  groups: { key: string; title: string; listings: T[] }[],
  shown: number,
): ShownGroup<T>[] {
  const out: ShownGroup<T>[] = [];
  let left = shown;
  for (const g of groups) {
    if (left <= 0) break;
    out.push({
      key: g.key,
      title: g.title,
      listings: g.listings.slice(0, left),
      total: g.listings.length,
    });
    left -= g.listings.length;
  }
  return out;
}

/** '5 listings', or 'showing 5 of 6' while part of the group is still hidden. */
export function groupCountText(g: { listings: unknown[]; total: number }): string {
  if (g.listings.length < g.total) return `showing ${g.listings.length} of ${g.total}`;
  return `${g.total} ${g.total === 1 ? 'listing' : 'listings'}`;
}

/** The countries (with how many listings each has) and the cities / regions a visitor can pick. */
export function buildDestinations(
  rows: { countrySlug: string }[],
  liveCountries: Country[],
  placeRows: PlaceRow[],
): { countries: CountryOpt[]; places: PlaceOpt[] } {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.countrySlug, (counts.get(r.countrySlug) ?? 0) + 1);

  const countryName = new Map(liveCountries.map((c) => [c.slug, c.name]));
  const seen = new Set<string>();
  const places: PlaceOpt[] = [];
  for (const p of placeRows) {
    const slug = slugify(p.name);
    if (!slug || seen.has(slug)) continue; // same name in two countries: the busier one wins
    seen.add(slug);
    places.push({
      kind: p.kind,
      slug,
      name: p.name,
      countrySlug: p.country_slug,
      countryName: countryName.get(p.country_slug) ?? '',
      upcoming: p.upcoming,
    });
  }
  return {
    countries: liveCountries.map((c) => ({
      slug: c.slug,
      name: c.name,
      region: c.region,
      count: counts.get(c.slug) ?? 0,
    })),
    places,
  };
}

/** What the header's destination picker shows for the current page or choice. */
export interface PickerState {
  known: boolean; // false: the page doesn't say, so the browser's saved choice decides
  type: 'country' | 'place' | null;
  slug: string;
  label: string; // 'Japan' or 'All destinations'
}

export const ALL_DESTINATIONS: PickerState = {
  known: true,
  type: null,
  slug: '',
  label: 'All destinations',
};
