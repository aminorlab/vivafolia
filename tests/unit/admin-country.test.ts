// Country details: saving, the credit rule, the Live switch and its checklist, and merging city spellings.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseCountryInput, readyChecks } from '../../src/lib/admin/country-input';
import {
  duplicateSpellings,
  loadCities,
  loadCountry,
  mergeCity,
  recentChanges,
  saveCountry,
  setCountryLive,
} from '../../src/lib/admin/country-service';
import { addListing, resetData } from './fixtures';

const ME = 'hello@vivafolia.com';
const photo = {
  key: 'countries/af/0123456789ab.webp',
  w: 2400,
  h: 1600,
  alt: 'Mountains at dawn',
  credit: 'Photo: Angie',
  focus_x: 20,
  focus_y: 70,
};

beforeEach(async () => {
  await resetData();
  await env.DB.prepare(
    "UPDATE countries SET intro = '', image_key = NULL, image_credit = NULL, image_alt = NULL, image_w = NULL, image_h = NULL WHERE id IN ('af', 'sg')",
  ).run();
  await env.DB.prepare("DELETE FROM audit_log WHERE entity = 'country'").run();
});

describe('saving a country', () => {
  it('saves the fields that changed and logs them', async () => {
    const r = await saveCountry(env.DB, ME, 'af', { intro: 'High passes and old trade routes.' });
    expect(r.ok).toBe(true);
    const c = await loadCountry(env.DB, 'af');
    expect(c?.input.intro).toBe('High passes and old trade routes.');
    const log = await recentChanges(env.DB, 'af');
    expect(log[0]).toMatchObject({ text: 'Intro updated', who: ME });
  });
  it('refuses an intro over 160 characters', async () => {
    const r = await saveCountry(env.DB, ME, 'af', { intro: 'x'.repeat(161) });
    expect(r).toMatchObject({ ok: false, errors: { intro: expect.any(String) } });
  });
  it('saves a photo with a credit and alt text, and says so in recent changes', async () => {
    expect((await saveCountry(env.DB, ME, 'af', { image: photo })).ok).toBe(true);
    const c = await loadCountry(env.DB, 'af');
    expect(c?.input.image).toMatchObject({ credit: 'Photo: Angie', focus_x: 20, focus_y: 70 });
    expect((await recentChanges(env.DB, 'af'))[0].text).toBe('Photo added');
    await saveCountry(env.DB, ME, 'af', { image: null });
    expect((await recentChanges(env.DB, 'af'))[0].text).toBe('Photo removed');
  });
  it('can’t save a photo without a credit or alt text', async () => {
    const noCredit = await saveCountry(env.DB, ME, 'af', { image: { ...photo, credit: ' ' } });
    expect(noCredit).toMatchObject({ ok: false, errors: { 'image.credit': expect.any(String) } });
    const noAlt = await saveCountry(env.DB, ME, 'af', { image: { ...photo, alt: '' } });
    expect(noAlt).toMatchObject({ ok: false, errors: { 'image.alt': expect.any(String) } });
    expect((await loadCountry(env.DB, 'af'))?.input.image).toBeNull();
  });
  it('turns away a key that is not one of ours', async () => {
    const r = await saveCountry(env.DB, ME, 'af', { image: { ...photo, key: '../x.webp' } });
    expect(r.ok).toBe(false);
  });
  it('checks the page address: format, reserved words, in use', async () => {
    expect(
      parseCountryInput({ ...(await loadCountry(env.DB, 'af'))!.input, slug: 'Bad Address' }).ok,
    ).toBe(false);
    expect(await saveCountry(env.DB, ME, 'af', { slug: 'admin' })).toMatchObject({ ok: false });
    expect(await saveCountry(env.DB, ME, 'af', { slug: 'albania' })).toMatchObject({
      ok: false,
      errors: { slug: expect.stringContaining('already') },
    });
    expect((await saveCountry(env.DB, ME, 'af', { slug: 'afghan-land' })).ok).toBe(true);
    await saveCountry(env.DB, ME, 'af', { slug: 'afghanistan' });
  });
  it('doesn’t let a live country change its address', async () => {
    await env.DB.prepare("UPDATE countries SET is_live = 1, intro = 'Hello' WHERE id = 'af'").run();
    const r = await saveCountry(env.DB, ME, 'af', { slug: 'afghan-land' });
    expect(r).toMatchObject({ ok: false, errors: { slug: expect.any(String) } });
    const noIntro = await saveCountry(env.DB, ME, 'af', { intro: '' });
    expect(noIntro).toMatchObject({ ok: false, errors: { intro: expect.any(String) } });
    await env.DB.prepare("UPDATE countries SET is_live = 0, intro = '' WHERE id = 'af'").run();
  });
  it('turns off Coming soon when the country goes live, and not before', async () => {
    await saveCountry(env.DB, ME, 'af', { coming_soon: true });
    expect((await loadCountry(env.DB, 'af'))?.input.coming_soon).toBe(true);
  });
});

describe('the Live switch', () => {
  it('needs the "Ready to be live" list: two published listings, a time zone, an intro', async () => {
    const early = await setCountryLive(env.DB, ME, 'sg', true);
    expect(early).toMatchObject({ ok: false, status: 422 });
    await saveCountry(env.DB, ME, 'sg', { intro: 'Small, packed and multicultural.' });
    await addListing({ id: 'a' });
    expect((await setCountryLive(env.DB, ME, 'sg', true)).ok).toBe(false);
    await addListing({ id: 'b' });
    const live = await setCountryLive(env.DB, ME, 'sg', true);
    expect(live).toMatchObject({ ok: true, is_live: true });
    const row = await env.DB.prepare('SELECT is_live FROM countries WHERE id = ?')
      .bind('sg')
      .first();
    expect(row).toEqual({ is_live: 1 });
    expect((await recentChanges(env.DB, 'sg'))[0].text).toBe('Went live');
  });
  it('turns Coming soon off when going live, and hiding is always allowed', async () => {
    await saveCountry(env.DB, ME, 'sg', {
      intro: 'Small, packed and multicultural.',
      coming_soon: true,
    });
    await addListing({ id: 'a' });
    await addListing({ id: 'b' });
    await setCountryLive(env.DB, ME, 'sg', true);
    expect((await loadCountry(env.DB, 'sg'))?.input.coming_soon).toBe(false);
    const hidden = await setCountryLive(env.DB, ME, 'sg', false);
    expect(hidden).toMatchObject({ ok: true, is_live: false });
    expect((await recentChanges(env.DB, 'sg'))[0].text).toBe('Hidden');
  });
  it('lists what is missing', () => {
    const checks = readyChecks({ published: 1, tz: 'Asia/Tokyo', intro: '', image: null });
    expect(checks.filter((c) => !c.ok).map((c) => c.id)).toEqual(['listings', 'intro']);
    expect(checks[0].label).toBe('1 published listing (needs 2)');
  });
});

describe('cities and merging spellings', () => {
  it('reads cities from addresses and flags spellings that look the same', async () => {
    await addListing({ id: 'a', locality: 'Sapporo' });
    await addListing({ id: 'b', locality: 'Sapporo' });
    await addListing({ id: 'c', locality: 'Sapporo-shi', status: 'draft' });
    await addListing({ id: 'd', locality: 'Otaru' });
    const cities = await loadCities(env.DB, 'sg');
    expect(cities.map((c) => c.name)).toEqual(['Sapporo', 'Otaru', 'Sapporo-shi']);
    expect(duplicateSpellings(cities)).toEqual([
      { from: 'Sapporo-shi', to: 'Sapporo', drafts: 1, published: 0 },
    ]);
  });
  it('doesn’t flag different cities', () => {
    const row = (name: string) => ({
      name,
      region: '',
      festivals: 1,
      events: 0,
      drafts: 0,
      example: '',
    });
    expect(duplicateSpellings([row('Kyoto'), row('Otaru'), row('Osaka')])).toEqual([]);
  });
  it('rewrites the city on the listings and logs it', async () => {
    await addListing({ id: 'a', locality: 'Sapporo' });
    await addListing({ id: 'c', locality: 'Sapporo-shi', status: 'draft' });
    const r = await mergeCity(env.DB, ME, 'sg', 'Sapporo-shi', 'Sapporo');
    expect(r).toMatchObject({ ok: true, changed: 1 });
    const { results } = await env.DB.prepare('SELECT DISTINCT locality FROM listings').all();
    expect(results).toEqual([{ locality: 'Sapporo' }]);
    expect((await recentChanges(env.DB, 'sg'))[0].text).toBe('Merged city spellings');
  });
  it('refuses a merge between names that are not this country’s cities', async () => {
    await addListing({ id: 'a', locality: 'Sapporo' });
    expect(await mergeCity(env.DB, ME, 'sg', 'Nowhere', 'Sapporo')).toMatchObject({ ok: false });
    expect(await mergeCity(env.DB, ME, 'sg', 'Sapporo', 'Sapporo')).toMatchObject({ ok: false });
  });
});
