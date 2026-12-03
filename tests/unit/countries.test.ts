import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { listLiveCountries } from '../../src/lib/db/countries';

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
