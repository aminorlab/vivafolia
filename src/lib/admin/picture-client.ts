// The browser's half of a picture upload (ADMIN.md §3a): check the file, shrink it to 2400 px on its longest side,
// turn it into WebP and send it to /api/admin/images. The Worker checks it again before storing it.
export const MAX_UPLOAD = 10 * 1024 * 1024;
const LONGEST_SIDE = 2400;

export interface Uploaded {
  key: string;
  w: number;
  h: number;
}

async function toWebp(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', 0.86),
  );
  if (!blob || blob.type !== 'image/webp') throw new Error('convert');
  return blob;
}

/** Uploads a picture; returns where it is stored, or the message to show when it can't be. */
export async function uploadPicture(
  file: File,
  scope: 'listings' | 'countries' | 'pages',
  owner: string,
): Promise<{ ok: true; picture: Uploaded } | { ok: false; message: string }> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    return { ok: false, message: 'Use a JPG, PNG or WebP picture.' };
  }
  if (file.size > MAX_UPLOAD) return { ok: false, message: 'That picture is over 10 MB.' };
  try {
    const blob = await toWebp(file);
    const res = await fetch(`/api/admin/images?scope=${scope}&owner=${encodeURIComponent(owner)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/webp' },
      body: blob,
    });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      key?: string;
      w?: number;
      h?: number;
    };
    if (!res.ok) {
      return { ok: false, message: body.error ?? 'The picture didn’t upload. Try again.' };
    }
    return { ok: true, picture: { key: body.key!, w: body.w!, h: body.h! } };
  } catch {
    return { ok: false, message: 'The picture couldn’t be read. Try another file.' };
  }
}
