// Small helpers shared by the /api/admin routes.
import type { Failure } from './listing-service';

const MAX_JSON_BYTES = 1_000_000;

/**
 * Admin sign-in is a cookie, so a page on another site could make the browser send a request here. Every change
 * must therefore come from our own pages (a matching Origin) and be JSON, which a plain cross-site form can't send.
 * Returns the problem, or null when the request is fine.
 */
export function unsafeRequest(
  request: Request,
): { status: 403 | 413 | 415; message: string } | null {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return { status: 403, message: 'This request came from another site.' };
  }
  const hasBody = method !== 'DELETE';
  const type = (request.headers.get('content-type') ?? '').toLowerCase();
  // A picture upload sends the WebP file itself; a plain cross-site form can't send that type either.
  if (hasBody && !type.startsWith('application/json') && type !== 'image/webp') {
    return { status: 415, message: 'Send JSON.' };
  }
  // A JSON message is small. Anything over a megabyte is turned away before it is read.
  if (
    type.startsWith('application/json') &&
    Number(request.headers.get('content-length')) > MAX_JSON_BYTES
  ) {
    return { status: 413, message: 'That is too big to send.' };
  }
  return null;
}

/** The request's JSON body as an object, or null when it is missing or not an object. */
export async function readObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export const badBody = () => Response.json({ error: 'Send a JSON object.' }, { status: 400 });

/** A failed save as the response the editor reads: a message, the errors by field, and the checklist. */
export function failure(f: Failure): Response {
  const { message, errors, checklist, existing } = f;
  return Response.json({ error: message, errors, checklist, existing }, { status: f.status });
}
