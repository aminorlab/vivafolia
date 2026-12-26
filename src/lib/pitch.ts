// The Pitch pack (ADMIN.md 10a; prototype/admin/pitch-pack.html): one page for promoters, organisers and tourism
// boards. Its numbers are Insights' numbers (src/lib/admin/insights.ts), so the pack never shows anything the admin
// can't. A share link keeps the options chosen and shows live numbers when it is opened.
import { z } from 'zod';
import { SITE } from '../config/site';
import { loadInsights, type Insights, type Share } from './admin/insights';
import { newToken } from './report';

export const PITCH_DAYS = 30;

export const pitchOptions = z.object({
  /** a country id such as 'jp', or null for every destination */
  country: z
    .string()
    .regex(/^[a-z]{2}$/)
    .nullable()
    .default(null),
  /** "Prepared for Visit Japan Board"; empty = not named */
  preparedFor: z.string().trim().max(60).default(''),
  range: z.enum(['30', '90', '365']).default('30'),
  top: z.boolean().default(true),
  noResults: z.boolean().default(false),
  kinds: z.boolean().default(true),
});
export type PitchOptions = z.infer<typeof pitchOptions>;

/** Options from a query string or a stored value; anything invalid falls back to the defaults. */
export function readOptions(raw: unknown): PitchOptions {
  const parsed = pitchOptions.safeParse(raw);
  return parsed.success ? parsed.data : pitchOptions.parse({});
}

export function optionsFromQuery(q: URLSearchParams): PitchOptions {
  const flag = (name: string, fallback: boolean) =>
    q.has('form') ? q.get(name) === '1' : fallback;
  return readOptions({
    country: q.get('country') || null,
    preparedFor: q.get('preparedFor') ?? '',
    range: q.get('range') ?? '30',
    top: flag('top', true),
    noResults: flag('noResults', false),
    kinds: flag('kinds', true),
  });
}

export interface Pitch {
  options: PitchOptions;
  insights: Insights;
  /** Categories people pick in the search (whole site only) */
  looksFor: Share[];
  coverage: { countries: string[]; listings: number };
  contact: string;
}

export async function loadPitch(db: D1Database, now: Date, options: PitchOptions): Promise<Pitch> {
  const insights = await loadInsights(db, now, options.range, options.country);

  let looksFor: Share[] = [];
  if (!options.country) {
    const rows = (
      await db
        .prepare(
          `SELECT s.value AS id, COALESCE(c.label, s.value) AS label, SUM(s.n) AS n
           FROM search_daily s LEFT JOIN categories c ON c.id = s.value
           WHERE s.kind = 'category' AND s.day BETWEEN ? AND ? GROUP BY s.value
           ORDER BY n DESC, label LIMIT 4`,
        )
        .bind(insights.period.from, insights.period.to)
        .all<{ id: string; label: string; n: number }>()
    ).results;
    const all =
      (
        await db
          .prepare(
            "SELECT COALESCE(SUM(n), 0) AS n FROM search_daily WHERE kind = 'category' AND day BETWEEN ? AND ?",
          )
          .bind(insights.period.from, insights.period.to)
          .first<{ n: number }>()
      )?.n ?? 0;
    // Shares are of all category picks, so the four shown need not add to 100.
    looksFor = rows.map((r) => ({
      label: r.label,
      pct: all > 0 ? Math.round((r.n / all) * 100) : 0,
      width: 0,
    }));
    if (all > 0 && looksFor.length) {
      const top = Math.max(...looksFor.map((l) => l.pct));
      for (const l of looksFor) l.width = Math.round((l.pct / Math.max(1, top)) * 100);
    }
  }

  const live = (
    await db
      .prepare(
        `SELECT c.name AS name, COUNT(l.id) AS n FROM countries c
         JOIN listings l ON l.country_id = c.id AND l.status = 'published'
         WHERE c.is_live = 1 GROUP BY c.id ORDER BY c.name`,
      )
      .all<{ name: string; n: number }>()
  ).results;

  return {
    options,
    insights,
    looksFor,
    coverage: { countries: live.map((c) => c.name), listings: live.reduce((a, c) => a + c.n, 0) },
    contact: SITE.email,
  };
}

/** 'Japan' / 'Singapore, Malaysia and Japan' */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

export interface PitchLink {
  token: string;
  expires_at: string;
}

export async function makePitchLink(
  db: D1Database,
  options: PitchOptions,
  email: string,
  now: Date = new Date(),
): Promise<PitchLink> {
  const link = {
    token: newToken(),
    expires_at: new Date(now.getTime() + PITCH_DAYS * 86_400_000).toISOString(),
  };
  await db
    .prepare(
      'INSERT INTO pitch_links (token, options, created_by, created_at, expires_at) VALUES (?,?,?,?,?)',
    )
    .bind(link.token, JSON.stringify(options), email, now.toISOString(), link.expires_at)
    .run();
  return link;
}

/** The options behind a link that is still valid, or null. */
export async function pitchLinkOptions(
  db: D1Database,
  token: string,
  now: Date = new Date(),
): Promise<PitchOptions | null> {
  if (!/^[A-Za-z0-9_-]{22,64}$/.test(token)) return null;
  const row = await db
    .prepare('SELECT options FROM pitch_links WHERE token = ? AND expires_at > ?')
    .bind(token, now.toISOString())
    .first<{ options: string }>();
  if (!row) return null;
  try {
    return readOptions(JSON.parse(row.options));
  } catch {
    return null;
  }
}
