// Pictures: the file check, storing in R2, and saving a picture on a listing (alt text, credit and source required).
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { checkPicture, storePicture, webpSize } from '../../src/lib/admin/images';
import { createDraft, loadListing, saveListing } from '../../src/lib/admin/listing-service';
import { resetData } from './fixtures';

const ME = 'hello@vivafolia.com';

/** Just enough of a WebP (extended format) to carry a size; the Worker only reads the header. */
function webp(w: number, h: number, extra = 0): Uint8Array {
  const b = new Uint8Array(40 + extra);
  const put = (at: number, s: string) => [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  put(0, 'RIFF');
  put(8, 'WEBP');
  put(12, 'VP8X');
  b[16] = 10;
  const n = (at: number, v: number) => {
    b[at] = v & 255;
    b[at + 1] = (v >> 8) & 255;
    b[at + 2] = (v >> 16) & 255;
  };
  n(24, w - 1);
  n(27, h - 1);
  return b;
}

function lossless(w: number, h: number): Uint8Array {
  const b = new Uint8Array(40);
  [...'RIFF'].forEach((c, i) => (b[i] = c.charCodeAt(0)));
  [...'WEBPVP8L'].forEach((c, i) => (b[8 + i] = c.charCodeAt(0)));
  b[20] = 0x2f;
  const bits = (w - 1) | ((h - 1) << 14);
  b[21] = bits & 255;
  b[22] = (bits >> 8) & 255;
  b[23] = (bits >> 16) & 255;
  b[24] = (bits >>> 24) & 255;
  return b;
}

const picture = {
  key: 'listings/draft-abc/0123456789ab.webp',
  w: 2400,
  h: 1600,
  alt: 'Lanterns over the river',
  credit: 'Photo: Angie',
  source: 'own',
  source_note: '',
  focus_x: 30,
  focus_y: 60,
};

async function draft(): Promise<string> {
  const made = await createDraft(env.DB, ME, {
    kind: 'event',
    country_id: 'sg',
    name: 'Lantern walk',
  });
  if (!made.ok) throw new Error('could not create');
  return made.id;
}

beforeEach(async () => {
  await resetData();
});

describe('checking a picture', () => {
  it('reads the size from each kind of WebP', () => {
    expect(webpSize(webp(2400, 1600))).toEqual({ w: 2400, h: 1600 });
    expect(webpSize(lossless(1800, 1200))).toEqual({ w: 1800, h: 1200 });
  });
  it('accepts a landscape picture at least 1200 px wide', () => {
    expect(checkPicture(webp(1200, 800))).toEqual({ ok: true, w: 1200, h: 800 });
  });
  it('turns away a narrow picture, a portrait one, something that is not a WebP and an empty upload', () => {
    expect(checkPicture(webp(1000, 700))).toMatchObject({ ok: false });
    expect(checkPicture(webp(1400, 2000))).toMatchObject({ ok: false });
    expect(checkPicture(new Uint8Array(60).fill(7))).toMatchObject({ ok: false });
    expect(checkPicture(new Uint8Array(0))).toMatchObject({ ok: false });
  });
  it('turns away a file over 10 MB', () => {
    const big = webp(2400, 1600, 10 * 1024 * 1024);
    expect(checkPicture(big)).toEqual({ ok: false, message: 'That picture is over 10 MB.' });
  });
});

describe('storing a picture', () => {
  it('keeps a good picture in R2 under a new name', async () => {
    const stored = await storePicture(env.IMAGES, 'listings', 'draft-abc', webp(2400, 1600));
    if (!stored.ok) throw new Error(stored.message);
    expect(stored.key).toMatch(/^listings\/draft-abc\/[a-f0-9]{12}\.webp$/);
    const object = await env.IMAGES.get(stored.key);
    expect(object?.httpMetadata?.contentType).toBe('image/webp');
    expect((await object!.arrayBuffer()).byteLength).toBe(40);
  });
  it('stores nothing for a bad picture', async () => {
    const before = (await env.IMAGES.list()).objects.length;
    const stored = await storePicture(env.IMAGES, 'listings', 'draft-abc', webp(800, 500));
    expect(stored.ok).toBe(false);
    expect((await env.IMAGES.list()).objects.length).toBe(before);
  });
  it('needs an owner that is a plain id', async () => {
    const stored = await storePicture(env.IMAGES, 'listings', '../x', webp(2400, 1600));
    expect(stored.ok).toBe(false);
  });
});

describe('a picture on a listing', () => {
  it('saves with alt text, credit and source, and logs it', async () => {
    const id = await draft();
    const saved = await saveListing(env.DB, ME, id, { image: picture });
    expect(saved.ok).toBe(true);
    const row = await env.DB.prepare(
      'SELECT image_key, image_w, image_alt, image_credit, image_source, image_focus_x, image_focus_y FROM listings WHERE id = ?',
    )
      .bind(id)
      .first();
    expect(row).toMatchObject({
      image_key: picture.key,
      image_w: 2400,
      image_focus_x: 30,
      image_focus_y: 60,
    });
    expect((await loadListing(env.DB, id))?.input.image).toMatchObject({ credit: 'Photo: Angie' });
    const log = await env.DB.prepare(
      "SELECT diff FROM audit_log WHERE entity_id = ? AND action = 'update'",
    )
      .bind(id)
      .first<{ diff: string }>();
    expect(log?.diff).toContain('image');
  });
  it('can’t be saved without a credit, alt text or source note', async () => {
    const id = await draft();
    const noCredit = await saveListing(env.DB, ME, id, { image: { ...picture, credit: ' ' } });
    expect(noCredit).toMatchObject({ ok: false, errors: { 'image.credit': expect.any(String) } });
    const noAlt = await saveListing(env.DB, ME, id, { image: { ...picture, alt: '' } });
    expect(noAlt).toMatchObject({ ok: false, errors: { 'image.alt': expect.any(String) } });
    const noNote = await saveListing(env.DB, ME, id, { image: { ...picture, source: 'licence' } });
    expect(noNote).toMatchObject({
      ok: false,
      errors: { 'image.source_note': expect.any(String) },
    });
    const withNote = await saveListing(env.DB, ME, id, {
      image: { ...picture, source: 'permission', source_note: 'Press office, 3 Nov 2026' },
    });
    expect(withNote.ok).toBe(true);
    expect((await loadListing(env.DB, id))?.input.image).toBeTruthy();
  });
  it('refuses a key that is not one of ours, and a picture under 1200 px', async () => {
    const id = await draft();
    const bad = await saveListing(env.DB, ME, id, { image: { ...picture, key: '../secret.webp' } });
    expect(bad.ok).toBe(false);
    const small = await saveListing(env.DB, ME, id, { image: { ...picture, w: 900 } });
    expect(small.ok).toBe(false);
  });
  it('removing it clears every picture column and logs it', async () => {
    const id = await draft();
    await saveListing(env.DB, ME, id, { image: picture });
    const removed = await saveListing(env.DB, ME, id, { image: null });
    expect(removed.ok).toBe(true);
    const row = await env.DB.prepare(
      'SELECT image_key, image_alt, image_credit, image_source FROM listings WHERE id = ?',
    )
      .bind(id)
      .first();
    expect(row).toEqual({ image_key: null, image_alt: '', image_credit: '', image_source: null });
    const { results } = await env.DB.prepare(
      "SELECT id FROM audit_log WHERE entity_id = ? AND action = 'update'",
    )
      .bind(id)
      .all();
    expect(results.length).toBe(2);
  });
});

describe('photos for dedicated pages', () => {
  it('accepts portrait photos from 800 px wide, and stores them under pages/', async () => {
    const { checkPagePicture, PAGE_KEY_PATTERN } = await import('../../src/lib/admin/images');
    expect(checkPagePicture(webp(1600, 2000))).toEqual({ ok: true, w: 1600, h: 2000 });
    expect(checkPagePicture(webp(800, 600)).ok).toBe(true);
    expect(checkPagePicture(webp(799, 600)).ok).toBe(false);
    expect(checkPagePicture(webp(1000, 2100)).ok).toBe(false); // taller than twice its width
    expect(checkPicture(webp(1600, 2000)).ok).toBe(false); // a listing photo still has to be landscape
    const stored = await storePicture(env.IMAGES, 'pages', 'a-listing', webp(1600, 2000));
    expect(stored.ok && PAGE_KEY_PATTERN.test(stored.key)).toBe(true);
  });
});
