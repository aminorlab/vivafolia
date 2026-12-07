// Dates and times as people read them. Dates are plain 'YYYY-MM-DD' calendar days in the venue's
// calendar and times are 'HH:MM' in the venue's local time: neither is ever converted (CONTEXT rule 7).

const MONTHS_SHORT = [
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
const MONTHS_LONG = [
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
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parts(date: string) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return { y, m, d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

export function monthName(month: number): string {
  return MONTHS_LONG[month - 1] ?? '';
}

/** Month number (1 to 12) of a 'YYYY-MM-DD' date. */
export function monthOf(date: string): number {
  return parts(date).m;
}

/** 'Thu 4 – Thu 11 Feb 2027'. Across a year end both years show: 'Tue 17 Nov 2026 – Sun 3 Jan 2027'. */
export function formatDateRange(start: string, end?: string | null, long = false): string {
  const days = long ? DAYS_LONG : DAYS_SHORT;
  const months = long ? MONTHS_LONG : MONTHS_SHORT;
  const a = parts(start);
  const one = (p: ReturnType<typeof parts>, withMonth: boolean, withYear: boolean) =>
    `${days[p.weekday]} ${p.d}${withMonth ? ' ' + months[p.m - 1] : ''}${withYear ? ' ' + p.y : ''}`;
  if (!end || end === start) return one(a, true, true);
  const b = parts(end);
  if (a.y !== b.y) return `${one(a, true, true)} – ${one(b, true, true)}`;
  if (a.m !== b.m) return `${one(a, true, false)} – ${one(b, true, false)} ${b.y}`;
  return `${one(a, false, false)} – ${one(b, true, true)}`;
}

/** For sentences and descriptions: '4–11 February 2027', '17 November 2026 – 3 January 2027', '22 January 2027'. */
export function formatDateSpan(start: string, end?: string | null): string {
  const a = parts(start);
  const one = (p: ReturnType<typeof parts>, m: boolean, y: boolean) =>
    `${p.d}${m ? ' ' + MONTHS_LONG[p.m - 1] : ''}${y ? ' ' + p.y : ''}`;
  if (!end || end === start) return one(a, true, true);
  const b = parts(end);
  if (a.y !== b.y) return `${one(a, true, true)} – ${one(b, true, true)}`;
  if (a.m !== b.m) return `${one(a, true, false)} – ${one(b, true, true)}`;
  return `${a.d}–${one(b, true, true)}`;
}

/** '27 Nov 2026': one day with its year and no weekday. */
export function formatDateLong(date: string): string {
  const p = parts(date);
  return `${p.d} ${MONTHS_SHORT[p.m - 1]} ${p.y}`;
}

/** Compact range for list rows: '4 – 11 Feb', '17 Nov – 3 Jan', '4 Feb'. No year. */
export function formatDateShort(start: string, end?: string | null): string {
  const a = parts(start);
  if (!end || end === start) return `${a.d} ${MONTHS_SHORT[a.m - 1]}`;
  const b = parts(end);
  if (a.m === b.m && a.y === b.y) return `${a.d} – ${b.d} ${MONTHS_SHORT[b.m - 1]}`;
  return `${a.d} ${MONTHS_SHORT[a.m - 1]} – ${b.d} ${MONTHS_SHORT[b.m - 1]}`;
}

/** Number of days a listing runs, counting both ends. */
export function dayCount(start: string, end?: string | null): number {
  if (!end) return 1;
  const a = parts(start);
  const b = parts(end);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000) + 1;
}

/** '20:00' becomes '8 pm' and '00:15' becomes '12:15 am'. */
export function formatTime(time: string): string {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
}

/** '8 pm – 12:15 am (next day)': an end earlier than the start means the next day. */
export function formatTimeRange(start: string, end?: string | null): string {
  if (!end) return `From ${formatTime(start)}`;
  return `${formatTime(start)} – ${formatTime(end)}${end < start ? ' (next day)' : ''}`;
}

/** Today's date in a time zone, as 'YYYY-MM-DD' (so "On now" follows the venue's clock). */
export function todayInTz(tz: string, now: Date = new Date()): string {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** 'UTC+9', 'UTC+5:30', 'UTC'. */
export function tzOffsetLabel(tz: string, now: Date = new Date()): string {
  const name =
    new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' })
      .formatToParts(now)
      .find((x) => x.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  if (!m) return 'UTC';
  const hours = String(Number(m[2]));
  if (hours === '0' && m[3] === '00') return 'UTC';
  return `UTC${m[1]}${hours}${m[3] === '00' ? '' : ':' + m[3]}`;
}

/** 'early February' from 'Usually early February'. */
export function usuallyShort(usuallyText: string | null): string {
  return (usuallyText ?? '').replace(/^Usually\s+/i, '');
}
