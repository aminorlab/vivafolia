import { describe, expect, it } from 'vitest';
import {
  planEdition,
  recheckFromMonth,
  weekdayRuleDate,
  type SeriesPattern,
} from '../../src/lib/series';

const base: SeriesPattern = {
  date_pattern: 'fixed',
  pattern_rule: null,
  usual_month: 2,
  calendar: [],
};

describe('planEdition', () => {
  it('fixed dates are confirmed and published automatically', () => {
    expect(planEdition({ ...base, pattern_rule: '12-24' }, 2027)).toEqual({
      date_status: 'confirmed',
      start_date: '2027-12-24',
      end_date: null,
      publish: true,
    });
    expect(planEdition({ ...base, pattern_rule: '04-13/04-15' }, 2027)).toMatchObject({
      start_date: '2027-04-13',
      end_date: '2027-04-15',
    });
  });

  it('a fixed range that runs past New Year ends in the next year', () => {
    expect(planEdition({ ...base, pattern_rule: '11-17/01-03' }, 2027)).toMatchObject({
      start_date: '2027-11-17',
      end_date: '2028-01-03',
    });
  });

  it('a fixed 29 Feb in a year without one is to be announced', () => {
    expect(planEdition({ ...base, pattern_rule: '02-29' }, 2027).date_status).toBe('tba');
    expect(planEdition({ ...base, pattern_rule: '02-29' }, 2028).start_date).toBe('2028-02-29');
  });

  it('a weekday rule is expected and waits for a check', () => {
    const s = {
      ...base,
      date_pattern: 'weekday_rule' as const,
      pattern_rule: 'FREQ=YEARLY;BYMONTH=2;BYDAY=1FR',
    };
    expect(planEdition(s, 2027)).toEqual({
      date_status: 'expected',
      start_date: '2027-02-05',
      end_date: null,
      publish: false,
    });
  });

  it('a calendar series is expected only when its date has been entered', () => {
    const s: SeriesPattern = {
      ...base,
      date_pattern: 'calendar',
      calendar: [{ year: 2027, start_date: '2027-01-22', end_date: null }],
    };
    expect(planEdition(s, 2027)).toMatchObject({
      date_status: 'expected',
      start_date: '2027-01-22',
      publish: false,
    });
    expect(planEdition(s, 2028)).toMatchObject({ date_status: 'tba', start_date: null });
  });

  it('an organiser-announced series is to be announced', () => {
    expect(planEdition({ ...base, date_pattern: 'announced' }, 2027).date_status).toBe('tba');
  });

  it('a rule that cannot be read is to be announced, never guessed', () => {
    expect(planEdition({ ...base, pattern_rule: 'nonsense' }, 2027).date_status).toBe('tba');
    expect(planEdition({ ...base, pattern_rule: null }, 2027).date_status).toBe('tba');
  });
});

describe('weekdayRuleDate', () => {
  it('finds the nth and the last weekday of a month', () => {
    expect(weekdayRuleDate('FREQ=YEARLY;BYMONTH=2;BYDAY=1FR', 2027)).toBe('2027-02-05');
    expect(weekdayRuleDate('FREQ=YEARLY;BYMONTH=2;BYDAY=2SA', 2027)).toBe('2027-02-13');
    expect(weekdayRuleDate('FREQ=YEARLY;BYMONTH=2;BYDAY=-1SU', 2027)).toBe('2027-02-28');
    expect(weekdayRuleDate('FREQ=YEARLY;BYMONTH=11;BYDAY=4TH', 2026)).toBe('2026-11-26');
    expect(weekdayRuleDate('FREQ=YEARLY;BYMONTH=2;BYDAY=5MO', 2027)).toBeNull(); // February 2027 has only four Mondays
  });
});

describe('recheckFromMonth', () => {
  it('is the month 90 days before the usual month starts', () => {
    expect(recheckFromMonth(11)).toBe('August');
    expect(recheckFromMonth(2)).toBe('November');
    expect(recheckFromMonth(1)).toBe('October');
  });
});
