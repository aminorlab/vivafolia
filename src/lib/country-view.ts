// The Country page's logic: the 12-month strip, filters, month groups, On now, Every year.
// Plain functions, used by the server (first render) AND the Vue island (filtering), so both agree.
import { dayCount, formatDateShort, monthName, todayInTz } from './format';
import { chooseEdition, displayName } from './listing-view';
import type { PublicListing } from './types';

export type Kind = 'festival' | 'event';

export interface Filters {
  month: number | null; // 1 to 12: the next time that month comes round
  category: string | null;
  kind: Kind | null;
}

export interface MonthSlot {
  month: number; // 1 to 12
  year: number;
  label: string; // 'Dec'
  from: string; // 'YYYY-MM-01'
  to: string; // last day
}

/** The next 12 months, starting with the current one. */
export function monthWindow(today: string): MonthSlot[] {
  const y0 = Number(today.slice(0, 4));
  const m0 = Number(today.slice(5, 7));
  const short = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return Array.from({ length: 12 }, (_, i) => {
    const idx = m0 - 1 + i;
    const year = y0 + Math.floor(idx / 12);
    const month = (idx % 12) + 1;
    const mm = String(month).padStart(2, '0');
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      month,
      year,
      label: short[month - 1]!,
      from: `${year}-${mm}-01`,
      to: `${year}-${mm}-${String(last).padStart(2, '0')}`,
    };
  });
}

/** What the filters need to know about one listing (small enough to send to the browser). */
export interface Meta {
  id: string;
  start: string | null;
  end: string | null; // last day (the start day for one-day listings)
  hint: number | null; // usual month, for listings without dates
  category: string | null;
  kind: Kind;
}

export function metaOf(l: PublicListing): Meta {
  return {
    id: l.id,
    start: l.start_date,
    end: l.end_date ?? l.start_date,
    hint: l.month_hint,
    category: l.category_id,
    kind: l.kind,
  };
}

/** Does a listing fall in a month slot? Overlap test; undated listings match on their usual month. */
export function inMonth(m: Meta, slot: MonthSlot): boolean {
  if (m.start === null) return m.hint === slot.month;
  return m.start <= slot.to && (m.end ?? m.start) >= slot.from;
}

export function matches(m: Meta, f: Filters, slots: MonthSlot[]): boolean {
  if (f.kind && m.kind !== f.kind) return false;
  if (f.category && m.category !== f.category) return false;
  if (f.month) {
    const slot = slots.find((s) => s.month === f.month);
    if (!slot || !inMonth(m, slot)) return false;
  }
  return true;
}

/** Month strip counts: other filters applied, the month filter not (so every month shows what picking it gives). */
export function monthCounts(items: Meta[], f: Filters, slots: MonthSlot[]): number[] {
  const others = { ...f, month: null };
  return slots.map((s) => items.filter((m) => matches(m, others, slots) && inMonth(m, s)).length);
}

/** Category chip counts: other filters applied, the category filter not. */
export function categoryCounts(items: Meta[], f: Filters, slots: MonthSlot[]): Map<string, number> {
  const others = { ...f, category: null };
  const out = new Map<string, number>();
  for (const m of items) {
    if (m.category && matches(m, others, slots))
      out.set(m.category, (out.get(m.category) ?? 0) + 1);
  }
  return out;
}

/** Parse ?month=&category=&kind= leniently: anything invalid is ignored. */
export function parseFilters(params: URLSearchParams, categoryIds: string[]): Filters {
  const month = Number(params.get('month'));
  const category = params.get('category');
  const kind = params.get('kind');
  return {
    month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : null,
    category: category && categoryIds.includes(category) ? category : null,
    kind: kind === 'festival' || kind === 'event' ? kind : null,
  };
}

export function filtersToQuery(f: Filters): string {
  const p = new URLSearchParams();
  if (f.month) p.set('month', String(f.month));
  if (f.category) p.set('category', f.category);
  if (f.kind) p.set('kind', f.kind);
  const q = p.toString();
  return q ? `?${q}` : '';
}

/** A listing is over when its last day is before today at the venue. Undated listings are never over. */
export function isOver(l: PublicListing, now: Date = new Date()): boolean {
  const last = l.end_date ?? l.start_date;
  return last !== null && last < todayInTz(l.venue_tz, now);
}

/** Running today at the venue (confirmed dates only: an expected date is not "on now"). */
export function isOnNow(l: PublicListing, now: Date = new Date()): boolean {
  if (l.date_status !== 'confirmed' || l.start_date === null) return false;
  const today = todayInTz(l.venue_tz, now);
  return l.start_date <= today && today <= (l.end_date ?? l.start_date);
}

/** "5 days left", "Last day", "Ends tomorrow". */
export function daysLeft(l: PublicListing, now: Date = new Date()): string {
  const today = todayInTz(l.venue_tz, now);
  const left = dayCount(today, l.end_date ?? l.start_date ?? today) - 1;
  if (left <= 0) return 'Last day';
  if (left === 1) return 'Ends tomorrow';
  return `${left} days left`;
}

export interface Group<T extends { start_date: string | null; name: string } = PublicListing> {
  key: string; // '2026-12' or 'tba'
  title: string; // 'December 2026' or 'Dates not announced yet'
  listings: T[];
  /** Of these, running today and started in an earlier month (current month group only). */
  running: number;
  starting: number;
}

/**
 * Listings grouped by the month they start in, soonest first. A listing already running sits in
 * the current month. Listings without dates go last in their own group.
 */
export function groupByMonth<T extends { start_date: string | null; name: string }>(
  listings: T[],
  today: string,
): Group<T>[] {
  const sorted = [...listings].sort((a, b) =>
    a.start_date === null || b.start_date === null
      ? Number(a.start_date === null) - Number(b.start_date === null) ||
        a.name.localeCompare(b.name)
      : a.start_date.localeCompare(b.start_date) || a.name.localeCompare(b.name),
  );
  const thisMonth = today.slice(0, 7);
  const groups = new Map<string, Group<T>>();
  for (const l of sorted) {
    let key: string;
    let started = false;
    if (l.start_date === null) key = 'tba';
    else if (l.start_date.slice(0, 7) < thisMonth) {
      key = thisMonth;
      started = true;
    } else key = l.start_date.slice(0, 7);
    let g = groups.get(key);
    if (!g) {
      const title =
        key === 'tba'
          ? 'Dates not announced yet'
          : `${monthName(Number(key.slice(5, 7)))} ${key.slice(0, 4)}`;
      g = { key, title, listings: [], running: 0, starting: 0 };
      groups.set(key, g);
    }
    g.listings.push(l);
    if (started) g.running++;
    else if (l.start_date !== null) g.starting++;
  }
  return [...groups.values()];
}

/** "Next to start": the first dated listing that hasn't begun yet. */
export function nextToStart(
  listings: PublicListing[],
  now: Date = new Date(),
): PublicListing | null {
  return (
    [...listings]
      .filter((l) => l.start_date !== null && l.start_date > todayInTz(l.venue_tz, now))
      .sort((a, b) => a.start_date!.localeCompare(b.start_date!))[0] ?? null
  );
}

export interface YearlyRow {
  seriesId: string;
  name: string;
  path: string;
  categoryId: string | null;
  usually: string; // 'Usually early February'
  next: string; // '4 – 11 Feb 2027' or 'Not announced yet'
  sortKey: string;
}

/** "Every year in {country}": each yearly series once, with when it usually runs and its next dates. */
export function yearlyRows(listings: PublicListing[], today: string): YearlyRow[] {
  const bySeries = new Map<string, PublicListing[]>();
  for (const l of listings)
    if (l.series_id) bySeries.set(l.series_id, [...(bySeries.get(l.series_id) ?? []), l]);
  const rows: YearlyRow[] = [];
  for (const [seriesId, editions] of bySeries) {
    const shown = chooseEdition(editions, today);
    if (!shown) continue;
    const dated = shown.start_date !== null && (shown.end_date ?? shown.start_date) >= today;
    const next = dated
      ? `${formatDateShort(shown.start_date!, shown.end_date)} ${(shown.end_date ?? shown.start_date!).slice(0, 4)}${shown.date_status === 'expected' ? ' (expected)' : ''}`
      : 'Not announced yet';
    rows.push({
      seriesId,
      name: shown.name,
      path: shown.path,
      categoryId: shown.category_id,
      usually: shown.usually_text ?? '',
      next,
      sortKey: dated ? shown.start_date! : '9999',
    });
  }
  return rows.sort((a, b) => a.sortKey.localeCompare(b.sortKey) || a.name.localeCompare(b.name));
}

/** "Lights in February 2027 · Festivals", or the default sentence. */
export function describeFilters(
  f: Filters,
  categoryLabel: string | null,
  slots: MonthSlot[],
): string {
  const parts: string[] = [];
  if (f.category && categoryLabel) parts.push(categoryLabel);
  if (f.month) {
    const s = slots.find((x) => x.month === f.month);
    if (s) parts.push(`${monthName(s.month)} ${s.year}`);
  }
  if (f.kind) parts.push(f.kind === 'festival' ? 'Festivals' : 'Events');
  return parts.length ? parts.join(' · ') : 'Soonest first. Dates not announced go last.';
}

/** The name as listed on the page: kept here so server and island agree. */
export { displayName };
