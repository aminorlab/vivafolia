// CSV import: the file reader, every check, and the import itself (ADMIN.md, Import CSV).
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import example from '../../import/vivafolia-import-example.csv?raw';
import template from '../../import/vivafolia-import-template.csv?raw';
import { parseCsv, toCsv } from '../../src/lib/admin/csv';
import {
  checkImport,
  IMPORT_COLUMNS,
  parseTimes,
  type ImportReference,
} from '../../src/lib/admin/import-check';
import { runImport } from '../../src/lib/admin/import-service';
import { addListing, resetData } from './fixtures';

const TODAY = '2026-12-22';
const ref = (over: Partial<ImportReference> = {}): ImportReference => ({
  countries: [
    { id: 'sg', name: 'Singapore' },
    { id: 'jp', name: 'Japan' },
    { id: 'kr', name: 'South Korea' },
    { id: 'th', name: 'Thailand' },
    { id: 'my', name: 'Malaysia' },
  ],
  categories: ['lights', 'street', 'heritage', 'cultural', 'music', 'fire', 'food', 'seasonal'].map(
    (id) => ({ id, label: id[0]!.toUpperCase() + id.slice(1) }),
  ),
  listings: [],
  cities: [],
  ...over,
});

/** One valid row, changed by `over`, under the template's header. */
function file(...rows: Partial<Record<(typeof IMPORT_COLUMNS)[number], string>>[]): string {
  const base: Record<string, string> = {
    kind: 'event',
    name: 'Night Market',
    type_label: 'Market',
    category: 'food',
    during_festival: '',
    one_line: 'Stalls, snacks and live music along the river every weekend night.',
    country: 'sg',
    location: 'address',
    venue_name: 'Riverside',
    street: '',
    city: 'Singapore',
    region: '',
    postal_code: '',
    date_status: 'confirmed',
    start_date: '2027-03-05',
    end_date: '2027-03-07',
    usual_month: '',
    times: '18:00-23:00',
    cost: 'Free',
    official_url: 'https://example.com/market',
    organiser: '',
    source_url: 'https://example.com/market',
    last_checked: '2026-12-10',
    yearly: 'no',
  };
  return toCsv([
    [...IMPORT_COLUMNS],
    ...rows.map((r) => IMPORT_COLUMNS.map((c) => (r as Record<string, string>)[c] ?? base[c]!)),
  ]);
}

describe('reading CSV', () => {
  it('handles quotes, commas, line breaks inside quotes, CRLF, a BOM and blank lines', () => {
    const text = '\uFEFFa,b,c\r\n1,"x, y","say ""hi"""\r\n\r\n"two\nlines",,\r\n';
    expect(parseCsv(text)).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x, y', 'say "hi"'],
      ['two\nlines', '', ''],
    ]);
  });
  it('writes cells back so they read the same', () => {
    const rows = [
      ['a', 'b,c', 'd"e'],
      ['', 'x\ny', ' z'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

describe('the times cell', () => {
  it('reads one time, sessions, days, all day and not announced', () => {
    expect(parseTimes('16:30-22:00')).toEqual({
      times_mode: 'start_end',
      times: [{ days: 'all', start_time: '16:30', end_time: '22:00', last_entry: null }],
    });
    expect(parseTimes('9:00')).toMatchObject({ times: [{ start_time: '09:00', end_time: null }] });
    const sessions = parseTimes('11:00-14:00; 18:00-22:00');
    expect(sessions).toMatchObject({ times_mode: 'sessions' });
    const varies = parseTimes('5 Dec=16:00-22:00 | 12 & 19 Dec=18:00-21:00');
    expect(varies).toMatchObject({
      times_mode: 'varies',
      times: [{ days: '5 Dec' }, { days: '12 & 19 Dec' }],
    });
    expect(parseTimes('all day')).toEqual({ times_mode: 'all_day', times: [] });
    expect(parseTimes('')).toEqual({ times_mode: 'tba', times: [] });
    expect(parseTimes('TBA')).toEqual({ times_mode: 'tba', times: [] });
  });
  it('says what is wrong with a time it cannot read', () => {
    expect(parseTimes('evening')).toHaveProperty('error');
    expect(parseTimes('5 Dec=late')).toHaveProperty('error');
  });
});

describe('the files we hand out', () => {
  it('the template is only the header row, with every column', () => {
    expect(parseCsv(template)).toEqual([[...IMPORT_COLUMNS]]);
  });
  it('the example passes every check: 7 rows, all ready', () => {
    const { report, prepared } = checkImport(example, ref(), TODAY);
    expect(report.fileErrors).toEqual([]);
    expect(report.rows.map((r) => [r.row, r.label, r.errors])).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((n) => [n, 'Ready', []]),
    );
    expect(report.counts).toEqual({ all: 7, ready: 7, warnings: 0, errors: 0 });
    expect(prepared.size).toBe(7);
    // The event in row 2 is during the festival in row 1 of the same file.
    expect(prepared.get(2)!.festivalRow).toBe(1);
  });
});

describe('the file as a whole', () => {
  it('refuses an empty file, unknown columns, missing columns and too many rows', () => {
    expect(checkImport('', ref(), TODAY).report.fileErrors[0]).toMatch(/empty/);
    const unknown = file({}).replace('yearly', 'yearly,extra');
    expect(checkImport(unknown, ref(), TODAY).report.fileErrors.join(' ')).toMatch(/“extra”/);
    const missing = file({}).replace('yearly', 'yearlyy');
    expect(checkImport(missing, ref(), TODAY).report.fileErrors.join(' ')).toMatch(
      /Missing column: yearly/,
    );
    const many = file(...Array.from({ length: 201 }, () => ({})));
    expect(checkImport(many, ref(), TODAY).report.fileErrors[0]).toMatch(/201 rows/);
  });
  it('accepts the columns in any order, with a BOM', () => {
    const [head, row] = parseCsv(file({}));
    const reversed = '\uFEFF' + toCsv([[...head!].reverse(), [...row!].reverse()]);
    expect(checkImport(reversed, ref(), TODAY).report.counts.ready).toBe(1);
  });
});

describe('errors skip a row, and name the column', () => {
  const only = (row: Parameters<typeof file>[0]) =>
    checkImport(file(row), ref(), TODAY).report.rows[0]!;
  it('an impossible date', () => {
    const r = only({ start_date: '2027-02-31' });
    expect(r.label).toBe('Error');
    expect(r.errors[0]).toMatchObject({ field: 'start_date' });
    expect(r.errors[0]!.message).toMatch(/isn’t a real date/);
  });
  it('an end before the start', () => {
    expect(only({ end_date: '2027-03-01' }).errors[0]).toMatchObject({ field: 'end_date' });
  });
  it('an event for the whole country', () => {
    expect(only({ location: 'country' }).errors[0]).toMatchObject({ field: 'location' });
  });
  it('an unknown category or country', () => {
    expect(only({ category: 'sport' }).errors[0]).toMatchObject({ field: 'category' });
    expect(only({ country: 'zz' }).errors[0]).toMatchObject({ field: 'country' });
  });
  it('a missing required field and a link that is not https', () => {
    expect(only({ name: '' }).errors[0]).toMatchObject({ field: 'name' });
    expect(only({ official_url: 'http://example.com' }).errors[0]).toMatchObject({
      field: 'official_url',
    });
    expect(only({ source_url: '' }).errors[0]).toMatchObject({ field: 'source_url' });
  });
  it('a tba row needs its usual month, a dated row needs its start date', () => {
    expect(only({ date_status: 'tba', start_date: '', end_date: '' }).errors[0]).toMatchObject({
      field: 'usual_month',
    });
    expect(only({ start_date: '', end_date: '' }).errors[0]).toMatchObject({ field: 'start_date' });
  });
  it('a row too long for the listing rules is named by its column', () => {
    expect(only({ one_line: 'x'.repeat(121) }).errors[0]).toMatchObject({ field: 'one_line' });
    expect(only({ type_label: 'y'.repeat(31) }).errors[0]).toMatchObject({ field: 'type_label' });
  });
  it('a festival that is not in the file or on the site', () => {
    expect(only({ during_festival: 'Nowhere Fest' }).errors[0]).toMatchObject({
      field: 'during_festival',
    });
  });
  it('a yearly value that is not yes or no', () => {
    expect(only({ yearly: 'maybe' }).errors[0]).toMatchObject({ field: 'yearly' });
  });
});

describe('warnings still import', () => {
  it('flags a possible duplicate of a listing already on the site', () => {
    const r = checkImport(
      file({ name: 'Night Market' }),
      ref({
        listings: [
          {
            id: 'x',
            name: 'Night Market 2027',
            kind: 'event',
            country_id: 'sg',
            start_date: '2027-03-06',
            status: 'published',
            series_id: null,
            edition_year: null,
          },
        ],
      }),
      TODAY,
    ).report.rows[0]!;
    expect(r.label).toBe('Possible duplicate');
    expect(r.level).toBe('warning');
    expect(r.duplicate).toEqual({ name: 'Night Market 2027', status: 'published' });
  });
  it('flags a duplicate earlier in the same file', () => {
    const rows = checkImport(file({}, { start_date: '2027-03-06' }), ref(), TODAY).report.rows;
    expect(rows[0]!.label).toBe('Ready');
    expect(rows[1]!.duplicate).toMatchObject({ status: 'row 1 of this file' });
  });
  it('suggests the spelling already used for a city', () => {
    const r = checkImport(
      file({ country: 'th', city: 'Chiangmai' }),
      ref({ cities: [{ country_id: 'th', locality: 'Chiang Mai', n: 2 }] }),
      TODAY,
    ).report.rows[0]!;
    expect(r.label).toBe('New spelling');
    expect(r.spelling).toEqual({ typed: 'Chiangmai', suggest: 'Chiang Mai', n: 2 });
    // A different city is simply new.
    const other = checkImport(
      file({ country: 'th', city: 'Phuket' }),
      ref({ cities: [{ country_id: 'th', locality: 'Chiang Mai', n: 2 }] }),
      TODAY,
    ).report.rows[0]!;
    expect(other.label).toBe('Ready');
  });
  it('flags a source checked more than 60 days ago, or never', () => {
    expect(
      checkImport(file({ last_checked: '2026-10-01' }), ref(), TODAY).report.rows[0]!.label,
    ).toBe('Old source');
    expect(checkImport(file({ last_checked: '' }), ref(), TODAY).report.rows[0]!.oldSource).toMatch(
      /no check date/,
    );
  });
  it('a yearly row joins the series already on the site', () => {
    const r = checkImport(
      file({ name: 'Night Market', yearly: 'yes' }),
      ref({
        listings: [
          {
            id: 'old',
            name: 'Night Market',
            kind: 'event',
            country_id: 'sg',
            start_date: '2026-03-06',
            status: 'published',
            series_id: 'ser-1',
            edition_year: 2026,
          },
        ],
      }),
      TODAY,
    );
    expect(r.report.rows[0]!.joins).toBe('Night Market');
    expect(r.prepared.get(1)!.joinSeriesId).toBe('ser-1');
  });
});

describe('importing', () => {
  beforeEach(async () => {
    await resetData();
    await env.DB.prepare('DELETE FROM imports').run();
    await env.DB.prepare('DELETE FROM audit_log').run();
    await env.DB.batch(
      ['street', 'heritage', 'cultural', 'music', 'fire', 'seasonal'].map((id) =>
        env.DB.prepare(
          "INSERT OR IGNORE INTO categories (id, label, sort, bg, ink, svg) VALUES (?, ?, 9, '#000000', '#FFFFFF', '<g/>')",
        ).bind(id, id),
      ),
    );
  });
  const NOW = new Date('2026-12-22T03:00:00Z');

  it('adds the example as 7 drafts linked to one import, and logs it', async () => {
    const result = await runImport(
      env.DB,
      'a@b.c',
      'example.csv',
      example,
      { skip: [], cities: {} },
      NOW,
    );
    expect(result).toMatchObject({ ok: true, imported: 7, skipped: 0 });
    const drafts = (
      await env.DB.prepare(
        'SELECT id, name, status, import_id, festival_id, series_id, edition_year FROM listings ORDER BY name',
      ).all()
    ).results;
    expect(drafts).toHaveLength(7);
    expect(
      drafts.every(
        (d) => d.status === 'draft' && d.import_id === (result as { importId: number }).importId,
      ),
    ).toBe(true);
    // The Christmas market is during the winter light-up, in the same file.
    const fest = drafts.find((d) => d.name === 'Sapporo White Illumination')!;
    expect(drafts.find((d) => d.name === 'German Christmas Market in Sapporo')!.festival_id).toBe(
      fest.id,
    );
    // Yearly rows made a series, and the one-off December event did not.
    expect(drafts.filter((d) => d.series_id).length).toBe(6);
    expect(drafts.find((d) => String(d.name).startsWith('December Street'))!.series_id).toBeNull();
    const times = await env.DB.prepare(
      "SELECT days, start_time, end_time FROM listing_times WHERE listing_id = (SELECT id FROM listings WHERE name LIKE 'December Street%') ORDER BY sort",
    ).all();
    expect(times.results).toEqual([
      { days: '5 Dec', start_time: '16:00', end_time: '22:00' },
      { days: '12 & 19 Dec', start_time: '18:00', end_time: '21:00' },
    ]);
    const imp = await env.DB.prepare(
      'SELECT filename, rows_total, rows_imported, rows_skipped, created_by FROM imports',
    ).first();
    expect(imp).toEqual({
      filename: 'example.csv',
      rows_total: 7,
      rows_imported: 7,
      rows_skipped: 0,
      created_by: 'a@b.c',
    });
    const log = await env.DB.prepare(
      "SELECT action, entity, user_email FROM audit_log WHERE entity = 'import'",
    ).all();
    expect(log.results).toEqual([{ action: 'import', entity: 'import', user_email: 'a@b.c' }]);
  });

  it('skips rows with errors and rows the person skipped, and applies a chosen city spelling', async () => {
    const text = file(
      { name: 'Good One' },
      { name: 'Bad Date', start_date: '2027-02-31' },
      { name: 'Skip Me', category: 'lights' },
    );
    const result = await runImport(
      env.DB,
      'a@b.c',
      'x.csv',
      text,
      { skip: [3], cities: { '1': 'Singapura' } },
      NOW,
    );
    expect(result).toMatchObject({ ok: true, imported: 1, skipped: 2 });
    const rows = (await env.DB.prepare('SELECT name, locality FROM listings').all()).results;
    expect(rows).toEqual([{ name: 'Good One', locality: 'Singapura' }]);
  });

  it('refuses to import when nothing is left, and when a skipped festival leaves its event behind', async () => {
    const none = await runImport(
      env.DB,
      'a@b.c',
      'x.csv',
      file({ name: '' }),
      { skip: [], cities: {} },
      NOW,
    );
    expect(none).toMatchObject({ ok: false, status: 422 });
    const orphan = await runImport(
      env.DB,
      'a@b.c',
      'e.csv',
      example,
      { skip: [1], cities: {} },
      NOW,
    );
    expect(orphan).toMatchObject({ ok: false });
    expect((orphan as { message: string }).message).toMatch(
      /row 2 is during the festival in row 1/i,
    );
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM listings').first<{ n: number }>())!.n,
    ).toBe(0);
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM imports').first<{ n: number }>())!.n,
    ).toBe(0);
  });

  it('joins an existing yearly series and links to a festival already on the site', async () => {
    await addListing({ id: 'sun', name: 'Summer Fest', kind: 'festival', country_id: 'sg' });
    await env.DB.prepare(
      "INSERT INTO series (id, country_id, date_pattern, usually_text, usual_month, created_at) VALUES ('ser-1', 'sg', 'announced', '', 3, '2026-01-01T00:00:00Z')",
    ).run();
    await addListing({
      id: 'nm26',
      name: 'Night Market',
      kind: 'event',
      country_id: 'sg',
      series_id: 'ser-1',
      edition_year: 2026,
      start_date: '2026-03-06',
    });
    const text = file({ yearly: 'yes', during_festival: 'summer fest' });
    const result = await runImport(env.DB, 'a@b.c', 'y.csv', text, { skip: [], cities: {} }, NOW);
    expect(result).toMatchObject({ ok: true, imported: 1 });
    const added = await env.DB.prepare(
      'SELECT series_id, edition_year, festival_id FROM listings WHERE import_id IS NOT NULL',
    ).first();
    expect(added).toEqual({ series_id: 'ser-1', edition_year: 2027, festival_id: 'sun' });
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM series').first<{ n: number }>())!.n,
    ).toBe(1);
  });
});
