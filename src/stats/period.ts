// The report period (METRICS.md section 1): 30 complete UTC days ending yesterday. Today is never included,
// because the nightly rollup hasn't run for it yet.
export const DAY_MS = 86_400_000;
export const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (date: string, n: number) =>
  isoDay(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS);

export interface Period {
  /** first and last day, 'YYYY-MM-DD' */
  from: string;
  to: string;
}

/** 30 complete days ending yesterday, and the 30 before them. */
export function periods(now: Date): { current: Period; previous: Period } {
  const today = Date.parse(isoDay(now.getTime()));
  return {
    current: { from: isoDay(today - 30 * DAY_MS), to: isoDay(today - DAY_MS) },
    previous: { from: isoDay(today - 60 * DAY_MS), to: isoDay(today - 31 * DAY_MS) },
  };
}

/** Every day from `from` to `to`, oldest first. */
export function eachDay(p: Period): string[] {
  const out: string[] = [];
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) out.push(d);
  return out;
}
