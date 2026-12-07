// What a listing page says, worked out from the data. Plain functions, so they are easy to test.
import {
  dayCount,
  formatDateLong,
  formatDateRange,
  formatDateShort,
  formatTime,
  formatTimeRange,
  monthName,
  monthOf,
  usuallyShort,
} from './format';
import type { EditionRow, ListingSource, ListingTime, PublicListing } from './types';

/** The name as shown: editions carry their year ("Sapporo Snow Festival 2027"). */
export function displayName(l: Pick<PublicListing, 'name' | 'edition_year'>): string {
  if (l.edition_year === null || l.name.includes(String(l.edition_year))) return l.name;
  return `${l.name} ${l.edition_year}`;
}

/** Has it finished? A listing with no end date ends on its start date; undated ones never "end". */
export function isPast(l: Pick<PublicListing, 'start_date' | 'end_date'>, today: string): boolean {
  const last = l.end_date ?? l.start_date;
  return last !== null && last < today;
}

/**
 * A yearly festival has one address; it shows the current or next edition.
 * Editions still to come (or running) win, soonest first, with undated ones after dated ones;
 * if every edition is over, the most recent one is shown.
 */
export function chooseEdition<T extends PublicListing>(editions: T[], today: string): T | null {
  const upcoming = editions
    .filter((e) => !isPast(e, today))
    .sort((a, b) =>
      a.start_date === null || b.start_date === null
        ? Number(a.start_date === null) - Number(b.start_date === null)
        : a.start_date.localeCompare(b.start_date),
    );
  if (upcoming[0]) return upcoming[0];
  return [...editions].sort((a, b) => (b.edition_year ?? 0) - (a.edition_year ?? 0))[0] ?? null;
}

/** The primary source, else the most recently checked one. */
export function primarySource(sources: ListingSource[]): ListingSource | null {
  return (
    sources.find((s) => s.is_primary === 1) ??
    [...sources].sort((a, b) => (b.last_checked ?? '').localeCompare(a.last_checked ?? ''))[0] ??
    null
  );
}

/** 'Sapporo, Hokkaido' style place for rows: the city, else the region, else "Across {country}". */
export function placeShort(l: PublicListing): string {
  if (l.location_scope === 'country') return `Across ${l.country_name}`;
  return [l.locality || l.venue_name, l.admin_area]
    .filter((p, i, all) => p && all.indexOf(p) === i)
    .join(', ');
}

export interface DateStatusLine {
  label: string; // '✓ Dates confirmed'
  tone: 'confirmed' | 'expected' | 'tba';
  source: string; // 'From sapporo.travel · checked 27 Nov 2026'
}

/** The honest one-liner under the title (CONTEXT rule 3). */
export function dateStatusLine(l: PublicListing, source: ListingSource | null): DateStatusLine {
  const src = source
    ? `From ${source.domain} · ${source.last_checked ? 'checked ' + formatDateLong(source.last_checked) : 'not checked yet'}`
    : 'Not checked yet';
  if (l.date_status === 'confirmed')
    return { label: '✓ Dates confirmed', tone: 'confirmed', source: src };
  if (l.date_status === 'expected') {
    return { label: 'Expected dates · to be confirmed', tone: 'expected', source: src };
  }
  return { label: 'Dates not announced yet', tone: 'tba', source: src };
}

export interface WhenFacts {
  main: string;
  sub: string;
}

/** The "When" row of the key facts. */
export function whenFacts(l: PublicListing): WhenFacts {
  if (l.when_override) return { main: l.when_override, sub: '' };
  if (l.start_date === null) {
    const usually = l.usually_text ?? (l.month_hint ? `Usually in ${monthName(l.month_hint)}` : '');
    return { main: 'Dates not announced yet', sub: usually };
  }
  const days = dayCount(l.start_date, l.end_date);
  const length = days > 1 ? `${days} days · ` : '';
  const state = l.date_status === 'confirmed' ? 'confirmed' : 'expected, to be confirmed';
  return { main: formatDateRange(l.start_date, l.end_date), sub: `${length}${state}` };
}

export interface TimeLine {
  label: string;
  text: string;
}

/** The "Times" row: every line in the venue's local time. */
export function timeLines(l: PublicListing, times: ListingTime[]): TimeLine[] {
  if (l.times_mode === 'tba') return [{ label: '', text: 'Not announced yet' }];
  if (l.times_mode === 'all_day' || times.length === 0) {
    return [{ label: '', text: l.times_mode === 'all_day' ? 'All day' : 'Times vary' }];
  }
  return times.map((t) => ({
    label: t.days === 'all' ? '' : t.days,
    text:
      formatTimeRange(t.start_time, t.end_time) +
      (t.last_entry ? ` · last entry ${formatTime(t.last_entry)}` : ''),
  }));
}

export interface QuickAnswer {
  question: string;
  answer: string;
}

/** Three or four short answers, said plainly when something isn't known (DESIGN.md, Listing pages). */
export function quickAnswers(l: PublicListing, times: ListingTime[]): QuickAnswer[] {
  const name = displayName(l);
  const out: QuickAnswer[] = [];

  // When
  let when: string;
  if (l.start_date === null) {
    const usually =
      usuallyShort(l.usually_text) || (l.month_hint ? `in ${monthName(l.month_hint)}` : '');
    when = `The dates haven’t been announced yet.${usually ? ` It’s usually ${usually}.` : ''}`;
  } else if (l.end_date && l.end_date !== l.start_date) {
    const r = formatDateRange(l.start_date, l.end_date, true).replace(' – ', ' to ');
    when = `From ${r}, for ${dayCount(l.start_date, l.end_date)} days. ${l.date_status === 'confirmed' ? 'The dates are confirmed.' : 'The dates are expected, not yet confirmed.'}`;
  } else {
    when = `On ${formatDateRange(l.start_date, null, true)}. ${l.date_status === 'confirmed' ? 'The date is confirmed.' : 'The date is expected, not yet confirmed.'}`;
  }
  if (l.change_status === 'postponed') when += ' It has been postponed.';
  if (l.change_status === 'cancelled') when += ' It has been cancelled.';
  out.push({ question: `When is ${name}?`, answer: when });

  // Where
  let where: string;
  if (l.location_scope === 'country') where = `All across ${l.country_name}.`;
  else if (l.location_scope === 'area') {
    where = `In ${[l.venue_name, l.locality, l.admin_area].filter((p, i, a) => p && a.indexOf(p) === i).join(', ')}.`;
  } else {
    where = `At ${l.venue_name} in ${[l.locality, l.admin_area].filter((p, i, a) => p && a.indexOf(p) === i).join(', ')}.`;
  }
  out.push({ question: 'Where is it held?', answer: where });

  // Cost
  out.push({
    question: 'Is it free?',
    answer: l.cost_text
      ? `${l.is_free ? 'Yes. ' : ''}As published: ${l.cost_text}${/[.!?]$/.test(l.cost_text) ? '' : '.'}`
      : 'The cost hasn’t been listed yet.',
  });

  // Time
  let time: string;
  if (l.times_mode === 'tba') {
    time =
      'The opening times haven’t been announced yet. They’ll appear here once the organiser publishes them.';
  } else if (l.times_mode === 'all_day' || times.length === 0) {
    time =
      l.times_mode === 'all_day'
        ? 'It runs all day.'
        : 'The times vary by day. Check the official site.';
  } else {
    time = `${timeLines(l, times)
      .map((t) => (t.label ? `${t.label}: ${t.text}` : t.text))
      .join('; ')}, in local time.`;
  }
  out.push({ question: 'What time is it on?', answer: time });
  return out;
}

export interface NearbyResult {
  scope: 'region' | 'country';
  label: string; // 'Hokkaido' or 'Japan'
  listings: PublicListing[];
}

/**
 * "Also on in {region} in {month}": other listings overlapping the same month, 3 at most.
 * Same region first; with fewer than 2 there, widen to the whole country; if still none, show nothing.
 * `candidates` must already be this country's listings for that month.
 */
export function pickNearby(
  l: PublicListing,
  candidates: PublicListing[],
  excludeIds: string[] = [],
): NearbyResult | null {
  const others = candidates.filter(
    (c) =>
      c.id !== l.id &&
      !excludeIds.includes(c.id) &&
      (l.series_id === null || c.series_id !== l.series_id),
  );
  const region = l.admin_area || l.locality;
  const sameRegion = region ? others.filter((c) => (c.admin_area || c.locality) === region) : [];
  if (sameRegion.length >= 2)
    return { scope: 'region', label: region, listings: sameRegion.slice(0, 3) };
  if (others.length > 0)
    return { scope: 'country', label: l.country_name, listings: others.slice(0, 3) };
  return null;
}

/** The month a listing counts under: its start month, else the usual month. */
export function listingMonth(l: Pick<PublicListing, 'start_date' | 'month_hint'>): number | null {
  return l.start_date ? monthOf(l.start_date) : l.month_hint;
}

/** Rows for the "Every year" table, newest first. "Next" marks the edition shown. */
export function editionTable(
  editions: EditionRow[],
  shownId: string,
  today: string,
): {
  year: number;
  dates: string;
  tag: 'Next' | 'Now' | 'Past' | 'Expected' | 'Not announced yet' | 'Cancelled' | 'Postponed';
}[] {
  return [...editions]
    .sort((a, b) => b.edition_year - a.edition_year)
    .map((e) => {
      const dates =
        e.start_date === null ? 'Not announced yet' : formatDateShort(e.start_date, e.end_date);
      let tag: ReturnType<typeof editionTable>[number]['tag'];
      if (e.change_status === 'cancelled') tag = 'Cancelled';
      else if (e.change_status === 'postponed') tag = 'Postponed';
      else if (e.start_date === null) tag = e.id === shownId ? 'Next' : 'Not announced yet';
      else if (isPast(e, today)) tag = 'Past';
      else if (e.id === shownId) tag = e.start_date <= today ? 'Now' : 'Next';
      else tag = e.date_status === 'expected' ? 'Expected' : 'Next';
      return { year: e.edition_year, dates, tag };
    });
}

/** One-line dates for list rows: '4 – 11 Feb 2027', 'Expected 5 – 7 Feb 2027', or the usual timing. */
export function whenShort(l: PublicListing): string {
  let when: string;
  if (l.start_date) {
    when =
      l.end_date && l.end_date !== l.start_date
        ? `${formatDateShort(l.start_date, l.end_date)} ${l.end_date.slice(0, 4)}`
        : formatDateLong(l.start_date);
  } else {
    when = l.usually_text ?? 'Dates not announced yet';
  }
  return l.date_status === 'expected' ? `Expected ${when}` : when;
}
