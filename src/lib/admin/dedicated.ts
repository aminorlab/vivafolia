// Dedicated pages (ADMIN.md 5a; DATABASE.md "Dedicated pages"): a hand-written page that replaces the automatic listing
// page at the same address once published. This file is the editor's data: reading a page with its blocks, saving it,
// and the "Before you publish" checklist. Photos (in blocks and the gallery) come with the next story.
import { z } from 'zod';
import { auditStatement } from './audit';
import { PAGE_KEY_PATTERN } from './images';
import { WRITTEN_KINDS, type WrittenKind } from './dedicated-kinds';

export {
  DEFAULT_TITLE,
  KIND_LABEL,
  WRITTEN_KINDS,
  emptyBody,
  type WrittenKind,
} from './dedicated-kinds';

export const STYLES = ['feature', 'cinematic'] as const;
const REVIEW_DAYS = 183; // "after 6 months"
const SOURCE_DAYS = 60;

const short = (n: number) => z.string().trim().max(n);
const url = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === '' || v.startsWith('https://'), 'Use a link that starts with https://');

/** A photo on the page. Alt text, a credit and where it is from are required (ADMIN.md 3a). */
export const photo = z
  .object({
    r2_key: z.string().regex(PAGE_KEY_PATTERN, 'That picture isn’t one we stored.'),
    w: z.number().int().min(800).max(4000),
    h: z.number().int().min(1).max(8000),
    alt: short(160).min(1, 'Every photo needs alt text: say what it shows.'),
    credit: short(120).min(1, 'Every photo needs a credit.'),
    source: z.enum(['own', 'licence', 'permission']),
    source_note: short(200),
  })
  .refine((p) => p.source === 'own' || p.source_note !== '', {
    message: 'Say where the licence or permission is from.',
  });
export type Photo = z.infer<typeof photo>;
export const galleryPhoto = photo.and(z.object({ caption: short(120) }));
export type GalleryPhoto = z.infer<typeof galleryPhoto>;

export const bodies = {
  stats: z.object({
    items: z.array(z.object({ value: short(6), label: short(40) })).max(5),
    source_url: url,
  }),
  intro: z.object({
    paragraphs: z.array(short(800)).max(3),
    /** Cinematic: a phrase from the first paragraph, shown in colour */
    highlight: short(120).default(''),
    image: photo.nullable().default(null),
  }),
  places: z.object({
    items: z
      .array(
        z.object({
          name: short(60),
          where: short(80),
          what: short(320),
          best: short(30),
          /** Cinematic, "Which site is for you?" */
          tagline: short(40).default(''),
          getting_there: short(120).default(''),
          hours: short(80).nullable(),
          map_url: url.nullable(),
          image: photo.nullable().default(null),
        }),
      )
      .max(8),
  }),
  plan: z.object({ items: z.array(z.object({ lead: short(60), text: short(240) })).max(8) }),
  faq: z.object({
    include_auto: z.boolean(),
    items: z.array(z.object({ q: short(120), a: short(400) })).max(8),
  }),
  gallery: z.object({
    layout: z.literal('mosaic').default('mosaic'),
    /** Cinematic: the full-width photo with a few words over it */
    statement_heading: short(40).default(''),
    statement_text: short(240).default(''),
  }),
} satisfies Record<WrittenKind, z.ZodType>;

const section = z.object({
  kind: z.enum(WRITTEN_KINDS),
  title: short(60).default(''),
  visible: z.boolean().default(true),
  body: z.unknown(),
});

/** One block, with its body checked against its kind. */
export const sectionInput = section.transform((s, ctx) => {
  const parsed = bodies[s.kind].safeParse(s.body);
  if (!parsed.success) {
    ctx.addIssue({ code: 'custom', message: parsed.error.issues[0]?.message ?? 'Not valid.' });
    return z.NEVER;
  }
  return { ...s, body: parsed.data as Record<string, unknown> };
});

export const pageInput = z.object({
  style: z.enum(STYLES),
  seo_title: short(60),
  seo_description: short(155),
  /** true = "I've read the whole page" ticked in this save */
  reviewed: z.boolean(),
  /** the written blocks in order; the automatic blocks aren't stored */
  sections: z
    .array(sectionInput)
    .max(20)
    .refine((all) => all.filter((x) => x.kind === 'gallery').length <= 1, {
      message: 'A page has one Photos block.',
    }),
  /** the gallery's photos in order (shown by the Photos block) */
  images: z.array(galleryPhoto).max(24).default([]),
});
export type PageInput = z.infer<typeof pageInput>;

export interface DedicatedSection {
  kind: WrittenKind;
  title: string;
  visible: boolean;
  body: Record<string, unknown>;
}

export interface CheckItem {
  ok: boolean;
  text: string;
  /** shown under the item when it isn't ok */
  hint?: string;
}

export interface DedicatedData {
  listingId: string;
  name: string;
  /** whole page belongs to a yearly series or a one-off listing */
  owner: { kind: 'series' | 'listing'; id: string };
  /** '/japan/sapporo-snow-festival' (the same address as the automatic page) */
  path: string;
  countryLive: boolean;
  listingStatus: 'draft' | 'published' | 'archived';
  year: number | null;
  /** null = no dedicated page yet */
  page: {
    id: number;
    status: 'draft' | 'published';
    style: (typeof STYLES)[number];
    seo_title: string;
    seo_description: string;
    last_reviewed: string | null;
    updated_at: string;
    published_at: string | null;
  } | null;
  sections: DedicatedSection[];
  images: GalleryPhoto[];
  /** the listing has its own photo for the hero */
  heroPhoto: boolean;
  sources: { url: string; domain: string; note: string | null; last_checked: string | null }[];
  /** the automatic title and description (what "empty" means for the search overrides) */
  auto: { title: string; description: string };
  checklist: CheckItem[];
  reviewDue: boolean;
}

interface ListingFacts {
  id: string;
  name: string;
  kind: string;
  status: 'draft' | 'published' | 'archived';
  series_id: string | null;
  edition_year: number | null;
  country_id: string;
  one_line: string;
  start_date: string | null;
  image_key: string | null;
}

const today = (now: Date) => now.toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export async function loadDedicated(
  db: D1Database,
  listingId: string,
  now: Date = new Date(),
): Promise<DedicatedData | null> {
  const l = await db
    .prepare(
      `SELECT id, name, kind, status, series_id, edition_year, country_id, one_line, start_date, image_key
       FROM listings WHERE id = ?`,
    )
    .bind(listingId)
    .first<ListingFacts>();
  if (!l) return null;
  const country = await db
    .prepare('SELECT slug, is_live FROM countries WHERE id = ?')
    .bind(l.country_id)
    .first<{ slug: string; is_live: number }>();
  const owner = l.series_id
    ? ({ kind: 'series', id: l.series_id } as const)
    : ({ kind: 'listing', id: l.id } as const);
  const page = await db
    .prepare(
      `SELECT id, status, style, seo_title, seo_description, last_reviewed, updated_at, published_at
       FROM dedicated_pages WHERE ${owner.kind === 'series' ? 'series_id' : 'listing_id'} = ?`,
    )
    .bind(owner.id)
    .first<NonNullable<DedicatedData['page']>>();
  const rows = page
    ? (
        await db
          .prepare(
            'SELECT kind, title, body, visible FROM page_sections WHERE page_id = ? ORDER BY position',
          )
          .bind(page.id)
          .all<{ kind: WrittenKind; title: string; body: string; visible: number }>()
      ).results
    : [];
  const sections: DedicatedSection[] = rows
    .filter((r) => (WRITTEN_KINDS as readonly string[]).includes(r.kind))
    .map((r) => ({
      kind: r.kind,
      title: r.title,
      visible: r.visible === 1,
      body: JSON.parse(r.body) as Record<string, unknown>,
    }));
  const images: GalleryPhoto[] = page
    ? (
        await db
          .prepare(
            'SELECT r2_key, w, h, alt, credit, source, source_note, caption FROM page_images WHERE page_id = ? ORDER BY position',
          )
          .bind(page.id)
          .all<GalleryPhoto>()
      ).results
    : [];
  const sources = (
    await db
      .prepare(
        `SELECT url, domain, note, last_checked FROM listing_sources WHERE listing_id = ?
         ORDER BY is_primary DESC, id`,
      )
      .bind(l.id)
      .all<DedicatedData['sources'][number]>()
  ).results;

  const t = today(now);
  const checked = sources.map((s) => s.last_checked).filter((d): d is string => !!d);
  const newest = checked.sort().at(-1) ?? null;
  const sourceFresh = newest !== null && daysBetween(newest, t) <= SOURCE_DAYS;
  const reviewDue =
    !page?.last_reviewed || daysBetween(page.last_reviewed.slice(0, 10), t) > REVIEW_DAYS;
  const year = l.edition_year ?? (l.start_date ? Number(l.start_date.slice(0, 4)) : null);

  const checklist: CheckItem[] = [
    {
      ok: l.status === 'published' && sourceFresh,
      text: 'Listing is published, with a source checked in the last 60 days',
      hint:
        l.status !== 'published'
          ? 'Publish the listing first.'
          : 'Open the listing and press “Checked today” on its source.',
    },
    {
      ok: !sections.some((x) => x.kind === 'gallery' && x.visible) || images.length > 0,
      text: 'Every photo has alt text, credit and source',
      hint: 'The Photos block has no photos yet. Add some, or hide the block.',
    },
    {
      ok: sections.some((s) => s.visible),
      text: 'Written in your own words (nothing pasted from the official site)',
      hint: 'Add at least one block of your own writing.',
    },
    {
      ok: !reviewDue,
      text: 'Read the whole page through once',
      hint: 'Tick “I’ve read the whole page”. Asked again after you edit, or after 6 months.',
    },
  ];

  return {
    listingId: l.id,
    name: l.name,
    owner,
    path: country ? `/${country.slug}/${l.series_id ?? l.id}` : '',
    countryLive: country?.is_live === 1,
    listingStatus: l.status,
    year,
    page,
    sections,
    images,
    heroPhoto: Boolean(l.image_key),
    sources,
    auto: {
      title: `${l.name}${year ? ` ${year}` : ''}: dates, times & map`,
      description: l.one_line,
    },
    checklist,
    reviewDue,
  };
}

export type Result<T = object> =
  ({ ok: true } & T) | { ok: false; status: number; error: string; field?: string };

/** Starts the page for this listing (or its series). Does nothing if it already exists. */
export async function createDedicated(
  db: D1Database,
  email: string,
  listingId: string,
  now: Date = new Date(),
): Promise<Result> {
  const data = await loadDedicated(db, listingId, now);
  if (!data) return { ok: false, status: 404, error: 'That listing doesn’t exist.' };
  if (data.page) return { ok: true };
  if (data.listingStatus === 'archived')
    return { ok: false, status: 409, error: 'Restore the listing before making a page for it.' };
  const stamp = now.toISOString();
  const col = data.owner.kind === 'series' ? 'series_id' : 'listing_id';
  await db.batch([
    db
      .prepare(
        `INSERT INTO dedicated_pages (${col}, status, style, created_at, updated_at) VALUES (?, 'draft', 'feature', ?, ?)`,
      )
      .bind(data.owner.id, stamp, stamp),
    auditStatement(db, { email, action: 'create', entity: 'page', entityId: data.listingId }, now),
  ]);
  return { ok: true };
}

/** Saves the whole page: look, search text and every written block in order. Editing clears the "read it" tick. */
export async function saveDedicated(
  db: D1Database,
  email: string,
  listingId: string,
  input: PageInput,
  now: Date = new Date(),
): Promise<Result<{ updated_at: string }>> {
  const data = await loadDedicated(db, listingId, now);
  if (!data?.page) return { ok: false, status: 404, error: 'There is no dedicated page yet.' };
  const stamp = now.toISOString();
  const pageId = data.page.id;
  const before = JSON.stringify([data.sections, data.images]);
  const after = JSON.stringify([
    input.sections.map((s) => ({ kind: s.kind, title: s.title, visible: s.visible, body: s.body })),
    input.images,
  ]);
  const contentChanged =
    before !== after ||
    data.page.style !== input.style ||
    data.page.seo_title !== input.seo_title ||
    data.page.seo_description !== input.seo_description;
  // Changing anything means the page must be read again; ticking in the same save counts as reading it.
  const reviewed = input.reviewed ? stamp : contentChanged ? null : data.page.last_reviewed;

  const diff: Record<string, [unknown, unknown]> = {};
  if (data.page.style !== input.style) diff.style = [data.page.style, input.style];
  if (data.page.seo_title !== input.seo_title)
    diff.seo_title = [data.page.seo_title, input.seo_title];
  if (data.page.seo_description !== input.seo_description)
    diff.seo_description = [data.page.seo_description, input.seo_description];
  if (before !== after) diff.blocks = [data.sections.length, input.sections.length];
  if (data.images.length !== input.images.length)
    diff.photos = [data.images.length, input.images.length];

  const statements = [
    db.prepare('DELETE FROM page_sections WHERE page_id = ?').bind(pageId),
    db.prepare('DELETE FROM page_images WHERE page_id = ?').bind(pageId),
    ...input.images.map((p, i) =>
      db
        .prepare(
          'INSERT INTO page_images (page_id, position, r2_key, w, h, alt, credit, source, source_note, caption) VALUES (?,?,?,?,?,?,?,?,?,?)',
        )
        .bind(
          pageId,
          i + 1,
          p.r2_key,
          p.w,
          p.h,
          p.alt,
          p.credit,
          p.source,
          p.source_note,
          p.caption,
        ),
    ),
    ...input.sections.map((s, i) =>
      db
        .prepare(
          'INSERT INTO page_sections (page_id, position, kind, title, body, visible) VALUES (?,?,?,?,?,?)',
        )
        .bind(pageId, i + 1, s.kind, s.title, JSON.stringify(s.body), s.visible ? 1 : 0),
    ),
    db
      .prepare(
        `UPDATE dedicated_pages SET style = ?, seo_title = ?, seo_description = ?, last_reviewed = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(input.style, input.seo_title, input.seo_description, reviewed, stamp, pageId),
  ];
  if (Object.keys(diff).length > 0 || reviewed !== data.page.last_reviewed)
    statements.push(
      auditStatement(
        db,
        { email, action: 'update', entity: 'page', entityId: data.listingId, diff },
        now,
      ),
    );
  await db.batch(statements);
  return { ok: true, updated_at: stamp };
}

/** Publishes the page (needs every item of the checklist) or brings the automatic page back. */
export async function setPageStatus(
  db: D1Database,
  email: string,
  listingId: string,
  to: 'published' | 'draft',
  now: Date = new Date(),
): Promise<Result> {
  const data = await loadDedicated(db, listingId, now);
  if (!data?.page) return { ok: false, status: 404, error: 'There is no dedicated page yet.' };
  if (data.page.status === to) return { ok: true };
  if (to === 'published') {
    const open = data.checklist.find((c) => !c.ok);
    if (open)
      return { ok: false, status: 422, error: `Not ready yet: ${open.text.toLowerCase()}.` };
  }
  const stamp = now.toISOString();
  await db.batch([
    db
      .prepare(
        `UPDATE dedicated_pages SET status = ?, updated_at = ?, published_at = CASE WHEN ? = 'published' THEN ? ELSE published_at END
         WHERE id = ?`,
      )
      .bind(to, stamp, to, stamp, data.page.id),
    auditStatement(
      db,
      {
        email,
        action: to === 'published' ? 'publish' : 'unpublish',
        entity: 'page',
        entityId: data.listingId,
      },
      now,
    ),
  ]);
  return { ok: true };
}
