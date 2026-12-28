import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDedicated,
  loadDedicated,
  pageInput,
  saveDedicated,
  setPageStatus,
  type PageInput,
} from '../../src/lib/admin/dedicated';
import { addListing, makeLive, resetData } from './fixtures';

const NOW = new Date('2026-11-29T10:00:00Z');
const ME = 'me@example.com';

async function source(listing: string, checked: string | null) {
  await env.DB.prepare(
    "INSERT INTO listing_sources (listing_id, url, domain, last_checked, is_primary) VALUES (?, 'https://example.com/x', 'example.com', ?, 1)",
  )
    .bind(listing, checked)
    .run();
}

const page = (over: Partial<PageInput> = {}): PageInput =>
  pageInput.parse({
    style: 'feature',
    seo_title: '',
    seo_description: '',
    reviewed: false,
    sections: [
      {
        kind: 'intro',
        title: 'A city of snow',
        visible: true,
        body: { paragraphs: ['Written in my own words.'] },
      },
    ],
    ...over,
  });

const clean = async () => {
  for (const t of [
    'page_sections',
    'page_images',
    'dedicated_pages',
    'listing_sources',
    'audit_log',
  ])
    await env.DB.prepare(`DELETE FROM ${t}`).run();
};
afterEach(clean);
beforeEach(async () => {
  await clean();
  await resetData();
  await makeLive('sg');
});

describe('starting a dedicated page', () => {
  it('belongs to a one-off listing, and starting twice changes nothing', async () => {
    await addListing({ id: 'a', name: 'Alpha' });
    expect((await loadDedicated(env.DB, 'a', NOW))?.page).toBeNull();
    expect(await createDedicated(env.DB, ME, 'a', NOW)).toEqual({ ok: true });
    expect(await createDedicated(env.DB, ME, 'a', NOW)).toEqual({ ok: true });
    const data = await loadDedicated(env.DB, 'a', NOW);
    expect(data?.owner).toEqual({ kind: 'listing', id: 'a' });
    expect(data?.page).toMatchObject({ status: 'draft', style: 'feature' });
    expect(data?.path).toBe('/singapore/a');
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM dedicated_pages').first<{
      n: number;
    }>();
    expect(n?.n).toBe(1);
  });

  it('belongs to the series for a yearly festival, and every edition shares it', async () => {
    await env.DB.prepare(
      "INSERT INTO series (id, country_id, date_pattern, pattern_rule, usually_text, usual_month, created_at) VALUES ('yearly','sg','fixed','02-04','Usually early February',2,'2026-01-01')",
    ).run();
    await addListing({ id: 'y26', series_id: 'yearly', edition_year: 2026 });
    await addListing({ id: 'y27', series_id: 'yearly', edition_year: 2027 });
    await createDedicated(env.DB, ME, 'y26', NOW);
    const other = await loadDedicated(env.DB, 'y27', NOW);
    expect(other?.owner).toEqual({ kind: 'series', id: 'yearly' });
    expect(other?.page).not.toBeNull();
    expect(other?.path).toBe('/singapore/yearly');
  });

  it('refuses a missing listing', async () => {
    expect(await createDedicated(env.DB, ME, 'nope', NOW)).toMatchObject({
      ok: false,
      status: 404,
    });
  });
});

describe('saving the page', () => {
  it('keeps blocks in the order given, with their show/hide choice', async () => {
    await addListing({ id: 'a' });
    await createDedicated(env.DB, ME, 'a', NOW);
    const input = page({
      sections: [
        {
          kind: 'plan',
          title: '',
          visible: true,
          body: { items: [{ lead: 'Go early.', text: 'Fewer crowds.' }] },
        },
        { kind: 'intro', title: 'About', visible: false, body: { paragraphs: ['Hello.'] } },
      ],
    });
    expect(await saveDedicated(env.DB, ME, 'a', input, NOW)).toMatchObject({ ok: true });
    const data = await loadDedicated(env.DB, 'a', NOW);
    expect(data?.sections.map((s) => [s.kind, s.visible])).toEqual([
      ['plan', true],
      ['intro', false],
    ]);
  });

  it('checks each block against its shape', () => {
    const bad = (body: unknown, kind: string) =>
      pageInput.safeParse({
        style: 'feature',
        seo_title: '',
        seo_description: '',
        reviewed: false,
        sections: [{ kind, title: '', visible: true, body }],
      }).success;
    expect(bad({ items: [{ value: '1234567', label: 'x' }], source_url: '' }, 'stats')).toBe(false); // value over 6
    expect(bad({ items: [], source_url: 'http://insecure.example' }, 'stats')).toBe(false);
    expect(bad({ paragraphs: ['a', 'b', 'c', 'd'] }, 'intro')).toBe(false); // 4 paragraphs
    expect(bad({ paragraphs: ['x'.repeat(801)] }, 'intro')).toBe(false);
    expect(
      bad(
        {
          items: [
            { name: 'n', where: 'w', what: 'x'.repeat(321), best: '', hours: null, map_url: null },
          ],
        },
        'places',
      ),
    ).toBe(false);
    expect(bad({ include_auto: true, items: [{ q: 'When?', a: 'Soon.' }] }, 'faq')).toBe(true);
    expect(pageInput.safeParse({ ...page(), seo_title: 'x'.repeat(61) }).success).toBe(false);
    expect(pageInput.safeParse({ ...page(), seo_description: 'x'.repeat(156) }).success).toBe(
      false,
    );
  });

  it('editing clears the "I have read the page" tick, unless it is ticked in the same save', async () => {
    await addListing({ id: 'a' });
    await createDedicated(env.DB, ME, 'a', NOW);
    await saveDedicated(env.DB, ME, 'a', page({ reviewed: true }), NOW);
    expect((await loadDedicated(env.DB, 'a', NOW))?.reviewDue).toBe(false);
    // same content, still ticked: stays read
    await saveDedicated(env.DB, ME, 'a', page({ reviewed: false }), NOW);
    expect((await loadDedicated(env.DB, 'a', NOW))?.reviewDue).toBe(false);
    // changed and not ticked: must be read again
    await saveDedicated(env.DB, ME, 'a', page({ seo_title: 'New title', reviewed: false }), NOW);
    expect((await loadDedicated(env.DB, 'a', NOW))?.reviewDue).toBe(true);
  });

  it('asks again after 6 months', async () => {
    await addListing({ id: 'a' });
    await createDedicated(env.DB, ME, 'a', NOW);
    await saveDedicated(env.DB, ME, 'a', page({ reviewed: true }), NOW);
    const later = new Date(NOW.getTime() + 190 * 86_400_000);
    expect((await loadDedicated(env.DB, 'a', later))?.reviewDue).toBe(true);
  });

  it('writes an audit row for a change', async () => {
    await addListing({ id: 'a' });
    await createDedicated(env.DB, ME, 'a', NOW);
    await saveDedicated(env.DB, ME, 'a', page({ style: 'cinematic' }), NOW);
    const rows = await env.DB.prepare(
      "SELECT action, entity FROM audit_log WHERE entity = 'page' ORDER BY id",
    ).all();
    expect(rows.results).toEqual([
      { action: 'create', entity: 'page' },
      { action: 'update', entity: 'page' },
    ]);
  });
});

describe('publishing', () => {
  async function ready() {
    await addListing({ id: 'a' });
    await source('a', '2026-11-20');
    await createDedicated(env.DB, ME, 'a', NOW);
    await saveDedicated(env.DB, ME, 'a', page({ reviewed: true }), NOW);
  }

  it('needs the whole checklist, then publishes and goes back to automatic', async () => {
    await addListing({ id: 'a' });
    await createDedicated(env.DB, ME, 'a', NOW);
    const early = await setPageStatus(env.DB, ME, 'a', 'published', NOW);
    expect(early).toMatchObject({ ok: false, status: 422 });
    await env.DB.prepare('DELETE FROM dedicated_pages').run();
    await env.DB.prepare('DELETE FROM listings').run();

    await ready();
    expect((await loadDedicated(env.DB, 'a', NOW))?.checklist.every((c) => c.ok)).toBe(true);
    expect(await setPageStatus(env.DB, ME, 'a', 'published', NOW)).toEqual({ ok: true });
    expect((await loadDedicated(env.DB, 'a', NOW))?.page?.status).toBe('published');
    // the view that drives the public site now says dedicated
    const view = await env.DB.prepare("SELECT page_kind FROM v_public_listings WHERE id = 'a'")
      .first<{ page_kind: string }>()
      .catch(() => null);
    if (view) expect(view.page_kind).toBe('dedicated');
    expect(await setPageStatus(env.DB, ME, 'a', 'draft', NOW)).toEqual({ ok: true });
    expect((await loadDedicated(env.DB, 'a', NOW))?.page?.status).toBe('draft');
  });

  it('is blocked by a source checked more than 60 days ago', async () => {
    await addListing({ id: 'a' });
    await source('a', '2026-08-01');
    await createDedicated(env.DB, ME, 'a', NOW);
    await saveDedicated(env.DB, ME, 'a', page({ reviewed: true }), NOW);
    const data = await loadDedicated(env.DB, 'a', NOW);
    expect(data?.checklist[0]?.ok).toBe(false);
    expect(await setPageStatus(env.DB, ME, 'a', 'published', NOW)).toMatchObject({
      ok: false,
      status: 422,
    });
  });
});

describe('what the public site reads', () => {
  const sec = (kind: string, title: string, visible: boolean, body: unknown) => ({
    kind,
    title,
    visible,
    body,
  });

  it('shows nothing until the page is published, then only the visible blocks, in order', async () => {
    const { getPublishedDedicated } = await import('../../src/lib/db/dedicated-public');
    await addListing({ id: 'a' });
    await source('a', '2026-11-20');
    await createDedicated(env.DB, ME, 'a', NOW);
    await saveDedicated(
      env.DB,
      ME,
      'a',
      page({
        style: 'cinematic',
        seo_title: 'My title',
        reviewed: true,
        sections: [
          sec('plan', '', true, { items: [{ lead: 'Go early.', text: 'Fewer crowds.' }] }),
          sec('intro', 'Hidden one', false, { paragraphs: ['Not shown.'] }),
          sec('intro', 'About', true, { paragraphs: ['Shown.'] }),
        ] as never,
      }),
      NOW,
    );
    const listing = { id: 'a', series_id: null };
    expect(await getPublishedDedicated(env.DB, listing)).toBeNull(); // still a draft
    await setPageStatus(env.DB, ME, 'a', 'published', NOW);
    const live = await getPublishedDedicated(env.DB, listing);
    expect(live).toMatchObject({ style: 'cinematic', seoTitle: 'My title' });
    expect(live?.blocks.map((b) => [b.kind, b.heading])).toEqual([
      ['plan', 'Good to know'],
      ['intro', 'About'],
    ]);
    // the public listings view now says dedicated
    const row = await env.DB.prepare(
      "SELECT page_kind FROM v_public_listings WHERE id = 'a'",
    ).first<{
      page_kind: string;
    }>();
    expect(row?.page_kind).toBe('dedicated');
    await setPageStatus(env.DB, ME, 'a', 'draft', NOW);
    expect(await getPublishedDedicated(env.DB, listing)).toBeNull();
  });
});

describe('photos on a dedicated page', () => {
  const pic = (over: Record<string, unknown> = {}) => ({
    r2_key: 'pages/a/0123456789ab.webp',
    w: 1600,
    h: 2000,
    alt: 'Lanterns over the river',
    credit: 'Angie',
    source: 'own',
    source_note: '',
    ...over,
  });
  const withImage = (image: unknown) => ({
    kind: 'intro',
    title: '',
    visible: true,
    body: { paragraphs: ['Hello.'], image },
  });
  const parse = (sections: unknown[], images: unknown[] = []) =>
    pageInput.safeParse({
      style: 'feature',
      seo_title: '',
      seo_description: '',
      reviewed: false,
      sections,
      images,
    });

  it('needs alt text, a credit and where it is from, and only our own pictures', () => {
    expect(parse([withImage(pic())]).success).toBe(true);
    expect(parse([withImage(pic({ alt: '' }))]).success).toBe(false);
    expect(parse([withImage(pic({ credit: '' }))]).success).toBe(false);
    expect(parse([withImage(pic({ source: 'permission', source_note: '' }))]).success).toBe(false);
    expect(
      parse([withImage(pic({ source: 'licence', source_note: 'CC BY 4.0, https://x.org' }))])
        .success,
    ).toBe(true);
    expect(parse([withImage(pic({ r2_key: 'https://elsewhere.example/a.webp' }))]).success).toBe(
      false,
    );
    expect(parse([withImage(pic({ r2_key: 'listings/a/0123456789ab.webp' }))]).success).toBe(false);
    expect(parse([withImage(pic({ w: 700 }))]).success).toBe(false);
  });

  it('allows only one Photos block, and up to 24 gallery photos', () => {
    const g = { kind: 'gallery', title: '', visible: true, body: { layout: 'mosaic' } };
    expect(parse([g]).success).toBe(true);
    expect(parse([g, g]).success).toBe(false);
    expect(
      parse(
        [g],
        Array.from({ length: 25 }, () => ({ ...pic(), caption: '' })),
      ).success,
    ).toBe(false);
  });

  it('saves and reloads the gallery in order, and a Photos block with no photos blocks publishing', async () => {
    await addListing({ id: 'a' });
    await source('a', '2026-11-20');
    await createDedicated(env.DB, ME, 'a', NOW);
    const g = { kind: 'gallery', title: '', visible: true, body: { layout: 'mosaic' } };
    const empty = pageInput.parse({
      style: 'feature',
      seo_title: '',
      seo_description: '',
      reviewed: true,
      sections: [withImage(pic()), g],
      images: [],
    });
    await saveDedicated(env.DB, ME, 'a', empty, NOW);
    let data = await loadDedicated(env.DB, 'a', NOW);
    expect(data?.checklist[1]?.ok).toBe(false);
    expect(await setPageStatus(env.DB, ME, 'a', 'published', NOW)).toMatchObject({
      ok: false,
      status: 422,
    });

    const full = pageInput.parse({
      style: 'feature',
      seo_title: '',
      seo_description: '',
      reviewed: true,
      sections: [withImage(pic()), g],
      images: [
        { ...pic({ r2_key: 'pages/a/aaaaaaaaaaaa.webp', w: 1600, h: 1000 }), caption: 'First' },
        { ...pic({ r2_key: 'pages/a/bbbbbbbbbbbb.webp', w: 1600, h: 1000 }), caption: '' },
      ],
    });
    await saveDedicated(env.DB, ME, 'a', full, NOW);
    data = await loadDedicated(env.DB, 'a', NOW);
    expect(data?.images.map((i) => [i.r2_key, i.caption])).toEqual([
      ['pages/a/aaaaaaaaaaaa.webp', 'First'],
      ['pages/a/bbbbbbbbbbbb.webp', ''],
    ]);
    expect(data?.checklist.every((c) => c.ok)).toBe(true);
    expect(await setPageStatus(env.DB, ME, 'a', 'published', NOW)).toEqual({ ok: true });
    const { getPublishedDedicated } = await import('../../src/lib/db/dedicated-public');
    const live = await getPublishedDedicated(env.DB, { id: 'a', series_id: null });
    expect(live?.images).toHaveLength(2);
    // the About photo travels inside its block
    expect((live?.blocks[0]?.body as { image: { alt: string } }).image.alt).toBe(
      'Lanterns over the river',
    );
  });
});

describe('Cinematic-only fields', () => {
  it('are optional, and kept when given', () => {
    const p = pageInput.parse({
      style: 'cinematic',
      seo_title: '',
      seo_description: '',
      reviewed: false,
      sections: [
        {
          kind: 'intro',
          title: '',
          visible: true,
          body: { paragraphs: ['Giants and more.'], highlight: 'Giants' },
        },
        {
          kind: 'places',
          title: '',
          visible: true,
          body: {
            items: [
              {
                name: 'A',
                where: '',
                what: '',
                best: '',
                hours: null,
                map_url: null,
                tagline: 'Ice, after dark.',
                getting_there: 'One stop south',
              },
            ],
          },
        },
        {
          kind: 'places',
          title: '',
          visible: true,
          body: {
            items: [{ name: 'B', where: '', what: '', best: '', hours: null, map_url: null }],
          },
        },
        {
          kind: 'gallery',
          title: '',
          visible: true,
          body: { statement_heading: 'The night shift.', statement_text: 'Lights up.' },
        },
      ],
    });
    const [intro, a, b, gallery] = p.sections.map((s) => s.body as Record<string, any>); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(intro!.highlight).toBe('Giants');
    expect(a!.items[0].tagline).toBe('Ice, after dark.');
    expect(b!.items[0].tagline).toBe('');
    expect(b!.items[0].getting_there).toBe('');
    expect(gallery!.statement_heading).toBe('The night shift.');
  });
});
