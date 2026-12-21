// The rules for editing a country (ADMIN.md §6b). Shared by the editor (so it can show a problem as you type) and the
// server (which checks again before saving).
import { z } from 'zod';
import { KEY_PATTERN } from './images';

/** Page addresses that belong to the site itself, so a country can never take one. */
export const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'img',
  'health',
  'coming-soon',
  'launching-soon',
  'robots.txt',
  'sitemap.xml',
  'about',
  'contact',
  'privacy',
  'terms',
  'categories',
  'list-your-event',
  'report',
]);

export const countryImage = z.object({
  key: z.string().regex(KEY_PATTERN, 'That picture isn’t one we stored.'),
  w: z.number().int().min(1200, 'The picture needs to be at least 1200 px wide.'),
  h: z.number().int().min(1),
  alt: z
    .string()
    .trim()
    .min(1, 'Say what the picture shows.')
    .max(200, 'Keep it to 200 characters.'),
  credit: z.string().trim().min(1, 'Add a credit.').max(120, 'Keep it to 120 characters.'),
  focus_x: z.number().int().min(0).max(100).default(50),
  focus_y: z.number().int().min(0).max(100).default(50),
});
export type CountryImage = z.infer<typeof countryImage>;

function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const countryInputSchema = z.object({
  name: z.string().trim().min(1, 'Add the name.').max(80, 'Keep the name to 80 characters.'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single dashes.')
    .max(60, 'Keep the address to 60 characters.')
    .refine((v) => !RESERVED_SLUGS.has(v), 'That address is used by the site.'),
  region: z.string().trim().min(1, 'Choose a region.').max(60),
  tz: z
    .string()
    .trim()
    .min(1, 'Choose a time zone.')
    .refine(validZone, 'That isn’t a time zone we know.'),
  intro: z.string().trim().max(160, 'Keep the intro to 160 characters.').default(''),
  image: countryImage.nullable().default(null),
  coming_soon: z.boolean().default(false),
});
export type CountryInput = z.infer<typeof countryInputSchema>;
export const COUNTRY_FIELDS = Object.keys(countryInputSchema.shape);

/** The shape check, as errors keyed by field ('image.credit' for a part). */
export function parseCountryInput(
  raw: unknown,
): { ok: true; input: CountryInput } | { ok: false; errors: Record<string, string> } {
  const parsed = countryInputSchema.safeParse(raw);
  if (parsed.success) return { ok: true, input: parsed.data };
  const errors: Record<string, string> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.join('.') || 'form';
    if (!(key in errors)) errors[key] = issue.message;
  }
  return { ok: false, errors };
}

export interface ReadyCheck {
  id: 'listings' | 'tz' | 'photo' | 'intro';
  label: string;
  ok: boolean;
}

/** "Ready to be live": at least 2 published listings, a time zone, a credited photo or the leaf, and an intro. */
export function readyChecks(c: {
  published: number;
  tz: string;
  intro: string;
  image: { credit: string; alt: string } | null;
}): ReadyCheck[] {
  return [
    {
      id: 'listings',
      label: `${c.published} published ${c.published === 1 ? 'listing' : 'listings'} (needs 2)`,
      ok: c.published >= 2,
    },
    { id: 'tz', label: 'Time zone set', ok: c.tz.trim() !== '' },
    {
      id: 'photo',
      label: c.image ? 'Photo with credit' : 'Photo with credit (or the leaf drawing)',
      ok: !c.image || (c.image.credit.trim() !== '' && c.image.alt.trim() !== ''),
    },
    { id: 'intro', label: 'Country page intro', ok: c.intro.trim() !== '' },
  ];
}
