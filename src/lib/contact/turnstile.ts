// Cloudflare Turnstile, the spam check on the public forms (BRIEF §3). The browser gets a token from the widget; the
// Worker asks Cloudflare whether it is real. Never trust the browser's word for it.

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** True only when Cloudflare says the token is good. Any error, or a missing secret, counts as "no". */
export async function verifyTurnstile(
  secret: string | undefined,
  token: string,
  ip: string | null,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  if (!secret || !token) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set('remoteip', ip);
    const res = await fetcher(SITEVERIFY, { method: 'POST', body });
    if (!res.ok) return false;
    const out = (await res.json()) as { success?: boolean };
    return out.success === true;
  } catch {
    return false;
  }
}
