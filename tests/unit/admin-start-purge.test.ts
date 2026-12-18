import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { createDraft, publishListing, startListing } from '../../src/lib/admin/listing-service';
import { inOurZone, purgeCache, purgeForListing, urlsToPurge } from '../../src/lib/admin/purge';
import { addListing, resetData } from './fixtures';

const ME = 'hello@vivafolia.com';
const NOW = new Date('2026-12-18T04:00:00Z');

beforeEach(resetData);

describe('startListing', () => {
  it('refuses a link that is not https', async () => {
    const r = await startListing(env.DB, ME, 'http://example.com/x', NOW);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.status).toBe(422);
      expect(r.errors?.url).toMatch(/https/);
    }
  });

  it('makes a draft with the page as the primary source, checked today', async () => {
    const r = await startListing(env.DB, ME, ' https://example.com/new-fest ', NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.id).toMatch(/^draft-/);
    const row = await env.DB.prepare('SELECT official_url, status FROM listings WHERE id = ?')
      .bind(r.id)
      .first<{ official_url: string; status: string }>();
    expect(row?.status).toBe('draft');
    expect(row?.official_url).toBe('https://example.com/new-fest');
    const src = await env.DB.prepare(
      'SELECT url, last_checked, is_primary FROM listing_sources WHERE listing_id = ?',
    )
      .bind(r.id)
      .all<{ url: string; last_checked: string; is_primary: number }>();
    expect(src.results).toHaveLength(1);
    expect(src.results[0]?.last_checked).toBe('2026-12-18');
    expect(src.results[0]?.is_primary).toBe(1);
  });

  it('says so when the page is already used, even written a little differently', async () => {
    const first = await startListing(env.DB, ME, 'https://example.com/fest', NOW);
    expect(first.ok).toBe(true);
    const again = await startListing(env.DB, ME, 'https://www.example.com/fest/', NOW);
    expect(again.ok).toBe(false);
    if (!again.ok && first.ok) {
      expect(again.status).toBe(409);
      expect(again.existing?.id).toBe(first.id);
      expect(again.errors?.url).toMatch(/Already used/);
    }
  });

  it('uses the kind and country chosen in step 1', async () => {
    const r = await startListing(env.DB, ME, 'https://example.com/chosen', NOW, {
      kind: 'event',
      country_id: 'my',
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      const row = await env.DB.prepare('SELECT kind, country_id FROM listings WHERE id = ?')
        .bind(r.id)
        .first<{ kind: string; country_id: string }>();
      expect(row).toEqual({ kind: 'event', country_id: 'my' });
    }
  });

  it('starts blank without a link', async () => {
    const r = await startListing(env.DB, ME, null, NOW);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const n = await env.DB.prepare(
        'SELECT COUNT(*) AS n FROM listing_sources WHERE listing_id = ?',
      )
        .bind(r.id)
        .first<{ n: number }>();
      expect(n?.n).toBe(0);
    }
  });

  it('guesses the country from the web address ending', async () => {
    const r = await startListing(env.DB, ME, 'https://example.com.my/fest', NOW);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const row = await env.DB.prepare('SELECT country_id FROM listings WHERE id = ?')
        .bind(r.id)
        .first<{ country_id: string }>();
      expect(row?.country_id).toBe('my');
    }
  });

  it('never publishes a listing at a reserved address', async () => {
    const d = await createDraft(
      env.DB,
      ME,
      {
        kind: 'festival',
        name: 'New',
        type_label: 'Festival',
        category_id: 'lights',
        one_line: 'A short line about the festival.',
        country_id: 'sg',
        venue_name: 'Gardens by the Bay',
        locality: 'Singapore',
        date_status: 'confirmed',
        start_date: '2027-11-25',
        end_date: '2027-11-26',
        cost_text: 'Free',
        is_free: true,
        official_url: 'https://example.com/new',
        sources: [{ url: 'https://example.com/new', note: 'dates', last_checked: '2026-12-18' }],
      },
      NOW,
    );
    if (!d.ok) throw new Error(d.message);
    const p = await publishListing(env.DB, ME, d.id, { now: NOW });
    if (!p.ok) throw new Error(p.message);
    expect(p.id).not.toBe('new');
  });
});

describe('purge', () => {
  const ok = (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;

  it('lists the pages that show a listing, with the www variant on production', () => {
    expect(urlsToPurge('https://staging.vivafolia.com', 'sg', 'x')).toEqual([
      'https://staging.vivafolia.com/',
      'https://staging.vivafolia.com/sg',
      'https://staging.vivafolia.com/sg/x',
      'https://staging.vivafolia.com/sitemap.xml',
    ]);
    const prod = urlsToPurge('https://vivafolia.com', 'sg', 'x');
    expect(prod).toContain('https://www.vivafolia.com/sg/x');
    expect(prod).toHaveLength(8);
  });

  it('only acts on our own domain', () => {
    expect(inOurZone('https://vivafolia.com')).toBe(true);
    expect(inOurZone('https://staging.vivafolia.com')).toBe(true);
    expect(inOurZone('https://evilvivafolia.com')).toBe(false);
    expect(inOurZone('http://localhost:4321')).toBe(false);
  });

  it('skips without a token or zone, or off our domain', async () => {
    const u = ['https://vivafolia.com/'];
    expect(await purgeCache({}, 'https://vivafolia.com', u, ok)).toBe('skipped');
    expect(await purgeCache({ token: 't' }, 'https://vivafolia.com', u, ok)).toBe('skipped');
    expect(await purgeCache({ token: 't', zoneId: 'z' }, 'http://localhost:4321', u, ok)).toBe(
      'skipped',
    );
  });

  it('sends the request and reports purged, failed or thrown', async () => {
    let seen: { url: string; init?: RequestInit } | undefined;
    const spy = (async (url: string, init?: RequestInit) => {
      seen = { url, init };
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const cfg = { token: 'tok', zoneId: 'zone1' };
    const files = ['https://vivafolia.com/'];
    expect(await purgeCache(cfg, 'https://vivafolia.com', files, spy)).toBe('purged');
    expect(seen?.url).toBe('https://api.cloudflare.com/client/v4/zones/zone1/purge_cache');
    expect((seen?.init?.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    const bad = (async () => new Response('no', { status: 403 })) as unknown as typeof fetch;
    expect(await purgeCache(cfg, 'https://vivafolia.com', files, bad)).toBe('failed');
    const boom = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await purgeCache(cfg, 'https://vivafolia.com', files, boom)).toBe('failed');
  });

  it('does not purge for a draft or a missing listing, but does for a live one', async () => {
    const cfg = { token: 't', zoneId: 'z' };
    const d = await createDraft(env.DB, ME, { kind: 'festival', country_id: 'sg' }, NOW);
    if (!d.ok) throw new Error(d.message);
    expect(await purgeForListing(env.DB, cfg, 'https://vivafolia.com', d.id, ok)).toBe('skipped');
    expect(await purgeForListing(env.DB, cfg, 'https://vivafolia.com', 'nope', ok)).toBe('skipped');
    await addListing({ id: 'live-one', name: 'Live One', status: 'published' });
    expect(await purgeForListing(env.DB, cfg, 'https://vivafolia.com', 'live-one', ok)).toBe(
      'purged',
    );
  });
});
