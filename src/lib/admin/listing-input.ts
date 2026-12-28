// What the admin may send for a listing, and the rules it must meet (ADMIN.md, Validation).
// One module, used by the save API now and by the editor's own checks later, so the browser and the server
// can never disagree about what is valid.
//
// Two levels:
//  1. `parseListingInput`: the shape. Always enforced, even for a half-finished draft (a bad date, a link that
//     isn't https, a one-liner over 120 characters). These mirror the database CHECKs, so a draft can always be saved.
//  2. `publishChecks`: completeness. Enforced when publishing and when saving a published listing. This is the
//     "Before you publish" list; each item names the field to fix.
import { z } from 'zod';
import { KEY_PATTERN } from './images';

export const PLACEHOLDER_NAME = 'Untitled draft';

export const KINDS = ['festival', 'event'] as const;
export const SCOPES = ['country', 'area', 'address'] as const;
export const DATE_STATUSES = ['confirmed', 'expected', 'tba'] as const;
export const IMAGE_SOURCES = ['own', 'licence', 'permission'] as const;
export const TIMES_MODES = ['all_day', 'start_end', 'sessions', 'varies', 'tba'] as const;
export const CHANGE_STATUSES = ['none', 'postponed', 'cancelled'] as const;
export const DATE_PATTERNS = ['fixed', 'weekday_rule', 'calendar', 'announced'] as const;

// ───────────────────────── small checks ─────────────────────────

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isRealDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function isHttps(value: string): boolean {
  if (!value.startsWith('https://')) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** 'Sapporo Snow Festival!' becomes 'sapporo-snow-festival'. Used for permanent addresses. */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return slug || 'listing';
}

/** 'https://www.example.com/a' becomes 'example.com' (shown as "From example.com"). */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// ───────────────────────── shape ─────────────────────────

const text = (max: number, label: string) =>
  z.string().trim().max(max, `${label} can be at most ${max} characters.`);
const optionalDate = z
  .string()
  .nullable()
  .refine((v) => v === null || v === '' || isRealDate(v), 'Use a real date, like 2027-02-04.')
  .transform((v) => (v ? v : null));
const optionalUrl = (label: string) =>
  z
    .string()
    .trim()
    .refine((v) => v === '' || isHttps(v), `${label} must start with https://`);
const hhmm = z.string().regex(TIME, 'Use a time like 19:45.');

const timeRow = z.object({
  days: text(40, 'Days').default('all'),
  start_time: hhmm,
  end_time: hhmm.nullable().default(null),
  last_entry: hhmm.nullable().default(null),
});

const sourceRow = z.object({
  url: z.string().trim().refine(isHttps, 'The source link must start with https://'),
  note: text(120, 'The note').nullable().default(null),
  last_checked: optionalDate.default(null),
  is_primary: z.boolean().default(false),
});

const calendarRow = z
  .object({
    year: z.number().int().min(2000).max(2100),
    start_date: z.string().refine(isRealDate, 'Use a real date, like 2027-01-22.'),
    end_date: optionalDate.default(null),
    source_url: z.string().trim().refine(isHttps, 'The source link must start with https://'),
  })
  .superRefine((row, ctx) => {
    if (isRealDate(row.start_date) && Number(row.start_date.slice(0, 4)) !== row.year) {
      ctx.addIssue({
        code: 'custom',
        path: ['start_date'],
        message: `The start date should be in ${row.year}.`,
      });
    }
    if (row.end_date && isRealDate(row.start_date) && row.end_date < row.start_date) {
      ctx.addIssue({
        code: 'custom',
        path: ['end_date'],
        message: 'The end date can’t be before the start date.',
      });
    }
  });

const seriesInput = z.object({
  date_pattern: z.enum(DATE_PATTERNS),
  pattern_rule: text(200, 'The rule').nullable().default(null),
  usually_text: text(80, 'The "Usually…" text').default(''),
  usual_month: z.number().int().min(1).max(12).nullable().default(null),
  /** Official lunar or religious dates, one per year, copied from the organiser or tourism board. */
  calendar: z
    .array(calendarRow)
    .max(40)
    .refine((rows) => new Set(rows.map((r) => r.year)).size === rows.length, {
      message: 'Each year can be entered only once.',
    })
    .default([]),
});

/** The picture on a listing page. Alt text, credit and a source are required with it (ADMIN.md, 3a). */
export const imageInput = z
  .object({
    key: z.string().regex(KEY_PATTERN, 'That picture isn’t one we stored.'),
    w: z.number().int().min(1200, 'The picture needs to be at least 1200 px wide.'),
    h: z.number().int().min(1),
    alt: z
      .string()
      .trim()
      .min(1, 'Say what the picture shows.')
      .max(200, 'Keep it to 200 characters.'),
    credit: z.string().trim().min(1, 'Add a credit.').max(120, 'Keep it to 120 characters.'),
    source: z.enum(IMAGE_SOURCES, 'Say where the photo comes from.'),
    source_note: z.string().trim().max(300, 'Keep it to 300 characters.').default(''),
    focus_x: z.number().int().min(0).max(100).default(50),
    focus_y: z.number().int().min(0).max(100).default(50),
  })
  .superRefine((v, ctx) => {
    if (v.source !== 'own' && !v.source_note) {
      ctx.addIssue({
        code: 'custom',
        path: ['source_note'],
        message:
          v.source === 'licence'
            ? 'Add the licence name and a link to it.'
            : 'Say who gave permission and when.',
      });
    }
  });
export type ImageInput = z.infer<typeof imageInput>;

export const listingInputSchema = z.object({
  kind: z.enum(KINDS),
  name: text(120, 'The name').default(''),
  type_label: text(30, 'The type').default(''),
  category_id: z.string().trim().min(1).nullable().default(null),
  festival_id: z.string().trim().min(1).nullable().default(null),
  one_line: z
    .string()
    .max(120, 'Keep the description to 120 characters or fewer.')
    .refine((v) => !/[\r\n]/.test(v), 'The description must be a single line.')
    .default(''),
  country_id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}$/, 'Choose a country.'),
  location_scope: z.enum(SCOPES).default('address'),
  venue_name: text(120, 'The venue').default(''),
  street: text(120, 'The address').default(''),
  street2: text(120, 'The address').default(''),
  locality: text(80, 'The city').default(''),
  admin_area: text(80, 'The region').default(''),
  postal_code: text(20, 'The postal code').default(''),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
  map_url: optionalUrl('The map link').default(''),
  date_status: z.enum(DATE_STATUSES).default('tba'),
  start_date: optionalDate.default(null),
  end_date: optionalDate.default(null),
  typical_month: z.number().int().min(1).max(12).nullable().default(null),
  edition_year: z.number().int().min(1900).max(2200).nullable().default(null),
  times_mode: z.enum(TIMES_MODES).default('all_day'),
  times: z.array(timeRow).max(12).default([]),
  recurrence: text(120, 'The repeat rule').nullable().default(null),
  change_status: z.enum(CHANGE_STATUSES).default('none'),
  rescheduled_from: optionalDate.default(null),
  when_override: text(120, 'The dates text').nullable().default(null),
  cost_text: text(120, 'The cost').default(''),
  is_free: z.boolean().default(false),
  official_url: optionalUrl('The official link').default(''),
  organiser_name: z
    .string()
    .trim()
    .nullable()
    .default(null)
    .refine(
      (v) => v === null || v === '' || (v.length >= 2 && v.length <= 80),
      'The organiser name must be 2 to 80 characters, or empty.',
    )
    .transform((v) => (v ? v : null)),
  sources: z.array(sourceRow).max(12).default([]),
  /** The listing page's picture, or null for the category drawing. */
  image: imageInput.nullable().default(null),
  /** Present for a yearly festival or event; null or missing for a one-off. */
  series: seriesInput.nullable().default(null),
});

export type ListingInput = z.infer<typeof listingInputSchema>;
export type TimeRow = ListingInput['times'][number];
export type SourceRow = ListingInput['sources'][number];
export type SeriesInput = z.infer<typeof seriesInput>;

export type FieldErrors = Record<string, string>;

export const FIELD_NAMES = Object.keys(listingInputSchema.shape);

/**
 * Normalises a half-finished form into what is stored: blank text for blank fields, one primary source,
 * and no times for All day / Not announced. Run before checking.
 */
export function normaliseInput(input: ListingInput): ListingInput {
  const out: ListingInput = { ...input };
  if (out.times_mode === 'all_day' || out.times_mode === 'tba') out.times = [];
  if (out.location_scope === 'country') {
    // The whole country: no single place, no map point.
    out.venue_name = '';
    out.street = '';
    out.street2 = '';
    out.postal_code = '';
    out.latitude = null;
    out.longitude = null;
  }
  if (out.date_status === 'tba') {
    // To be announced: no dates yet, only a usual month.
    out.start_date = null;
    out.end_date = null;
  }
  if (out.end_date && out.end_date === out.start_date) out.end_date = null;
  if (out.is_free && out.cost_text === '') out.cost_text = 'Free';
  if (out.sources.length) {
    const first = out.sources.findIndex((s) => s.is_primary);
    out.sources = out.sources.map((s, i) => ({ ...s, is_primary: i === (first < 0 ? 0 : first) }));
  }
  return out;
}

/**
 * Reads a stored listing back into the form's shape without judging it, so an older row with a rule problem
 * still opens in the editor (the problem then shows beside the field when it is saved).
 */
export function coerceListingInput(raw: unknown): ListingInput {
  return normaliseInput(listingInputSchema.parse(raw));
}

/**
 * The shape check, as errors keyed by field. Nested problems use paths such as 'times.0.start_time' or
 * 'sources.1.url'. Empty when the input is acceptable as a draft.
 */
export function parseListingInput(
  raw: unknown,
  selfId: string | null = null,
): { ok: true; input: ListingInput } | { ok: false; errors: FieldErrors } {
  const parsed = listingInputSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: FieldErrors = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join('.') || 'form';
      if (!(key in errors)) errors[key] = issue.message;
    }
    return { ok: false, errors };
  }
  const input = normaliseInput(parsed.data);
  const errors: FieldErrors = {};

  if (input.start_date && input.end_date && input.end_date < input.start_date) {
    errors.end_date = 'The end date can’t be before the start date.';
  }
  if ((input.latitude === null) !== (input.longitude === null)) {
    errors[input.latitude === null ? 'latitude' : 'longitude'] =
      'Latitude and longitude go together. Fill in both or neither.';
  }
  if (input.location_scope === 'country' && input.kind !== 'festival') {
    errors.location_scope = 'Only festivals can cover a whole country.';
  }
  if (input.festival_id && input.festival_id === selfId) {
    errors.festival_id = 'A listing can’t be during itself.';
  }
  if (input.festival_id && input.kind === 'festival') {
    errors.festival_id = 'A festival can’t sit inside another festival.';
  }
  if (input.series && input.recurrence) {
    errors.recurrence = 'A yearly listing can’t also repeat weekly. Choose one.';
  }
  if (input.rescheduled_from && !isRealDate(input.rescheduled_from)) {
    errors.rescheduled_from = 'Use a real date, like 2027-02-04.';
  }
  if (input.series && input.edition_year !== null && input.start_date) {
    const year = Number(input.start_date.slice(0, 4));
    const lateDecember = input.start_date.slice(5, 7) === '12';
    if (input.edition_year !== year && !(lateDecember && input.edition_year === year + 1)) {
      errors.edition_year = `The edition year should be ${year} to match the start date${lateDecember ? ` (or ${year + 1}, for an edition that starts in late December)` : ''}.`;
    }
  }
  // Times: the structure must make sense whenever rows exist. Missing rows are a publish check.
  input.times.forEach((t, i) => {
    if (input.times_mode === 'varies' && !t.days.trim()) {
      errors[`times.${i}.days`] = 'Say which days these times are for, like “24 & 31 Dec”.';
    }
    if (input.times_mode !== 'varies' && t.days !== 'all') {
      errors[`times.${i}.days`] = 'Only “Varies by day” takes a days label.';
    }
  });
  if (input.times_mode === 'start_end' && input.times.length > 1) {
    errors['times'] = 'Start & end takes one time. Choose “Several sessions” for more.';
  }
  if (input.sources.length) {
    const seen = new Set<string>();
    input.sources.forEach((s, i) => {
      if (seen.has(s.url)) errors[`sources.${i}.url`] = 'This source is already listed.';
      seen.add(s.url);
    });
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, input };
}

// ───────────────────────── publishing ─────────────────────────

/** One line of the "Before you publish" list, in the prototype's words. */
export interface Check {
  id:
    | 'name'
    | 'category'
    | 'one_line'
    | 'when'
    | 'times'
    | 'venue'
    | 'cost'
    | 'official_link'
    | 'source'
    | 'change_source'
    | 'every_year';
  /** The line as shown in the checklist. */
  label: string;
  ok: boolean;
  /** The field to fix, and what is wrong. Present only when `ok` is false. */
  field?: string;
  message?: string;
}

const MS_DAY = 86_400_000;
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / MS_DAY);
}

/**
 * The completeness rules for a listing that is public (ADMIN.md, Validation: "Publishing also requires"). `today` is
 * a parameter so tests don't depend on the clock. `input` should already have passed `parseListingInput`.
 */
export function publishChecks(input: ListingInput, today: string, sourceDays = 60): Check[] {
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);
  const bad = (id: Check['id'], label: string, field: string, message: string) =>
    add({ id, label, ok: false, field, message });
  const good = (id: Check['id'], label: string) => add({ id, label, ok: true });

  // Name, kind and type
  const name = input.name.trim();
  if (name.length < 2 || name === PLACEHOLDER_NAME) {
    bad(
      'name',
      'Name, kind and type',
      'name',
      'Give it a name. “Untitled draft” can’t be published.',
    );
  } else good('name', 'Name, kind and type');

  // Category
  if (!input.category_id) bad('category', 'Category', 'category_id', 'Choose a category.');
  else good('category', 'Category');

  // One-line description
  if (input.one_line.trim().length < 20) {
    bad(
      'one_line',
      'One-line description',
      'one_line',
      'Write at least 20 characters in your own words.',
    );
  } else good('one_line', 'One-line description');

  // When
  const whenLabel = 'When';
  if (input.date_status === 'tba') {
    if (input.typical_month === null && !(input.series && input.series.usual_month)) {
      bad('when', whenLabel, 'typical_month', 'Choose the month it usually happens in.');
    } else good('when', whenLabel);
  } else if (!input.start_date) {
    bad(
      'when',
      whenLabel,
      'start_date',
      'Add the start date, or set the dates to “To be announced”.',
    );
  } else good('when', whenLabel);

  // Times
  const timesLabel = 'Times';
  const n = input.times.length;
  if (input.times_mode === 'start_end' && n !== 1) {
    bad('times', timesLabel, 'times', 'Add the start time (and the end time, if it has one).');
  } else if (
    input.times_mode === 'sessions' &&
    (n < 2 || input.times.some((t) => t.days !== 'all'))
  ) {
    bad('times', timesLabel, 'times', 'Add at least two sessions.');
  } else if (
    input.times_mode === 'varies' &&
    (n < 1 || input.times.some((t) => !t.days.trim() || t.days === 'all'))
  ) {
    bad(
      'times',
      timesLabel,
      'times',
      'Add the times for each day, with a days label on every row.',
    );
  } else good('times', timesLabel);

  // Venue
  if (input.location_scope === 'address') {
    if (!input.venue_name.trim()) {
      bad(
        'venue',
        'Venue name (or choose Area)',
        'venue_name',
        'Add the main venue, or switch Location to “Area” or “Whole country”.',
      );
    } else if (!input.locality.trim()) {
      bad('venue', 'Venue name (or choose Area)', 'locality', 'Add the city.');
    } else good('venue', 'Venue name (or choose Area)');
  } else if (input.location_scope === 'area') {
    if (!input.locality.trim() && !input.admin_area.trim()) {
      bad('venue', 'Where', 'locality', 'Add the city or region.');
    } else good('venue', 'Where');
  } else good('venue', 'Where');

  // Cost
  if (!input.cost_text.trim())
    bad('cost', 'Cost', 'cost_text', 'Add the cost as published, or “Free”.');
  else good('cost', 'Cost');

  // Official link
  if (!isHttps(input.official_url)) {
    bad(
      'official_link',
      'Official link (https)',
      'official_url',
      'Add the official page, starting with https://',
    );
  } else good('official_link', 'Official link (https)');

  // A source checked within the owner's limit (Settings › Publishing, 60 days to start with)
  const checked = input.sources
    .map((s) => s.last_checked)
    .filter((d): d is string => d !== null)
    .sort();
  const latest = checked[checked.length - 1];
  if (input.sources.length === 0) {
    bad('source', 'Source checked today', 'sources', 'Add at least one source.');
  } else if (!latest || daysBetween(latest, today) > sourceDays) {
    bad(
      'source',
      'Source checked today',
      'sources',
      `Check a source and mark it as checked. It needs to be within the last ${sourceDays} days.`,
    );
  } else good('source', 'Source checked today');

  // A postponed or cancelled notice needs a source checked today
  if (input.change_status !== 'none') {
    const label =
      input.change_status === 'cancelled'
        ? 'Cancelled: source checked today'
        : 'Postponed: source checked today';
    if (!latest || daysBetween(latest, today) > 1) {
      bad(
        'change_source',
        label,
        'sources',
        `Before you mark it ${input.change_status}, check a source today.`,
      );
    } else good('change_source', label);
  }

  // Yearly pattern
  if (input.series) {
    const p = input.series;
    if ((p.date_pattern === 'fixed' || p.date_pattern === 'weekday_rule') && !p.pattern_rule) {
      bad('every_year', 'Every year', 'series.pattern_rule', 'Say how the dates repeat each year.');
    } else if (!p.usual_month && input.typical_month === null && !input.start_date) {
      bad('every_year', 'Every year', 'series.usual_month', 'Choose the usual month.');
    } else good('every_year', 'Every year');
  }

  return checks;
}

/** The failing checks as errors keyed by field, in the form the editor shows beside each field. */
export function checksToErrors(checks: Check[]): FieldErrors {
  const errors: FieldErrors = {};
  for (const c of checks) {
    if (!c.ok && c.field && !(c.field in errors))
      errors[c.field] = c.message ?? 'Fix this before publishing.';
  }
  return errors;
}

/** The number on the Publish button: "Publish · 2 to fix". */
export function toFixCount(checks: Check[]): number {
  return checks.filter((c) => !c.ok).length;
}
