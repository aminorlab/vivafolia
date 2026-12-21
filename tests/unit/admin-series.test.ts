// Yearly series: calendar dates saved with the listing, and the edition switch's data.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { editionLabel, loadEditorData } from '../../src/lib/admin/editor-data';
import { parseListingInput } from '../../src/lib/admin/listing-input';
import { createDraft, loadListing, saveListing } from '../../src/lib/admin/listing-service';
import { addListing, resetData } from './fixtures';

const ME = 'hello@vivafolia.com';
const OTHER = 'someone@vivafolia.com';
const NOW = new Date('2026-12-18T04:00:00Z');

const thaipusam = {
  year: 2027,
  start_date: '2027-01-22',
  end_date: null,
  source_url: 'https://example.com/thaipusam-dates',
};

async function yearlyDraft() {
  const made = await createDraft(
    env.DB,
    ME,
    {
      kind: 'festival',
      country_id: 'sg',
      name: 'Thaipusam',
      series: { date_pattern: 'calendar', usually_text: 'Usually January', usual_month: 1 },
    },
    NOW,
  );
  if (!made.ok) throw new Error('could not create');
  return made.id;
}

async function rows() {
  const { results } = await env.DB.prepare(
    'SELECT year, start_date, end_date, source_url, entered_by FROM calendar_dates ORDER BY year',
  ).all<{
    year: number;
    start_date: string;
    end_date: string | null;
    source_url: string;
    entered_by: string;
  }>();
  return results;
}

beforeEach(async () => {
  await resetData();
});

describe('calendar dates in the series input', () => {
  const base = { kind: 'festival', country_id: 'sg' };
  const series = (calendar: unknown) => ({
    ...base,
    series: { date_pattern: 'calendar', usual_month: 1, calendar },
  });
  const errors = (raw: unknown) => {
    const r = parseListingInput(raw);
    return r.ok ? {} : r.errors;
  };

  it('accepts a row, and a series with none', () => {
    expect(parseListingInput(series([thaipusam])).ok).toBe(true);
    expect(
      parseListingInput({ ...base, series: { date_pattern: 'announced', usual_month: 1 } }).ok,
    ).toBe(true);
  });

  it('names the field of a bad row', () => {
    expect(
      errors(series([{ ...thaipusam, start_date: '2027-02-30' }]))['series.calendar.0.start_date'],
    ).toMatch(/real date/);
    expect(
      errors(series([{ ...thaipusam, start_date: '2026-01-22' }]))['series.calendar.0.start_date'],
    ).toMatch(/in 2027/);
    expect(
      errors(series([{ ...thaipusam, end_date: '2027-01-20' }]))['series.calendar.0.end_date'],
    ).toMatch(/before/);
    expect(
      errors(series([{ ...thaipusam, source_url: 'http://x.example' }]))[
        'series.calendar.0.source_url'
      ],
    ).toMatch(/https/);
  });

  it('refuses the same year twice', () => {
    expect(errors(series([thaipusam, thaipusam]))['series.calendar']).toMatch(/only once/);
  });
});

describe('saving calendar dates', () => {
  it('stores, reads back, changes and removes rows, and keeps who entered an unchanged row', async () => {
    const id = await yearlyDraft();
    const series = { date_pattern: 'calendar', usually_text: 'Usually January', usual_month: 1 };
    const save = (calendar: unknown, who = ME) =>
      saveListing(env.DB, who, id, { series: { ...series, calendar } }, { now: NOW });

    expect((await save([thaipusam])).ok).toBe(true);
    expect(await rows()).toEqual([{ ...thaipusam, entered_by: ME }]);
    expect((await loadListing(env.DB, id))?.input.series?.calendar).toEqual([thaipusam]);

    // Saved again by someone else with nothing changed: still entered by the first person.
    await save([thaipusam], OTHER);
    expect((await rows())[0]?.entered_by).toBe(ME);

    // A changed date is theirs.
    await save(
      [
        { ...thaipusam, end_date: '2027-01-23' },
        { ...thaipusam, year: 2028, start_date: '2028-01-11' },
      ],
      OTHER,
    );
    expect(await rows()).toMatchObject([
      { year: 2027, end_date: '2027-01-23', entered_by: OTHER },
      { year: 2028, entered_by: OTHER },
    ]);

    await save([{ ...thaipusam, year: 2028, start_date: '2028-01-11' }]);
    expect((await rows()).map((r) => r.year)).toEqual([2028]);
    await save([]);
    expect(await rows()).toEqual([]);
  });

  it('a one-off listing that becomes yearly and back leaves no calendar rows behind', async () => {
    const id = await yearlyDraft();
    await saveListing(
      env.DB,
      ME,
      id,
      { series: { date_pattern: 'calendar', usual_month: 1, calendar: [thaipusam] } },
      { now: NOW },
    );
    await saveListing(env.DB, ME, id, { series: null }, { now: NOW });
    expect(await rows()).toEqual([]);
  });
});

describe('the edition switch', () => {
  it('words each edition', () => {
    const e = { status: 'published' as const, date_status: 'confirmed' as const };
    expect(
      editionLabel({ ...e, start_date: '2026-11-17', end_date: '2027-01-03' }, '2026-12-18'),
    ).toBe('On now · confirmed');
    expect(editionLabel({ ...e, start_date: '2027-11-17', end_date: null }, '2026-12-18')).toBe(
      'Upcoming · confirmed',
    );
    expect(
      editionLabel({ ...e, start_date: '2025-11-17', end_date: '2026-01-01' }, '2026-12-18'),
    ).toBe('Ended · confirmed');
    expect(
      editionLabel(
        { status: 'draft', date_status: 'tba', start_date: null, end_date: null },
        '2026-12-18',
      ),
    ).toBe('Draft · to be announced');
  });

  it('lists every edition of the series, newest first, marking this one and the past ones', async () => {
    await env.DB.prepare(
      "INSERT INTO series (id, country_id, date_pattern, pattern_rule, usually_text, usual_month, created_at) VALUES ('xmas', 'sg', 'fixed', '11-17/01-03', 'Usually November', 11, '2025-01-01')",
    ).run();
    const edition = (id: string, year: number, start: string, end: string, status = 'published') =>
      addListing({
        id,
        series_id: 'xmas',
        edition_year: year,
        start_date: start,
        end_date: end,
        status,
      });
    await edition('xmas-2025', 2025, '2025-11-17', '2026-01-03');
    await edition('xmas-2026', 2026, '2026-11-17', '2027-01-03');
    await edition('xmas-2027', 2027, '2027-11-17', '2028-01-03', 'draft');

    const data = await loadEditorData(env.DB, 'xmas-2026', ME);
    expect(data?.seriesId).toBe('xmas');
    expect(data?.editions.map((e) => [e.id, e.past, e.current])).toEqual([
      ['xmas-2027', false, false],
      ['xmas-2026', false, true],
      ['xmas-2025', true, false],
    ]);
    expect(
      (await loadEditorData(env.DB, 'xmas-2025', ME))?.editions.find((e) => e.current)?.past,
    ).toBe(true);
  });

  it('has no editions for a one-off listing', async () => {
    await addListing({ id: 'solo' });
    const data = await loadEditorData(env.DB, 'solo', ME);
    expect(data?.seriesId).toBeNull();
    expect(data?.editions).toEqual([]);
  });
});
