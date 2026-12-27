// Pictures: what the Worker accepts and where it keeps them. The browser has already resized the photo and turned it
// into WebP (a Worker can't run an image library), so here we only check the file is really a WebP of a sensible size,
// then store it in R2 under a name nobody can guess. The site serves it from /img/<key> (src/pages/img/[...key].ts).

export const MAX_BYTES = 10 * 1024 * 1024;
export const MIN_WIDTH = 1200;
export const MAX_SIDE = 2400;

export type ImageScope = 'listings' | 'countries' | 'pages';
export const PAGE_MIN_WIDTH = 800;

/** The width and height of a WebP file, read from its header; null when it isn't a WebP. */
export function webpSize(b: Uint8Array): { w: number; h: number } | null {
  if (b.length < 30) return null;
  const tag = (at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WEBP') return null;
  const chunk = tag(12);
  if (chunk === 'VP8 ') {
    // Lossy: a start code, then two 14-bit sizes.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    // Lossless: a signature byte, then two 14-bit sizes (minus one) packed together.
    if (b[20] !== 0x2f) return null;
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') {
    // Extended: two 24-bit sizes (minus one).
    return {
      w: (b[24] | (b[25] << 8) | (b[26] << 16)) + 1,
      h: (b[27] | (b[28] << 8) | (b[29] << 16)) + 1,
    };
  }
  return null;
}

export type Checked = { ok: true; w: number; h: number } | { ok: false; message: string };

/** The rules for a stored picture: a WebP, up to 10 MB, landscape and at least 1200 px wide. */
export function checkPicture(bytes: Uint8Array): Checked {
  if (bytes.length === 0) return { ok: false, message: 'There was no picture in that upload.' };
  if (bytes.length > MAX_BYTES) return { ok: false, message: 'That picture is over 10 MB.' };
  const size = webpSize(bytes);
  if (!size) return { ok: false, message: 'Use a JPG, PNG or WebP picture.' };
  if (size.w < MIN_WIDTH) {
    return { ok: false, message: `The picture needs to be at least ${MIN_WIDTH} px wide.` };
  }
  if (size.h > size.w) return { ok: false, message: 'Use a landscape picture (wider than tall).' };
  return { ok: true, w: size.w, h: size.h };
}

/**
 * The rules for a photo on a dedicated page: a WebP, up to 10 MB, at least 800 px wide. Portrait is fine here (the
 * "About" photo works best tall), but not taller than twice its width.
 */
export function checkPagePicture(bytes: Uint8Array): Checked {
  if (bytes.length === 0) return { ok: false, message: 'There was no picture in that upload.' };
  if (bytes.length > MAX_BYTES) return { ok: false, message: 'That picture is over 10 MB.' };
  const size = webpSize(bytes);
  if (!size) return { ok: false, message: 'Use a JPG, PNG or WebP picture.' };
  if (size.w < PAGE_MIN_WIDTH) {
    return { ok: false, message: `The picture needs to be at least ${PAGE_MIN_WIDTH} px wide.` };
  }
  if (size.h > size.w * 2)
    return { ok: false, message: 'That picture is too tall. Crop it a little.' };
  return { ok: true, w: size.w, h: size.h };
}

const OWNER = /^[a-z0-9][a-z0-9-]{0,80}$/;

/** Checks and stores one picture; returns its key and size. */
export async function storePicture(
  bucket: R2Bucket,
  scope: ImageScope,
  owner: string,
  bytes: Uint8Array,
): Promise<{ ok: true; key: string; w: number; h: number } | { ok: false; message: string }> {
  if (!OWNER.test(owner))
    return { ok: false, message: 'That picture has no listing to belong to.' };
  const checked = scope === 'pages' ? checkPagePicture(bytes) : checkPicture(bytes);
  if (!checked.ok) return checked;
  const rand = [...crypto.getRandomValues(new Uint8Array(6))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
  const key = `${scope}/${owner}/${rand}.webp`;
  await bucket.put(key, bytes, { httpMetadata: { contentType: 'image/webp' } });
  return { ok: true, key, w: checked.w, h: checked.h };
}

/** A key as the form sends it back: ours, and nothing that could point somewhere else in the bucket. */
export const KEY_PATTERN = /^(listings|countries)\/[a-z0-9][a-z0-9-]*\/[a-f0-9]{12}\.webp$/;
/** A photo on a dedicated page. Kept apart so a page photo can't be put on a listing or a country. */
export const PAGE_KEY_PATTERN = /^pages\/[a-z0-9][a-z0-9-]*\/[a-f0-9]{12}\.webp$/;
