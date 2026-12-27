// A published dedicated page, as the public site reads it (DATABASE.md "Dedicated pages"). Only a published page with
// at least one visible block replaces the automatic page; anything else leaves the automatic page in place.
import { DEFAULT_TITLE, type WrittenKind, WRITTEN_KINDS } from '../admin/dedicated-kinds';

export interface PublicBlock {
  kind: WrittenKind;
  title: string;
  /** the block's own heading, or the default for its kind */
  heading: string;
  body: Record<string, unknown>;
}
export interface PublicPhoto {
  r2_key: string;
  w: number;
  h: number;
  alt: string;
  credit: string;
  caption: string;
}
export interface PublicDedicated {
  style: 'feature' | 'cinematic';
  seoTitle: string;
  seoDescription: string;
  blocks: PublicBlock[];
  /** the gallery's photos, in order (the first 5 make the mosaic, the first 3 show in the hero) */
  images: PublicPhoto[];
}

export async function getPublishedDedicated(
  db: D1Database,
  listing: { id: string; series_id: string | null },
): Promise<PublicDedicated | null> {
  const col = listing.series_id ? 'series_id' : 'listing_id';
  const page = await db
    .prepare(
      `SELECT id, style, seo_title, seo_description FROM dedicated_pages WHERE ${col} = ? AND status = 'published'`,
    )
    .bind(listing.series_id ?? listing.id)
    .first<{
      id: number;
      style: 'feature' | 'cinematic';
      seo_title: string;
      seo_description: string;
    }>();
  if (!page) return null;
  const rows = (
    await db
      .prepare(
        'SELECT kind, title, body FROM page_sections WHERE page_id = ? AND visible = 1 ORDER BY position',
      )
      .bind(page.id)
      .all<{ kind: WrittenKind; title: string; body: string }>()
  ).results.filter((r) => (WRITTEN_KINDS as readonly string[]).includes(r.kind));
  const images = (
    await db
      .prepare(
        'SELECT r2_key, w, h, alt, credit, caption FROM page_images WHERE page_id = ? ORDER BY position',
      )
      .bind(page.id)
      .all<PublicPhoto>()
  ).results;
  return {
    images,
    style: page.style,
    seoTitle: page.seo_title,
    seoDescription: page.seo_description,
    blocks: rows.map((r) => ({
      kind: r.kind,
      title: r.title,
      heading: r.title || DEFAULT_TITLE[r.kind],
      body: JSON.parse(r.body) as Record<string, unknown>,
    })),
  };
}
