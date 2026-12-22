// Checking an import file, row by row (ADMIN.md, Import CSV). Nothing here touches the database except `loadReference`,
// which reads what the checks compare against once, so a 200-row file costs a handful of queries, not hundreds.
// `checkImport` is a plain function of the file text and that reference data, so it is easy to test.
import { parseCsv, stripBom } from './csv';
import {
  DATE_STATUSES,
  isHttps,
  isRealDate,
  parseListingInput,
  type ListingInput,
} from './listing-input';
import { looksLike, similarity } from './listing-service';

/** The file's columns, in the order the template has them. Every one must be in the header, with exactly this name. */
export const IMPORT_COLUMNS = [
  'kind',
  'name',
  'type_label',
  'category',
  'during_festival',
  'one_line',
  'country',
  'location',
  'venue_name',
  'street',
  'city',
  'region',
  'postal_code',
  'date_status',
  'start_date',
  'end_date',
  'usual_month',
  'times',
  'cost',
  'official_url',
  'organiser',
  'source_url',
  'last_checked',
  'yearly',
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

/** How many rows one import may hold. Keeps one request, and one batch of writes, a sensible size. */
export const MAX_IMPORT_ROWS = 200;
/** A source checked longer ago than this is flagged (the same 60 days as publishing). */
const OLD_SOURCE_DAYS = 60;

// ───────────────────────── what the checks compare against ─────────────────────────

export interface ImportReference {
  countries: { id: string; name: string }[];
  categories: { id: string; label: string }[];
  listings: {
    id: string;
    name: string;
    kind: 'festival' | 'event';
    country_id: string;
    start_date: string | null;
    status: string;
    series_id: string | null;
    edition_year: number | null;
  }[];
  cities: { country_id: string; locality: string; n: number }[];
}

export async function loadReference(db: D1Database): Promise<ImportReference> {
  const [countries, categories, listings, cities] = await db.batch([
    db.prepare('SELECT id, name FROM countries ORDER BY name'),
    db.prepare('SELECT id, label FROM categories ORDER BY sort'),
    db.prepare(
      `SELECT id, name, kind, country_id, start_date, status, series_id, edition_year
       FROM listings WHERE status <> 'archived'`,
    ),
    db.prepare(
      `SELECT country_id, locality, COUNT(*) AS n FROM listings
       WHERE locality <> '' AND status <> 'archived' GROUP BY country_id, locality`,
    ),
  ]);
  return {
    countries: countries!.results as ImportReference['countries'],
    categories: categories!.results as ImportReference['categories'],
    listings: listings!.results as ImportReference['listings'],
    cities: cities!.results as ImportReference['cities'],
  };
}

// ───────────────────────── what a check says ─────────────────────────

export interface Issue {
  /** The column to fix, such as 'start_date'. */
  field: string;
  message: string;
}

export interface CheckedRow {
  /** The row's place in the file, counting the first row after the header as 1. */
  row: number;
  level: 'ready' | 'warning' | 'error';
  label: 'Ready' | 'Possible duplicate' | 'New spelling' | 'Old source' | 'Error';
  title: string;
  /** 'Event · Seasonal' */
  sub: string;
  where: string;
  when: string;
  errors: Issue[];
  duplicate: { name: string; status: string } | null;
  spelling: { typed: string; suggest: string; n: number } | null;
  oldSource: string | null;
  /** The yearly series this row adds an edition to, when it joins one. */
  joins: string | null;
}

export interface CheckReport {
  /** Problems with the file as a whole. When there are any, there are no rows. */
  fileErrors: string[];
  columns: number;
  rows: CheckedRow[];
  counts: { all: number; ready: number; warnings: number; errors: number };
}

/** A row that can be imported, with what the importer needs to link it up. */
export interface PreparedRow {
  row: number;
  input: ListingInput;
  /** An existing festival it is during, or a festival row of the same file (resolved when importing). */
  festivalId: string | null;
  festivalRow: number | null;
  /** The yearly series it joins, when an earlier edition is already on the site. */
  joinSeriesId: string | null;
}

export interface CheckResult {
  report: CheckReport;
  prepared: Map<number, PreparedRow>;
}

// ───────────────────────── small readers ─────────────────────────

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = [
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

function dayMonth(d: string): string {
  return `${Number(d.slice(8, 10))} ${MONTH[Number(d.slice(5, 7)) - 1]}`;
}

/** The dates as the Check table shows them: '4 – 11 Feb 2027', '27 Nov 2026 – 3 Jan 2027', 'Usually November · TBA'. */
function whenText(
  status: string,
  start: string,
  end: string,
  month: number | null,
  expected: boolean,
): string {
  let text: string;
  if (status === 'tba') {
    text = month ? `Usually ${MONTH_FULL[month - 1]} · TBA` : 'TBA';
    return text;
  }
  if (!start) text = '—';
  else if (!isRealDate(start)) text = start;
  else if (!end || !isRealDate(end) || end === start) {
    text = `${dayMonth(start)} ${start.slice(0, 4)}`;
  } else if (start.slice(0, 7) === end.slice(0, 7)) {
    text = `${Number(start.slice(8, 10))} – ${dayMonth(end)} ${end.slice(0, 4)}`;
  } else if (start.slice(0, 4) === end.slice(0, 4)) {
    text = `${dayMonth(start)} – ${dayMonth(end)} ${end.slice(0, 4)}`;
  } else {
    text = `${dayMonth(start)} ${start.slice(0, 4)} – ${dayMonth(end)} ${end.slice(0, 4)}`;
  }
  return expected ? `Expected ${text}` : text;
}

const TIME_RANGE = /^(\d{1,2}:\d{2})(?:\s*-\s*(\d{1,2}:\d{2}))?$/;
const hhmm = (t: string) => t.padStart(5, '0');

type Times = Pick<ListingInput, 'times_mode' | 'times'>;

/**
 * The `times` cell: '16:30-22:00' (one time), '11:00-14:00; 18:00-22:00' (several sessions),
 * '5 Dec=16:00-22:00 | 12 & 19 Dec=18:00-21:00' (varies by day), 'all day', or 'tba' (also when empty).
 */
export function parseTimes(cell: string): Times | { error: string } {
  const text = cell.trim();
  const lower = text.toLowerCase();
  if (!text || lower === 'tba' || lower === 'not announced')
    return { times_mode: 'tba', times: [] };
  if (lower === 'all day') return { times_mode: 'all_day', times: [] };
  const range = (part: string) => {
    const m = TIME_RANGE.exec(part.trim());
    return m ? { start_time: hhmm(m[1]!), end_time: m[2] ? hhmm(m[2]) : null } : null;
  };
  const wrong = {
    error:
      'Write times like 16:30-22:00, several as 11:00-14:00; 18:00-22:00, or per day as 5 Dec=16:00-22:00 | 12 Dec=18:00-21:00. Or use all day, or tba.',
  };
  if (text.includes('=')) {
    const times: Times['times'] = [];
    for (const part of text.split('|')) {
      const [days, ...rest] = part.split('=');
      const r = range(rest.join('='));
      if (!days?.trim() || !r) return wrong;
      times.push({ days: days.trim(), ...r, last_entry: null });
    }
    return { times_mode: 'varies', times };
  }
  const parts = text.split(';');
  const times: Times['times'] = [];
  for (const part of parts) {
    const r = range(part);
    if (!r) return wrong;
    times.push({ days: 'all', ...r, last_entry: null });
  }
  return { times_mode: parts.length > 1 ? 'sessions' : 'start_end', times };
}

/** A city spelled without spaces, capitals or accents, so 'Chiangmai' and 'Chiang Mai' compare equal. */
function cityKey(city: string): string {
  return city
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length]!;
}

/** The existing spelling this city is probably meant to be, when it is not spelled the same. */
function spellingFor(
  city: string,
  countryId: string,
  cities: ImportReference['cities'],
): { suggest: string; n: number } | null {
  const same = cities.filter((c) => c.country_id === countryId);
  if (!city || same.some((c) => c.locality === city)) return null;
  const key = cityKey(city);
  const near = same
    .filter((c) => {
      const other = cityKey(c.locality);
      return other === key || (key.length >= 5 && editDistance(key, other) <= 1);
    })
    .sort((a, b) => b.n - a.n)[0];
  return near ? { suggest: near.locality, n: near.n } : null;
}

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Which column a listing field's problem belongs to. */
function columnOf(path: string): string {
  const head = path.split('.')[0]!;
  const map: Record<string, string> = {
    category_id: 'category',
    festival_id: 'during_festival',
    country_id: 'country',
    location_scope: 'location',
    locality: 'city',
    admin_area: 'region',
    typical_month: 'usual_month',
    times: 'times',
    times_mode: 'times',
    cost_text: 'cost',
    organiser_name: 'organiser',
    sources: path.endsWith('last_checked') ? 'last_checked' : 'source_url',
    series: 'yearly',
    edition_year: 'start_date',
  };
  return map[head] ?? head;
}

const keyOf = (name: string) => name.trim().toLowerCase();
const yes = new Set(['yes', 'y', 'true', '1']);
const no = new Set(['', 'no', 'n', 'false', '0']);

// ───────────────────────── the check ─────────────────────────

/**
 * Checks the whole file. `today` is a date (YYYY-MM-DD) so tests don't depend on the clock.
 * Errors skip a row; warnings (a duplicate, a new spelling, an old source) still import.
 */
export function checkImport(text: string, ref: ImportReference, today: string): CheckResult {
  const empty = (fileErrors: string[], columns = 0): CheckResult => ({
    report: { fileErrors, columns, rows: [], counts: { all: 0, ready: 0, warnings: 0, errors: 0 } },
    prepared: new Map(),
  });

  const table = parseCsv(stripBom(text));
  if (table.length === 0) return empty(['The file is empty. Start from the template.']);
  const header = table[0]!.map((h) => h.trim());
  const known = new Set<string>(IMPORT_COLUMNS);
  const unknown = header.filter((h) => !known.has(h));
  const missing = IMPORT_COLUMNS.filter((c) => !header.includes(c));
  const fileErrors: string[] = [];
  if (unknown.length) {
    fileErrors.push(
      `Column${unknown.length === 1 ? '' : 's'} we don’t use: ${unknown.map((u) => `“${u}”`).join(', ')}. Column names must match the template exactly.`,
    );
  }
  if (missing.length)
    fileErrors.push(`Missing column${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}.`);
  const dupes = header.filter((h, i) => h && header.indexOf(h) !== i);
  if (dupes.length) fileErrors.push(`Column “${dupes[0]}” appears twice.`);
  const body = table.slice(1);
  if (!fileErrors.length && body.length === 0)
    fileErrors.push('The file has a header but no rows.');
  if (!fileErrors.length && body.length > MAX_IMPORT_ROWS) {
    fileErrors.push(
      `The file has ${body.length} rows. Import up to ${MAX_IMPORT_ROWS} at a time, so each batch stays easy to check.`,
    );
  }
  if (fileErrors.length) return empty(fileErrors, header.length);

  const countryName = (id: string) => ref.countries.find((c) => c.id === id)?.name ?? id;
  const prepared = new Map<number, PreparedRow>();
  const rows: CheckedRow[] = [];
  const pending: {
    checked: CheckedRow;
    cells: Record<string, string>;
    input: ListingInput | null;
  }[] = [];

  // Pass 1: each row on its own.
  body.forEach((cellsList, index) => {
    const row = index + 1;
    const cells: Record<string, string> = {};
    header.forEach((h, i) => (cells[h] = (cellsList[i] ?? '').trim()));
    const errors: Issue[] = [];
    const err = (field: string, message: string) => errors.push({ field, message });
    if (cellsList.length !== header.length) {
      err(
        'row',
        `This row has ${cellsList.length} cells but the header has ${header.length}. Check for a missing or extra comma.`,
      );
    }
    const need = (field: ImportColumn, label = field as string) => {
      if (!cells[field]) err(field, `${label} is required.`);
    };

    const kind = cells.kind!.toLowerCase();
    if (!cells.kind) err('kind', 'kind is required.');
    else if (kind !== 'festival' && kind !== 'event')
      err('kind', 'kind must be festival or event.');
    need('name');
    need('one_line');
    need('category');
    need('country');
    need('location');
    need('date_status');
    need('official_url');
    need('source_url');

    const country = cells.country!.toLowerCase();
    if (cells.country && !ref.countries.some((c) => c.id === country)) {
      err(
        'country',
        `“${cells.country}” isn’t a country code we know. Use a two-letter code like sg.`,
      );
    }
    const cat = ref.categories.find(
      (c) =>
        c.id === cells.category!.toLowerCase() ||
        c.label.toLowerCase() === cells.category!.toLowerCase(),
    );
    if (cells.category && !cat) {
      err(
        'category',
        `“${cells.category}” isn’t a category. Use ${ref.categories.map((c) => c.id).join(', ')}.`,
      );
    }
    const scope = cells.location!.toLowerCase();
    if (cells.location && !['country', 'area', 'address'].includes(scope)) {
      err('location', 'location must be country, area or address.');
    } else if (scope === 'country' && kind === 'event') {
      err('location', 'An event can’t cover a whole country. Use area or address.');
    }
    const status = cells.date_status!.toLowerCase();
    if (cells.date_status && !(DATE_STATUSES as readonly string[]).includes(status)) {
      err('date_status', 'date_status must be confirmed, expected or tba.');
    }
    const badDate = (field: 'start_date' | 'end_date' | 'last_checked') => {
      const v = cells[field]!;
      if (v && !isRealDate(v))
        err(field, `“${v}” isn’t a real date. Use YYYY-MM-DD, like 2027-02-04.`);
    };
    badDate('start_date');
    badDate('end_date');
    badDate('last_checked');
    if (status !== 'tba' && status && !cells.start_date) {
      err('start_date', 'start_date is required unless date_status is tba.');
    }
    if (
      cells.start_date &&
      cells.end_date &&
      isRealDate(cells.start_date) &&
      isRealDate(cells.end_date)
    ) {
      if (cells.end_date < cells.start_date)
        err('end_date', 'The end date can’t be before the start date.');
    }
    if (cells.last_checked && isRealDate(cells.last_checked) && cells.last_checked > today) {
      err('last_checked', 'The check date can’t be in the future.');
    }
    let month: number | null = null;
    if (cells.usual_month) {
      month = Number(cells.usual_month);
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        err('usual_month', 'usual_month must be a number from 1 to 12.');
        month = null;
      }
    } else if (status === 'tba')
      err('usual_month', 'usual_month is required when date_status is tba.');
    for (const f of ['official_url', 'source_url'] as const) {
      if (cells[f] && !isHttps(cells[f]!)) err(f, `${f} must start with https://`);
    }
    const timesParsed = parseTimes(cells.times!);
    if ('error' in timesParsed) err('times', timesParsed.error);
    const yearlyCell = cells.yearly!.toLowerCase();
    if (!yes.has(yearlyCell) && !no.has(yearlyCell)) err('yearly', 'yearly must be yes or no.');
    const yearly = yes.has(yearlyCell);
    if (kind === 'festival' && cells.during_festival) {
      err('during_festival', 'A festival can’t be during another festival.');
    }

    const input: ListingInput | null = (() => {
      if (errors.length) return null;
      const tba = status === 'tba';
      const times = timesParsed as Times;
      const raw = {
        kind,
        name: cells.name,
        type_label: cells.type_label,
        category_id: cat!.id,
        festival_id: null,
        one_line: cells.one_line,
        country_id: country,
        location_scope: scope,
        venue_name: cells.venue_name,
        street: cells.street,
        locality: cells.city,
        admin_area: cells.region,
        postal_code: cells.postal_code,
        date_status: status,
        start_date: tba ? null : cells.start_date || null,
        end_date: tba ? null : cells.end_date || null,
        typical_month: month,
        edition_year: null,
        times_mode: times.times_mode,
        times: times.times,
        cost_text: cells.cost,
        is_free: cells.cost.toLowerCase() === 'free',
        official_url: cells.official_url,
        organiser_name: cells.organiser || null,
        sources: [
          {
            url: cells.source_url,
            note: null,
            last_checked: cells.last_checked || null,
            is_primary: true,
          },
        ],
        series: yearly
          ? {
              date_pattern: 'announced',
              pattern_rule: null,
              usually_text: '',
              usual_month:
                month ?? (cells.start_date ? Number(cells.start_date.slice(5, 7)) : null),
              calendar: [],
            }
          : null,
      };
      const parsed = parseListingInput(raw);
      if (!parsed.ok) {
        for (const [path, message] of Object.entries(parsed.errors)) err(columnOf(path), message);
        return null;
      }
      return parsed.input;
    })();

    const checked: CheckedRow = {
      row,
      level: errors.length ? 'error' : 'ready',
      label: errors.length ? 'Error' : 'Ready',
      title: cells.name || '(no name)',
      sub: [kind === 'festival' ? 'Festival' : kind === 'event' ? 'Event' : '', cat?.label ?? '']
        .filter(Boolean)
        .join(' · '),
      where: [
        country ? countryName(country) : '',
        scope === 'country' ? 'Whole country' : cells.venue_name || cells.city,
      ]
        .filter(Boolean)
        .join(' · '),
      when: whenText(status, cells.start_date!, cells.end_date!, month, status === 'expected'),
      errors,
      duplicate: null,
      spelling: null,
      oldSource: null,
      joins: null,
    };
    rows.push(checked);
    pending.push({ checked, cells, input });
  });

  // Pass 2: checks that look at other rows and at what is already on the site.
  const earlier: { row: number; name: string; country: string; start: string | null }[] = [];
  for (const p of pending) {
    const { checked, cells } = p;
    let input = p.input;
    const country = cells.country!.toLowerCase();
    let festivalId: string | null = null;
    let festivalRow: number | null = null;

    if (input && cells.during_festival) {
      const key = keyOf(cells.during_festival);
      const inFile = pending.find(
        (o) =>
          o !== p &&
          o.cells.kind!.toLowerCase() === 'festival' &&
          o.cells.country!.toLowerCase() === country &&
          keyOf(o.cells.name!) === key,
      );
      if (inFile) {
        if (inFile.checked.level === 'error') {
          checked.errors.push({
            field: 'during_festival',
            message: `The festival “${cells.during_festival}” (row ${inFile.checked.row}) has an error, so this row can’t join it yet.`,
          });
        } else festivalRow = inFile.checked.row;
      } else {
        const onSite = ref.listings.find(
          (l) => l.kind === 'festival' && l.country_id === country && keyOf(l.name) === key,
        );
        if (onSite) festivalId = onSite.id;
        else {
          checked.errors.push({
            field: 'during_festival',
            message: `No festival called “${cells.during_festival}” in this file or on the site.`,
          });
        }
      }
      if (checked.errors.length) input = null;
    }

    if (checked.errors.length || !input) {
      checked.level = 'error';
      checked.label = 'Error';
      continue;
    }

    // Possible duplicate: on the site, or earlier in this file.
    const onSite = ref.listings.find(
      (l) =>
        l.country_id === country && looksLike(input!.name, input!.start_date, l.name, l.start_date),
    );
    const inFile = earlier.find(
      (e) => e.country === country && looksLike(input!.name, input!.start_date, e.name, e.start),
    );
    if (onSite) checked.duplicate = { name: onSite.name, status: onSite.status };
    else if (inFile)
      checked.duplicate = { name: inFile.name, status: `row ${inFile.row} of this file` };

    const spelling = spellingFor(input.locality, country, ref.cities);
    if (spelling) checked.spelling = { typed: input.locality, ...spelling };

    const checkedOn = input.sources[0]?.last_checked ?? null;
    if (!checkedOn) checked.oldSource = 'The source has no check date, so it will need a re-check.';
    else if (daysBetween(checkedOn, today) > OLD_SOURCE_DAYS) {
      checked.oldSource = `The source was last checked ${daysBetween(checkedOn, today)} days ago.`;
    }

    // A yearly row joins the series of an earlier edition when one is on the site, else it starts one.
    let joinSeriesId: string | null = null;
    if (input.series) {
      const edition = input.start_date
        ? Number(input.start_date.slice(0, 4))
        : Number(today.slice(0, 4));
      const series = ref.listings.find(
        (l) =>
          l.series_id &&
          l.country_id === country &&
          l.kind === input!.kind &&
          l.edition_year !== edition &&
          similarity(input!.name, l.name) >= 0.9,
      );
      if (series) {
        joinSeriesId = series.series_id;
        checked.joins = series.name;
      }
    }

    if (checked.duplicate || checked.spelling || checked.oldSource) {
      checked.level = 'warning';
      checked.label = checked.duplicate
        ? 'Possible duplicate'
        : checked.spelling
          ? 'New spelling'
          : 'Old source';
    }
    earlier.push({ row: checked.row, name: input.name, country, start: input.start_date });
    prepared.set(checked.row, { row: checked.row, input, festivalId, festivalRow, joinSeriesId });
  }

  const count = (level: CheckedRow['level']) => rows.filter((r) => r.level === level).length;
  return {
    report: {
      fileErrors: [],
      columns: header.length,
      rows,
      counts: {
        all: rows.length,
        ready: count('ready'),
        warnings: count('warning'),
        errors: count('error'),
      },
    },
    prepared,
  };
}
