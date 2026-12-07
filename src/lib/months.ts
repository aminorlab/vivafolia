// Month filters. "Feb" means the NEXT February, so a visitor planning ahead never sees last year's.
// All dates are plain 'YYYY-MM-DD' strings in the venue's calendar (DATABASE.md, Conventions).

/** Today as 'YYYY-MM-DD' (UTC, the same clock the database views use for date('now')). */
export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * First and last day of the next occurrence of `month` (1 to 12), counting the current month
 * as "next" while it's still running. Example: month 2 on 2026-12-07 gives 2027-02-01 to 2027-02-28.
 */
export function nextMonthRange(month: number, today: string): { from: string; to: string } {
  const year = Number(today.slice(0, 4));
  const thisMonth = Number(today.slice(5, 7));
  const y = month >= thisMonth ? year : year + 1;
  const last = new Date(Date.UTC(y, month, 0)).getUTCDate(); // day 0 of the next month = last day of this one
  const mm = String(month).padStart(2, '0');
  return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}
