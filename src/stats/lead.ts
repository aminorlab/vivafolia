// How many days ahead of a listing's start someone looked at it (METRICS.md 3.6).
// All dates are 'YYYY-MM-DD' in the listing's own time zone, so a view at 23:30 UTC on the 28th is the 29th
// for a listing in Singapore.
import { todayInTz } from '../lib/format';

export const NO_LEAD = -1;
const CAP = 365;

export interface LeadListing {
  date_status: string;
  change_status: string;
  start_date: string | null;
  end_date: string | null;
  recurrence: string | null;
  /** the listing's own zone, else its country's */
  tz: string;
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const toMs = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
export const daysBetween = (from: string, to: string) =>
  Math.round((toMs(to) - toMs(from)) / DAY_MS);

/** Days from `from` to the next occurrence of a simple repeat rule (daily, weekly on some days, monthly on a date). */
export function nextRepeat(rule: string, from: string): number | null {
  const parts = Object.fromEntries(
    rule
      .toUpperCase()
      .replace(/^RRULE:/, '')
      .split(';')
      .map((p) => p.split('=') as [string, string]),
  );
  const freq = parts.FREQ;
  if (freq === 'DAILY') return 0;
  const start = new Date(toMs(from));
  if (freq === 'WEEKLY') {
    const days = (parts.BYDAY ?? '')
      .split(',')
      .map((d) => WEEKDAYS.indexOf(d.slice(-2)))
      .filter((n) => n >= 0);
    if (!days.length) return null;
    const today = start.getUTCDay();
    return Math.min(...days.map((d) => (d - today + 7) % 7));
  }
  if (freq === 'MONTHLY') {
    const dom = Number(parts.BYMONTHDAY);
    if (!Number.isInteger(dom) || dom < 1 || dom > 31) return null;
    for (let i = 0; i < 400; i++) {
      const d = new Date(start.getTime() + i * DAY_MS);
      if (d.getUTCDate() === dom) return i;
    }
  }
  return null;
}

/** Lead days for one view, or -1 when the metric doesn't apply (cancelled, TBA, no start, already over). */
export function leadDays(l: LeadListing, now: Date = new Date()): number {
  if (l.change_status === 'cancelled' || l.date_status === 'tba') return NO_LEAD;
  const today = todayInTz(l.tz, now);

  if (l.recurrence) {
    if (l.end_date && today > l.end_date) return NO_LEAD;
    const from = l.start_date && l.start_date > today ? l.start_date : today;
    const next = nextRepeat(l.recurrence, from);
    if (next !== null) {
      const gap = daysBetween(today, from) + next;
      if (l.end_date && daysBetween(today, l.end_date) < gap) return NO_LEAD;
      return Math.min(CAP, gap);
    }
    // a rule we can't read: fall through and treat it like a one-off
  }

  if (!l.start_date) return NO_LEAD;
  const end = l.end_date || l.start_date;
  if (end < today) return NO_LEAD;
  if (l.start_date <= today) return 0; // on now
  return Math.min(CAP, Math.max(0, daysBetween(today, l.start_date)));
}

/** Does a repeating listing happen on this date? */
export const occursOn = (rule: string, date: string): boolean => nextRepeat(rule, date) === 0;
