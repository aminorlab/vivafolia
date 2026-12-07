import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { getComingSoonCountryBySlug, listLiveCountries } from '../../src/lib/db/countries';

describe('listLiveCountries', () => {
  it('returns nothing while every country is hidden', async () => {
    expect(await listLiveCountries(env.DB)).toEqual([]);
  });

  it('returns only live countries', async () => {
    await env.DB.prepare("UPDATE countries SET is_live = 1 WHERE id IN ('sg', 'jp')").run();
    const live = await listLiveCountries(env.DB);
    expect(live.map((c) => c.id).sort()).toEqual(['jp', 'sg']);
    expect(live.find((c) => c.id === 'sg')).toMatchObject({
      slug: 'singapore',
      tz: 'Asia/Singapore',
    });
  });
});

describe('getComingSoonCountryBySlug', () => {
  it('returns a hidden country only when its coming_soon flag is on', async () => {
    expect(await getComingSoonCountryBySlug(env.DB, 'taiwan')).toBeNull();
    await env.DB.prepare("UPDATE countries SET coming_soon = 1 WHERE id = 'tw'").run();
    expect(await getComingSoonCountryBySlug(env.DB, 'taiwan')).toMatchObject({ id: 'tw' });
  });

  it('never returns a live country', async () => {
    await env.DB.prepare("UPDATE countries SET is_live = 1 WHERE id = 'sg'").run();
    expect(await getComingSoonCountryBySlug(env.DB, 'singapore')).toBeNull();
  });

  it('returns null for an unknown slug', async () => {
    expect(await getComingSoonCountryBySlug(env.DB, 'atlantis')).toBeNull();
  });
});
