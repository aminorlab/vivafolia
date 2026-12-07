// Small helpers shared by the public JSON endpoints.

/** Public data: the same for everyone, so Cloudflare may keep it for 5 minutes (BRIEF §4). */
const PUBLIC_CACHE = 'public, s-maxage=300';

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // Errors must never be cached.
      'Cache-Control': status === 200 ? PUBLIC_CACHE : 'no-store',
    },
  });
}

export function badRequest(message: string): Response {
  return json({ error: message }, 400);
}
