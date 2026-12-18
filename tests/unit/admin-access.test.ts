import { env } from 'cloudflare:workers';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  authenticate,
  devEmail,
  emailFromToken,
  normaliseTeamDomain,
  parseAudiences,
  type AccessConfig,
} from '../../src/lib/admin/access';

const TEAM = 'myteam.cloudflareaccess.com';
const AUD_A = 'a'.repeat(64);
const AUD_B = 'b'.repeat(64);
const config: AccessConfig = { teamDomain: 'myteam', audiences: `${AUD_A}, ${AUD_B}` };

let keys: ReturnType<typeof createLocalJWKSet>;
let signer: CryptoKey;
let strangerSigner: CryptoKey;

async function token(
  over: {
    aud?: string | string[];
    iss?: string;
    email?: string | null;
    exp?: string;
    key?: CryptoKey;
  } = {},
) {
  const jwt = new SignJWT(over.email === null ? {} : { email: over.email ?? 'Hello@Vivafolia.com' })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(over.iss ?? `https://${TEAM}`)
    .setAudience(over.aud ?? AUD_A)
    .setIssuedAt()
    .setExpirationTime(over.exp ?? '10m');
  return jwt.sign(over.key ?? signer);
}

const req = (url: string, jwt?: string, headers: Record<string, string> = {}) =>
  new Request(url, { headers: { ...(jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {}), ...headers } });

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  signer = pair.privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  keys = createLocalJWKSet({ keys: [jwk] });
  strangerSigner = (await generateKeyPair('RS256')).privateKey;
});

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM audit_log').run();
  await env.DB.prepare('DELETE FROM team_members').run();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO team_members (email, role, created_at) VALUES ('hello@vivafolia.com', 'owner', '2026-11-01T00:00:00Z')",
    ),
    env.DB.prepare(
      "INSERT INTO team_members (email, role, created_at) VALUES ('helper@example.com', 'editor', '2026-11-01T00:00:00Z')",
    ),
  ]);
});

describe('the settings', () => {
  it('reads a list of AUD tags', () => {
    expect(parseAudiences(' a ,b,, c ')).toEqual(['a', 'b', 'c']);
    expect(parseAudiences(undefined)).toEqual([]);
    expect(parseAudiences('')).toEqual([]);
  });

  it('understands the team domain written three ways', () => {
    expect(normaliseTeamDomain('myteam')).toBe(TEAM);
    expect(normaliseTeamDomain('https://MyTeam.cloudflareaccess.com/')).toBe(TEAM);
    expect(normaliseTeamDomain(TEAM)).toBe(TEAM);
    expect(normaliseTeamDomain(undefined)).toBe('');
  });
});

describe('emailFromToken', () => {
  it('gives the email, lower-cased, for a valid token', async () => {
    expect(await emailFromToken(await token(), config, keys)).toBe('hello@vivafolia.com');
  });

  it('accepts a token meant for any one of the applications', async () => {
    expect(await emailFromToken(await token({ aud: AUD_B }), config, keys)).toBe(
      'hello@vivafolia.com',
    );
    expect(await emailFromToken(await token({ aud: ['x', AUD_B] }), config, keys)).toBe(
      'hello@vivafolia.com',
    );
  });

  it('refuses a token for another application', async () => {
    expect(await emailFromToken(await token({ aud: 'c'.repeat(64) }), config, keys)).toBeNull();
  });

  it('refuses another team, an expired token, a forged signature and garbage', async () => {
    expect(
      await emailFromToken(
        await token({ iss: 'https://other.cloudflareaccess.com' }),
        config,
        keys,
      ),
    ).toBeNull();
    expect(await emailFromToken(await token({ exp: '-1m' }), config, keys)).toBeNull();
    expect(await emailFromToken(await token({ key: strangerSigner }), config, keys)).toBeNull();
    expect(await emailFromToken('not.a.token', config, keys)).toBeNull();
  });

  it('refuses a token with no email (a service token, for example)', async () => {
    expect(await emailFromToken(await token({ email: null }), config, keys)).toBeNull();
  });

  it('refuses everything when the settings are missing', async () => {
    const t = await token();
    expect(await emailFromToken(t, { teamDomain: 'myteam' }, keys)).toBeNull();
    expect(await emailFromToken(t, { audiences: AUD_A }, keys)).toBeNull();
  });
});

describe('the local-development shortcut', () => {
  const dev = { ...config, devEmail: 'Hello@Vivafolia.com' };

  it('works for a request to localhost', () => {
    expect(devEmail(req('http://localhost:4321/admin'), dev)).toBe('hello@vivafolia.com');
    expect(devEmail(req('http://127.0.0.1:4321/admin'), dev)).toBe('hello@vivafolia.com');
  });

  it('is ignored for any other address, even with the variable set', () => {
    expect(devEmail(req('https://staging.vivafolia.com/admin'), dev)).toBeNull();
    expect(devEmail(req('https://vivafolia.com/admin'), dev)).toBeNull();
    expect(devEmail(req('https://localhost.evil.example/admin'), dev)).toBeNull();
  });

  it('is ignored for a request that came through Cloudflare, even to a localhost address', () => {
    expect(
      devEmail(req('http://localhost/admin', undefined, { 'cf-ray': 'abc-SIN' }), dev),
    ).toBeNull();
  });

  it('is off when the variable is not set', () => {
    expect(devEmail(req('http://localhost:4321/admin'), config)).toBeNull();
  });
});

describe('authenticate', () => {
  it('lets a team member in, with their role', async () => {
    const owner = await authenticate(
      req('https://x.test/admin', await token()),
      env.DB,
      config,
      keys,
    );
    expect(owner).toEqual({ ok: true, user: { email: 'hello@vivafolia.com', role: 'owner' } });
    const editor = await authenticate(
      req('https://x.test/admin', await token({ email: 'helper@example.com' })),
      env.DB,
      config,
      keys,
    );
    expect(editor).toEqual({ ok: true, user: { email: 'helper@example.com', role: 'editor' } });
  });

  it('is 401 without a token, and with a bad one', async () => {
    const none = await authenticate(req('https://x.test/api/admin/me'), env.DB, config, keys);
    expect(none).toMatchObject({ ok: false, status: 401 });
    const bad = await authenticate(
      req('https://x.test/api/admin/me', 'junk'),
      env.DB,
      config,
      keys,
    );
    expect(bad).toMatchObject({ ok: false, status: 401 });
  });

  it('is 403 for a valid token whose email is not on the team', async () => {
    const r = await authenticate(
      req('https://x.test/admin', await token({ email: 'stranger@example.com' })),
      env.DB,
      config,
      keys,
    );
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it('fails closed (503) when the sign-in settings are missing', async () => {
    const r = await authenticate(req('https://x.test/admin', await token()), env.DB, {}, keys);
    expect(r).toMatchObject({ ok: false, status: 503 });
  });

  it('does not let the dev shortcut bypass the team list', async () => {
    const ok = await authenticate(req('http://localhost:4321/admin'), env.DB, {
      devEmail: 'helper@example.com',
    });
    expect(ok).toMatchObject({ ok: true, user: { role: 'editor' } });
    const no = await authenticate(req('http://localhost:4321/admin'), env.DB, {
      devEmail: 'nobody@example.com',
    });
    expect(no).toMatchObject({ ok: false, status: 403 });
  });

  it('does not let the dev shortcut work on a deployed address', async () => {
    const r = await authenticate(req('https://staging.vivafolia.com/admin'), env.DB, {
      ...config,
      devEmail: 'hello@vivafolia.com',
    });
    expect(r).toMatchObject({ ok: false, status: 401 });
  });

  it('notes when a member was last seen, at most once in 10 minutes', async () => {
    const call = async () =>
      authenticate(req('https://x.test/admin', await token()), env.DB, config, keys);
    const seen = async () =>
      (
        await env.DB.prepare(
          "SELECT last_seen_at FROM team_members WHERE email = 'hello@vivafolia.com'",
        ).first<{
          last_seen_at: string | null;
        }>()
      )?.last_seen_at;
    expect(await seen()).toBeNull();
    await call();
    const first = await seen();
    expect(first).toBeTruthy();
    await call();
    expect(await seen()).toBe(first);
  });
});
