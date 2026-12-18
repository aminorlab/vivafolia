// Cloudflare Access sign-in check (ADMIN.md, Stack). Access sits in front of /admin and /api/admin and adds a signed
// token to every request (the Cf-Access-Jwt-Assertion header). We still verify that token ourselves, then check the
// email is in team_members: Access proves who someone is, team_members says whether they may use the admin.
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export type Role = 'owner' | 'editor';
export interface AdminUser {
  email: string;
  role: Role;
}

export type AuthResult =
  { ok: true; user: AdminUser } | { ok: false; status: 401 | 403 | 503; message: string };

/** What the check needs from the Worker's settings. All three are secrets, none is in wrangler.toml. */
export interface AccessConfig {
  /** Your Zero Trust team domain, e.g. "myteam.cloudflareaccess.com". */
  teamDomain?: string;
  /** Comma-separated AUD tags of every Access application that may reach this Worker. */
  audiences?: string;
  /** Local development only: act as this signed-in email. See devEmail(). */
  devEmail?: string;
}

/** "a, b ,,c" becomes ["a", "b", "c"]. */
export function parseAudiences(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

/** "myteam", "https://myteam.cloudflareaccess.com/" and "myteam.cloudflareaccess.com" all mean the same team. */
export function normaliseTeamDomain(value: string | undefined): string {
  const host = (value ?? '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .toLowerCase();
  if (!host) return '';
  return host.includes('.') ? host : `${host}.cloudflareaccess.com`;
}

// Keys are fetched once per team and kept for as long as the Worker instance lives (jose refreshes them itself).
const remoteKeys = new Map<string, JWTVerifyGetKey>();
function keysFor(teamDomain: string): JWTVerifyGetKey {
  let keys = remoteKeys.get(teamDomain);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`https://${teamDomain}/cdn-cgi/access/certs`));
    remoteKeys.set(teamDomain, keys);
  }
  return keys;
}

/**
 * The email in a valid Access token, or null. Valid means: signed by this team's keys, issued by this team, meant
 * for one of our applications (audience), and not expired. `keys` is only for tests.
 */
export async function emailFromToken(
  token: string,
  config: AccessConfig,
  keys?: JWTVerifyGetKey,
): Promise<string | null> {
  const team = normaliseTeamDomain(config.teamDomain);
  const audiences = parseAudiences(config.audiences);
  if (!team || audiences.length === 0) return null;
  try {
    const { payload } = await jwtVerify(token, keys ?? keysFor(team), {
      issuer: `https://${team}`,
      audience: audiences, // any one of them will do
      algorithms: ['RS256'],
    });
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    return email.includes('@') ? email : null;
  } catch {
    return null;
  }
}

/**
 * Local development only: ACCESS_DEV_EMAIL in .dev.vars makes the admin treat you as signed in. Belt and braces: it is
 * ignored unless the request itself is to localhost, and unless it did not come through Cloudflare's network (a
 * request that did carries a cf-ray header). So even a variable set by mistake on a deployed Worker does nothing.
 */
export function devEmail(request: Request, config: AccessConfig): string | null {
  const email = config.devEmail?.trim().toLowerCase();
  if (!email) return null;
  const host = new URL(request.url).hostname;
  const local = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  if (!local || request.headers.has('cf-ray')) return null;
  return email;
}

/** Who is making this request, and may they use the admin? */
export async function authenticate(
  request: Request,
  db: D1Database,
  config: AccessConfig,
  keys?: JWTVerifyGetKey,
): Promise<AuthResult> {
  let email = devEmail(request, config);
  if (!email) {
    if (!normaliseTeamDomain(config.teamDomain) || parseAudiences(config.audiences).length === 0) {
      // Fail closed: without the settings nobody gets in, and the message says what is missing.
      return {
        ok: false,
        status: 503,
        message: 'Admin sign-in is not set up: ACCESS_TEAM_DOMAIN and ACCESS_AUD are missing.',
      };
    }
    const token = request.headers.get('Cf-Access-Jwt-Assertion');
    if (!token) return { ok: false, status: 401, message: 'Sign in required.' };
    email = await emailFromToken(token, config, keys);
    if (!email) return { ok: false, status: 401, message: 'Sign in required.' };
  }
  const row = await db
    .prepare('SELECT role, last_seen_at FROM team_members WHERE lower(email) = ?')
    .bind(email)
    .first<{ role: Role; last_seen_at: string | null }>();
  if (!row) return { ok: false, status: 403, message: 'This email is not on the team.' };
  // "Last seen" is for the Settings screen later; writing it on every request would be wasteful, so once in 10 minutes.
  const stale = !row.last_seen_at || Date.now() - Date.parse(row.last_seen_at) > 10 * 60_000;
  if (stale) {
    await db
      .prepare('UPDATE team_members SET last_seen_at = ? WHERE lower(email) = ?')
      .bind(new Date().toISOString(), email)
      .run();
  }
  return { ok: true, user: { email, role: row.role } };
}
