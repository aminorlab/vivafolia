// The Unsubscribe link in early-access emails (EMAILS.md, Rules). The link holds the sign-up's id and a signature only
// this site can make, so nobody can unsubscribe someone else by guessing numbers. The secret is a Wrangler secret.

const enc = new TextEncoder();

async function sign(id: number, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, enc.encode(`unsubscribe:${id}`)),
  );
  return [...mac.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The token for a sign-up, or null when no secret is set (then no early-access email is sent). */
export async function unsubscribeToken(
  id: number,
  secret: string | undefined,
): Promise<string | null> {
  if (!secret) return null;
  return `${id}.${await sign(id, secret)}`;
}

/** The sign-up id inside a valid token, or null for anything else. */
export async function readUnsubscribeToken(
  token: string,
  secret: string | undefined,
): Promise<number | null> {
  if (!secret) return null;
  const m = /^(\d{1,12})\.([0-9a-f]{32})$/.exec(token);
  if (!m) return null;
  const id = Number(m[1]);
  const want = await sign(id, secret);
  // Compare every character so a wrong guess takes as long as a nearly right one.
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ m[2]!.charCodeAt(i);
  return diff === 0 ? id : null;
}

/** Marks the sign-up as left. Safe to repeat. Returns false when there is no such sign-up. */
export async function unsubscribe(
  db: D1Database,
  id: number,
  now: Date = new Date(),
): Promise<boolean> {
  const r = await db
    .prepare(
      "UPDATE submissions SET unsubscribed_at = COALESCE(unsubscribed_at, ?) WHERE id = ? AND type = 'early'",
    )
    .bind(now.toISOString(), id)
    .run();
  return r.meta.changes > 0;
}
