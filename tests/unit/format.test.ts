import { describe, expect, it } from 'vitest';
import {
  dayCount,
  formatDateLong,
  formatDateRange,
  formatDateShort,
  formatTime,
  formatTimeRange,
  todayInTz,
  tzOffsetLabel,
} from '../../src/lib/format';

describe('dates', () => {
  it('formats a range in one month', () => {
    expect(formatDateRange('2027-02-04', '2027-02-11')).toBe('Thu 4 – Thu 11 Feb 2027');
  });
  it('formats a range across months, and across a year end', () => {
    expect(formatDateRange('2027-01-28', '2027-02-02')).toBe('Thu 28 Jan – Tue 2 Feb 2027');
    expect(formatDateRange('2026-11-17', '2027-01-03')).toBe('Tue 17 Nov 2026 – Sun 3 Jan 2027');
  });
  it('formats one day, with or without an end date', () => {
    expect(formatDateRange('2027-01-22', null)).toBe('Fri 22 Jan 2027');
    expect(formatDateRange('2027-01-22', '2027-01-22')).toBe('Fri 22 Jan 2027');
  });
  it('has a long form for sentences', () => {
    expect(formatDateRange('2027-02-04', '2027-02-11', true)).toBe(
      'Thursday 4 – Thursday 11 February 2027',
    );
  });
  it('has compact forms for rows', () => {
    expect(formatDateShort('2027-02-04', '2027-02-11')).toBe('4 – 11 Feb');
    expect(formatDateShort('2026-11-17', '2027-01-03')).toBe('17 Nov – 3 Jan');
    expect(formatDateShort('2027-02-20')).toBe('20 Feb');
    expect(formatDateLong('2026-11-27')).toBe('27 Nov 2026');
  });
  it('counts both ends', () => {
    expect(dayCount('2027-02-04', '2027-02-11')).toBe(8);
    expect(dayCount('2027-02-04', null)).toBe(1);
    expect(dayCount('2027-02-27', '2027-03-01')).toBe(3);
  });
});

describe('times', () => {
  it('reads like a person would say it', () => {
    expect(formatTime('20:00')).toBe('8 pm');
    expect(formatTime('00:15')).toBe('12:15 am');
    expect(formatTime('12:00')).toBe('12 pm');
    expect(formatTime('00:00')).toBe('12 am');
    expect(formatTime('09:30')).toBe('9:30 am');
  });
  it('says "next day" when the end is earlier than the start', () => {
    expect(formatTimeRange('20:00', '00:15')).toBe('8 pm – 12:15 am (next day)');
    expect(formatTimeRange('18:00', '22:00')).toBe('6 pm – 10 pm');
    expect(formatTimeRange('18:00', null)).toBe('From 6 pm');
  });
});

describe('time zones', () => {
  it('names the offset', () => {
    const now = new Date('2027-02-01T00:00:00Z');
    expect(tzOffsetLabel('Asia/Tokyo', now)).toBe('UTC+9');
    expect(tzOffsetLabel('Asia/Kolkata', now)).toBe('UTC+5:30');
    expect(tzOffsetLabel('UTC', now)).toBe('UTC');
  });
  it('finds the date at the venue, not in UTC', () => {
    const now = new Date('2026-12-31T20:00:00Z'); // already 1 Jan in Singapore
    expect(todayInTz('Asia/Singapore', now)).toBe('2027-01-01');
    expect(todayInTz('UTC', now)).toBe('2026-12-31');
  });
});
