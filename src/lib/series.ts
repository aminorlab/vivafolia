// How a yearly series works out the dates of a coming edition (ADMIN.md §4a, DATABASE.md `series`).
// Used by the editor ("what will happen next") and by the nightly job that makes next year's draft.
// Lunar and religious dates are never calculated: they only come from `calendar_dates`, copied from an official source.

export const DATE_PATTERNS = ['fixed', 'weekday_rule', 'calendar', 'announced'] as const;
export type DatePattern = (typeof DATE_PATTERNS)[number];

export interface CalendarRow {
  year: number;
  start_date: string;
  end_date: string | null;
}

export interface SeriesPattern {
  date_pattern: DatePattern;
  pattern_rule: string | null;
  usual_month: number | null;
  calendar: CalendarRow[];
}

export interface EditionPlan {
  date_status: 'confirmed' | 'expected' | 'tba';
  start_date: string | null;
  end_date: string | null;
  /** Only dates that never move (`fixed`) go live without a person checking them first. */
  publish: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' if month and day exist in that year (so 02-29 only in leap years), else null. */
function make(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** 'FREQ=YEARLY;BYMONTH=2;BYDAY=1FR' for a year: the first Friday of February. Null when the rule can't be read. */
export function weekdayRuleDate(rule: string | null, year: number): string | null {
  const month = /BYMONTH=(\d{1,2})/.exec(rule ?? '')?.[1];
  const by = /BYDAY=(-?\d)([A-Z]{2})/.exec(rule ?? '');
  if (!month || !by) return null;
  const m = Number(month);
  const nth = Number(by[1]);
  const weekday = WEEKDAYS.indexOf(by[2]!);
  if (m < 1 || m > 12 || weekday < 0 || nth === 0) return null;
  if (nth > 0) {
    const first = new Date(Date.UTC(year, m - 1, 1)).getUTCDay();
    const day = 1 + ((weekday - first + 7) % 7) + (nth - 1) * 7;
    return make(year, m, day);
  }
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const last = new Date(Date.UTC(year, m - 1, lastDay)).getUTCDay();
  return make(year, m, lastDay - ((last - weekday + 7) % 7) + (nth + 1) * 7);
}

/** What the edition for `year` starts out as, from the series' date pattern. */
export function planEdition(series: SeriesPattern, year: number): EditionPlan {
  const tba: EditionPlan = { date_status: 'tba', start_date: null, end_date: null, publish: false };
  switch (series.date_pattern) {
    case 'fixed': {
      const m = /^(\d{2})-(\d{2})(?:\/(\d{2})-(\d{2}))?$/.exec(series.pattern_rule ?? '');
      if (!m) return tba;
      const start = make(year, Number(m[1]), Number(m[2]));
      if (!start) return tba;
      let end: string | null = null;
      if (m[3]) {
        // An end earlier in the calendar than the start runs into the next year (17 Nov to 3 Jan).
        const crosses = `${m[3]}-${m[4]}` < `${m[1]}-${m[2]}`;
        end = make(crosses ? year + 1 : year, Number(m[3]), Number(m[4]));
        if (!end) return tba;
      }
      return { date_status: 'confirmed', start_date: start, end_date: end, publish: true };
    }
    case 'weekday_rule': {
      const start = weekdayRuleDate(series.pattern_rule, year);
      return start
        ? { date_status: 'expected', start_date: start, end_date: null, publish: false }
        : tba;
    }
    case 'calendar': {
      const row = series.calendar.find((r) => r.year === year);
      return row
        ? {
            date_status: 'expected',
            start_date: row.start_date,
            end_date: row.end_date,
            publish: false,
          }
        : tba;
    }
    default:
      return tba;
  }
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** The month from which the re-check rules start flagging dates that aren't confirmed: 90 days before the usual month. */
export function recheckFromMonth(usualMonth: number): string {
  const first = Date.UTC(2001, usualMonth - 1, 1) - 90 * 86_400_000;
  return MONTHS[new Date(first).getUTCMonth()]!;
}
