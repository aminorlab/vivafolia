import { expect, test } from '@playwright/test';

// Runs against the local database loaded with seed/sample_data.sql (18 published listings, 5 live countries).
test.describe('public API', () => {
  test('/api/countries lists the live countries only', async ({ request }) => {
    const res = await request.get('/api/countries');
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toContain('s-maxage=300');
    const body = await res.json();
    expect(body.count).toBe(5);
    expect(body.countries.map((c: { slug: string }) => c.slug)).not.toContain('taiwan');
  });

  test('/api/listings returns the 18 sample listings, soonest first, TBA last', async ({
    request,
  }) => {
    const body = await (await request.get('/api/listings')).json();
    // 18 from seed/sample_data.sql; seed/sample_bulk.sql (if loaded) adds 82 more, all with ids starting "sample-"
    expect(body.listings.filter((l: { id: string }) => !l.id.startsWith('sample-'))).toHaveLength(
      18,
    );
    expect([18, 100]).toContain(body.count);
    const dates: (string | null)[] = body.listings.map(
      (l: { start_date: string | null }) => l.start_date,
    );
    const firstUndated = dates.findIndex((d) => d === null);
    if (firstUndated !== -1) expect(dates.slice(firstUndated).every((d) => d === null)).toBe(true);
    const dated = dates.filter((d): d is string => d !== null);
    expect(dated).toEqual([...dated].sort());
    expect(JSON.stringify(body)).not.toContain('claimed_by_email');
  });

  test('/api/listings filters by country and kind', async ({ request }) => {
    const sg = await (await request.get('/api/listings?country=singapore')).json();
    expect(sg.count).toBeGreaterThan(0);
    expect(sg.listings.every((l: { country_slug: string }) => l.country_slug === 'singapore')).toBe(
      true,
    );
    const events = await (await request.get('/api/listings?kind=event')).json();
    expect(events.listings.every((l: { kind: string }) => l.kind === 'event')).toBe(true);
  });

  test('/api/listings rejects bad input with a 400 that is not cached', async ({ request }) => {
    const res = await request.get('/api/listings?month=13&kind=party');
    expect(res.status()).toBe(400);
    expect(res.headers()['cache-control']).toBe('no-store');
  });

  test('/api/places lists cities and regions', async ({ request }) => {
    const body = await (await request.get('/api/places?country=singapore')).json();
    expect(Array.isArray(body.places)).toBe(true);
  });
});
