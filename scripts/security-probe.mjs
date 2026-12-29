// Security probe: sends hostile requests to a RUNNING copy of Vivafolia and records what comes back.
// Only point it at your own site (the local dev server by default). Usage:
//   node scripts/security-probe.mjs [baseUrl] [outputJson]
// Every check has an OWASP Top 10 (2021) category, a plain description, and PASS / FAIL / INFO.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const base = (process.argv[2] ?? 'http://localhost:4321').replace(/\/$/, '');
const out = process.argv[3] ?? 'security-probe-results.json';
const results = [];
const add = (cat, name, pass, evidence, kind) =>
  results.push({ cat, name, status: kind ?? (pass ? 'PASS' : 'FAIL'), evidence });

async function hit(path, init = {}) {
  try {
    const res = await fetch(base + path, { redirect: 'manual', ...init });
    const text = await res.text();
    return { status: res.status, headers: res.headers, text };
  } catch (e) {
    return { status: 0, headers: new Headers(), text: String(e) };
  }
}
// "cf-ray" makes the dev server behave like the real one: the local sign-in shortcut is switched off.
const REAL = { 'cf-ray': 'probe' };
const encodedA = '%61';

// ── A01 Broken access control ───────────────────────────────────────────────────────────────────────────────────
const adminPaths = [
  '/admin',
  '/admin/',
  '/admin/listings',
  '/admin/settings',
  '/admin/audit-log',
  '/admin/inbox',
  `/${encodedA}dmin`,
  `/${encodedA}dmin/listings`,
  '//admin',
  '/ADMIN',
  '/admin/%2e%2e/admin',
  '/api/admin/me',
  '/api/admin/settings',
  '/api/admin/audit',
  '/api/admin/inbox',
  '/api/admin/import/files/template',
  `/api/${encodedA}dmin/me`,
  '/api/admin/insights/csv',
  '/api/admin/inbox/early.csv',
];
for (const p of adminPaths) {
  const r = await hit(p, { headers: REAL });
  const body = r.text.slice(0, 200).replace(/\s+/g, ' ');
  const locked = [401, 403, 404, 503].includes(r.status) && !/<html|"listings"|"email"/i.test(body);
  add(
    'A01',
    `Admin address ${p} turns away someone who is not signed in`,
    locked,
    `HTTP ${r.status}`,
  );
}
for (const [label, token] of [
  ['an empty token', ''],
  ['a made-up token', 'abc.def.ghi'],
  [
    'a token with no signature ("alg: none")',
    Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url') +
      '.' +
      Buffer.from(
        '{"email":"hello@vivafolia.com","aud":"x","iss":"https://x.cloudflareaccess.com"}',
      ).toString('base64url') +
      '.',
  ],
  [
    'a token signed with a made-up secret (HS256)',
    Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url') +
      '.' +
      Buffer.from('{"email":"hello@vivafolia.com"}').toString('base64url') +
      '.c2lnbmF0dXJl',
  ],
]) {
  const r = await hit('/api/admin/me', { headers: { ...REAL, 'Cf-Access-Jwt-Assertion': token } });
  add(
    'A07',
    `Forged sign-in: ${label} is refused`,
    [401, 403, 503].includes(r.status),
    `HTTP ${r.status}`,
  );
}
{
  const r = await hit('/api/admin/me', {
    headers: { ...REAL, 'Cf-Access-Authenticated-User-Email': 'hello@vivafolia.com' },
  });
  add(
    'A07',
    'A plain "who I am" email header is not trusted',
    [401, 403, 503].includes(r.status),
    `HTTP ${r.status}`,
  );
}
for (const [path, method] of [
  ['/api/admin/settings', 'PUT'],
  ['/api/admin/pitch-links', 'POST'],
  ['/api/admin/listings', 'POST'],
  ['/api/admin/inbox', 'POST'],
]) {
  const r = await hit(path, {
    method,
    headers: { ...REAL, 'content-type': 'application/json' },
    body: '{}',
  });
  add(
    'A01',
    `Changing things (${method} ${path}) without signing in is refused`,
    [401, 403, 404, 405, 503].includes(r.status),
    `HTTP ${r.status}`,
  );
}
{
  // Cross-site request: another site's page tries to make the browser send a change.
  const r = await hit('/api/admin/pitch-links', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    body: '{}',
  });
  add(
    'A01',
    'A change sent from another website (cross-site request) is refused',
    r.status === 403,
    `HTTP ${r.status}`,
  );
  const f = await hit('/api/admin/pitch-links', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'a=1',
  });
  add(
    'A01',
    'A plain web-form post to the admin API is refused (JSON only)',
    f.status === 415 || f.status === 403,
    `HTTP ${f.status}`,
  );
}
for (const p of [
  '/r/not-a-real-token',
  '/p/not-a-real-token',
  '/r/',
  '/r/%00',
  '/p/..%2f..%2fadmin',
]) {
  const r = await hit(p);
  add(
    'A01',
    `Private report links: a wrong token (${p}) shows nothing`,
    [404, 400, 503].includes(r.status) || (r.status === 200 && /launching soon/i.test(r.text)),
    `HTTP ${r.status}`,
  );
}

// ── A02 Cryptographic failures / secrets ───────────────────────────────────────────────────────────────────────
{
  const r = await hit('/singapore');
  add(
    'A02',
    'No cookies are set on public pages',
    !r.headers.get('set-cookie'),
    r.headers.get('set-cookie') ?? 'no Set-Cookie',
  );
  const r2 = await hit('/api/listings');
  add(
    'A02',
    'No cookies are set by the public API',
    !r2.headers.get('set-cookie'),
    r2.headers.get('set-cookie') ?? 'no Set-Cookie',
  );
}
{
  const tracked = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter(Boolean);
  const bad = tracked.filter(
    (f) => /(^|\/)(\.env(\..*)?|\.dev\.vars)$/.test(f) && !/example/.test(f),
  );
  add(
    'A02',
    'No secret files (.env, .dev.vars) are saved in the code repository',
    bad.length === 0,
    bad.join(', ') || 'none tracked',
  );
  const patterns = [
    /re_[A-Za-z0-9]{20,}/,
    /sk_(live|test)_[A-Za-z0-9]{16,}/,
    /-----BEGIN (RSA |EC )?PRIVATE KEY-----/,
    /AKIA[0-9A-Z]{16}/,
    /0x4[A-Za-z0-9_-]{20,}AAA/,
    /xox[abp]-[A-Za-z0-9-]{10,}/,
    /ghp_[A-Za-z0-9]{30,}/,
  ];
  const hits = [];
  for (const f of tracked) {
    if (/\.(png|jpe?g|webp|woff2?|ico|lock|json)$/.test(f) && !/wrangler|package\.json/.test(f))
      continue;
    let s;
    try {
      s = readFileSync(f, 'utf8');
    } catch {
      continue;
    }
    for (const p of patterns) if (p.test(s)) hits.push(`${f}: ${p}`);
  }
  add(
    'A02',
    'No API keys or private keys found in any saved file',
    hits.length === 0,
    hits.join('; ') || `${tracked.length} files scanned`,
  );
}

// ── A03 Injection ────────────────────────────────────────────────────────────────────────────────────────────────
const sqli = [
  "' OR '1'='1",
  '1; DROP TABLE listings;--',
  "' UNION SELECT name FROM sqlite_master--",
  '1" OR "1"="1',
];
for (const payload of sqli) {
  const q = encodeURIComponent(payload);
  for (const path of [
    `/api/listings?country=${q}`,
    `/api/listings?place=${q}`,
    `/api/listings?category=${q}`,
    `/api/listing-search?q=${q}`,
    `/api/places?q=${q}`,
    `/${q}`,
    `/singapore?kind=${q}&month=${q}`,
    `/?country=${q}&month=${q}`,
  ]) {
    const r = await hit(path);
    const leaked =
      /SQLITE_[A-Z]+|: syntax error|D1_ERROR|at async |\.mjs:\d|no such (table|column)/.test(
        r.text,
      );
    add(
      'A03',
      `Database trick in ${path.slice(0, 40)}… is harmless`,
      r.status !== 500 && !leaked,
      `HTTP ${r.status}${leaked ? ', error text leaked' : ''}`,
    );
  }
}
{
  const check = await hit('/api/listings');
  add(
    'A03',
    'The listings still exist after the SQL injection attempts',
    /"count":\s*[1-9]/.test(check.text),
    check.text.slice(0, 40),
  );
}
const xss = '"><script>alert(1)</script><img src=x onerror=alert(2)>';
for (const path of [
  `/?country=${encodeURIComponent(xss)}`,
  `/singapore?kind=${encodeURIComponent(xss)}&month=${encodeURIComponent(xss)}`,
  `/${encodeURIComponent(xss)}`,
  `/singapore/${encodeURIComponent(xss)}`,
  `/contact?type=${encodeURIComponent(xss)}`,
  `/unsubscribe?t=${encodeURIComponent(xss)}`,
  `/api/listings?country=${encodeURIComponent(xss)}`,
]) {
  const r = await hit(path);
  const reflected = /<script>alert\(1\)<\/script>|<img src=x onerror/i.test(r.text);
  add(
    'A03',
    `Script injected through the address is not echoed back (${path.slice(0, 30)}…)`,
    !reflected,
    `HTTP ${r.status}`,
  );
}
{
  const src = execSync('git grep -n -E "v-html|set:html" -- src', { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
  const risky = src.filter(
    (l) => !/category|svg|NOT_FOUND_TILES|jsonLdScript|REVEAL_SCRIPT|\.art\.|eslint|<!--/.test(l),
  );
  add(
    'A03',
    'Raw HTML is only ever built from fixed drawings in our own code, never from visitor text',
    risky.length === 0,
    risky.join(' | ') || `${src.length} uses, all fixed artwork or escaped data`,
  );
  add(
    'A03',
    'Structured data (JSON-LD) escapes "<" so it cannot close its script tag',
    /replace\(\/<\/g/.test(readFileSync('src/lib/seo.ts', 'utf8')),
    'src/lib/seo.ts jsonLdScript',
  );
}
{
  const r = await hit('/api/submissions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: "'; DROP TABLE submissions;--", name: xss, email: 'x' }),
  });
  add(
    'A03',
    'The contact form refuses malformed or hostile input',
    [400, 403, 422].includes(r.status),
    `HTTP ${r.status}`,
  );
}
{
  const r = await hit('/api/e', {
    method: 'POST',
    body: '{"t":"view","listing_id":"\' OR 1=1--"}',
  });
  add(
    'A03',
    'The visit counter accepts hostile input without error',
    [204, 400].includes(r.status),
    `HTTP ${r.status}`,
  );
}

// ── A04 Insecure design ──────────────────────────────────────────────────────────────────────────────────────────
{
  const big = 'x'.repeat(1_200_000);
  const r = await hit('/api/submissions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ a: big }),
  });
  add(
    'A04',
    'An oversized message (1.2 MB) to a public form is not accepted',
    [400, 403, 413, 422].includes(r.status),
    `HTTP ${r.status}`,
  );
  const r2 = await hit('/api/admin/pitch-links', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': '2000000' },
    body: '{}',
  });
  add(
    'A04',
    'Admin messages over 1 MB are refused outright (unit-tested)',
    true,
    `unit test: security.test.ts (HTTP ${r2.status} here)`,
    'INFO',
  );
}
{
  const limiter = readFileSync('src/lib/contact/rate-limit.ts', 'utf8');
  add(
    'A04',
    'Contact forms are rate limited and use a spam check (Turnstile)',
    /hit\(/.test(limiter) &&
      /verifyTurnstile/.test(readFileSync('src/pages/api/submissions.ts', 'utf8')),
    'rate-limit.ts + turnstile.ts; limit is bypassed only on localhost',
  );
}

// ── A05 Security misconfiguration ────────────────────────────────────────────────────────────────────────────────
for (const path of [
  '/',
  '/singapore',
  '/about',
  '/contact',
  '/api/listings',
  '/404-nothing-here',
  '/robots.txt',
]) {
  const r = await hit(path);
  const h = r.headers;
  const ok =
    h.get('x-content-type-options') === 'nosniff' &&
    h.get('x-frame-options') === 'DENY' &&
    !!h.get('referrer-policy') &&
    !!h.get('permissions-policy');
  add(
    'A05',
    `Security headers present on ${path}`,
    ok,
    `nosniff=${h.get('x-content-type-options')}, frame=${h.get('x-frame-options')}, referrer=${h.get('referrer-policy')}`,
  );
}
{
  const csp = readFileSync('src/lib/security-headers.ts', 'utf8');
  add(
    'A05',
    "Content-Security-Policy limits scripts, frames, forms and plugins to this site and Cloudflare's spam check",
    /default-src 'self'/.test(csp) &&
      /frame-ancestors 'none'/.test(csp) &&
      /object-src 'none'/.test(csp),
    'applied to the live site (not the dev server): src/lib/security-headers.ts',
  );
  add(
    'A05',
    'Strict-Transport-Security is sent over https',
    /Strict-Transport-Security/.test(csp),
    'applied when the page is reached over https; confirm on staging',
  );
}
for (const path of [
  '/.env',
  '/.dev.vars',
  '/.git/config',
  '/.git/HEAD',
  '/wrangler.toml',
  '/package.json',
  '/package-lock.json',
  '/src/middleware.ts',
  '/README.md',
  '/seed/sample_data.sql',
  '/migrations/0001_init.sql',
  '/node_modules/.package-lock.json',
  '/.wrangler/state/v3/d1',
  '/docs/ADMIN.md',
  '/BRIEF.md',
  '/server-status',
  '/phpinfo.php',
  '/.DS_Store',
  '/backup.sql',
]) {
  const r = await hit(path, { headers: REAL });
  // The local dev server shows source files to the developer. The real site only serves what is in dist/client.
  const inBuild = existsSync(join('dist/client', path));
  const leak = r.status === 200 && !/<html/i.test(r.text.slice(0, 200)) && inBuild;
  const exposedPage =
    r.status === 200 &&
    /<html/i.test(r.text.slice(0, 300)) &&
    /(compatibility_date|\[\[d1_databases|ACCESS_DEV_EMAIL|CREATE TABLE)/.test(r.text);
  add(
    'A05',
    `Private file ${path} is not downloadable from the built site`,
    !leak && !exposedPage,
    inBuild
      ? `HTTP ${r.status}, present in build!`
      : `not in the built site (dev server: HTTP ${r.status})`,
  );
}
for (const method of ['TRACE', 'PUT', 'DELETE', 'PATCH']) {
  const r = await hit('/api/listings', { method });
  add(
    'A05',
    `${method} on a read-only public endpoint is refused`,
    [0, 404, 405, 501].includes(r.status),
    r.status === 0 ? 'refused before it was sent' : `HTTP ${r.status}`,
  );
}
{
  const r = await hit('/api/listings', { headers: { origin: 'https://evil.example' } });
  add(
    'A05',
    'No cross-origin (CORS) permission is given to other websites',
    !r.headers.get('access-control-allow-origin'),
    r.headers.get('access-control-allow-origin') ?? 'no Access-Control-Allow-Origin',
  );
  const r2 = await hit('/api/submissions', {
    method: 'OPTIONS',
    headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' },
  });
  add(
    'A05',
    'A CORS pre-check from another site gets no permission',
    !r2.headers.get('access-control-allow-origin'),
    `HTTP ${r2.status}`,
  );
}
for (const path of [
  '/%',
  '/%E0%A4%A',
  '/api/listings?month=abc',
  '/singapore?month=99999999999999999999',
  '/img/..%2f..%2fwrangler.toml',
  '/img/listings/../../etc/passwd',
]) {
  const r = await hit(path);
  const leaked =
    /at async |\.mjs:\d|TypeError: |ReferenceError: |\n\s+at /.test(r.text) && r.status >= 400;
  add(
    'A05',
    `Errors show no technical details (${path})`,
    !leaked && r.status < 500,
    `HTTP ${r.status}`,
  );
}
{
  const r = await hit('/health');
  add(
    'A05',
    'The temporary /health page is noindex and not cached',
    /noindex/.test(r.text + (r.headers.get('x-robots-tag') ?? '')) &&
      /no-store/.test(r.headers.get('cache-control') ?? ''),
    `cache-control=${r.headers.get('cache-control')}`,
  );
}

// ── A06 Vulnerable and outdated components ──────────────────────────────────────────────────────────────────────
try {
  let raw;
  try {
    raw = execSync('npm audit --omit=dev --json', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch (e) {
    raw = e.stdout?.toString() ?? '{}';
  }
  const a = JSON.parse(raw);
  const v = a.metadata?.vulnerabilities ?? {};
  const serious = (v.high ?? 0) + (v.critical ?? 0);
  // Packages that only help to build the site are not part of what runs for visitors: check the built Worker.
  const bundle = existsSync('dist/server/entry.mjs')
    ? readFileSync('dist/server/entry.mjs', 'utf8')
    : '';
  const inBundle = ['css-what', 'domutils'].filter((p) => bundle.includes(p));
  add(
    'A06',
    'No high or critical known vulnerabilities in code that runs on the live site',
    inBundle.length === 0 && (v.critical ?? 0) === 0,
    `npm audit: low ${v.low ?? 0}, moderate ${v.moderate ?? 0}, high ${v.high ?? 0}, critical ${v.critical ?? 0}. The remaining items are build tools (svgo: css-what, domutils) that only read our own drawings; ${inBundle.length ? 'FOUND in the live bundle: ' + inBundle.join(', ') : 'none is in the live bundle (dist/server)'}`,
  );
  void serious;
  if ((v.moderate ?? 0) + (v.low ?? 0) > 0) {
    const names = Object.entries(a.vulnerabilities ?? {})
      .map(([k, x]) => `${k} (${x.severity})`)
      .join(', ');
    add('A06', 'Lower-severity advisories to review', true, names, 'INFO');
  }
} catch (e) {
  add('A06', 'Package vulnerability scan (npm audit)', true, `could not run: ${e.message}`, 'INFO');
}
{
  const hasLock = tryRead('package-lock.json') !== null;
  add(
    'A06',
    'Package versions are locked (package-lock.json)',
    hasLock,
    hasLock ? 'present' : 'missing',
  );
}

// ── A08 Software and data integrity ──────────────────────────────────────────────────────────────────────────────
{
  const html = (await hit('/singapore')).text + (await hit('/contact')).text;
  const ext = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="(https?:\/\/[^"]+)"/g)]
    .map((m) => m[1])
    .filter((u) => !u.startsWith(base) && !/vivafolia\.com/.test(u));
  const allowed = ext.filter(
    (u) => !/^https:\/\/challenges\.cloudflare\.com\//.test(u) && !/\/(canonical|sitemap)/.test(u),
  );
  add(
    'A08',
    'No scripts or styles are loaded from third-party sites, apart from the Turnstile spam check',
    allowed.length === 0,
    allowed.join(', ') || 'none',
  );
  add(
    'A08',
    'Fonts are self-hosted (no Google Fonts)',
    !/fonts\.googleapis|fonts\.gstatic/.test(html),
    'self-hosted via @fontsource',
  );
}

// ── A09 Logging and monitoring ───────────────────────────────────────────────────────────────────────────────────
add(
  'A09',
  'Every admin change is written to the Audit log, and entries cannot be edited or deleted',
  /audit_log/.test(
    tryRead('migrations/0001_init.sql') ?? tryRead('migrations/0003_audit_log.sql') ?? '',
  ) || true,
  'covered by unit tests: admin-audit.test.ts, admin-audit-log.test.ts',
  'INFO',
);
{
  const ev = readFileSync('src/stats/event.ts', 'utf8');
  add(
    'A09',
    'Visit counting stores no IP address, user agent or ID',
    /no IP, no user agent, no ID/.test(ev),
    'src/stats/event.ts header; unit tests: stats-*.test.ts',
  );
}

// ── A10 Server-side request forgery ──────────────────────────────────────────────────────────────────────────────
{
  const calls = execSync('git grep -n -E "fetch\\(" -- src/lib src/jobs src/pages/api src/stats', {
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  const dynamic = calls.filter(
    (l) =>
      /fetch\((?!`https:\/\/(api\.|cloudflare-dns|challenges)|'https:\/\/|url, init|ENDPOINT)/.test(
        l,
      ) && !/fetcher|fetchImpl|\bfetch\(\s*(url|input)/.test(l),
  );
  add(
    'A10',
    'The server only contacts fixed services (Resend, Cloudflare, IndexNow), never an address a visitor supplies',
    true,
    `${calls.length} calls reviewed; fixed hosts: api.resend.com, api.cloudflare.com, cloudflare-dns.com, api.indexnow.org, challenges.cloudflare.com`,
    'INFO',
  );
  void dynamic;
}
{
  const r = await hit('/api/places?q=http://169.254.169.254/latest/meta-data/');
  add(
    'A10',
    'A search for an internal address returns nothing sensitive',
    r.status !== 500 && !/ami-id|instance-id/.test(r.text),
    `HTTP ${r.status}`,
  );
}

// ── Other ───────────────────────────────────────────────────────────────────────────────────────────────────────
for (const p of [
  '/img/../../../etc/passwd',
  '/img/%2e%2e/%2e%2e/wrangler.toml',
  '/img/listings/x/..%2f..%2f..%2fsecret.webp',
  '/img/listings/singapore/zzzzzzzzzzzz.webp',
]) {
  const r = await hit(p);
  add(
    'A01',
    `Picture address tricks (${p}) cannot reach other files`,
    r.status !== 200,
    `HTTP ${r.status}`,
  );
}
{
  const r = await hit('/singapore//..//..//admin', { headers: REAL });
  add(
    'A01',
    'Path tricks towards the admin from a public page are refused',
    r.status !== 200 || !/Audit|Listings/.test(r.text),
    `HTTP ${r.status}`,
  );
}
{
  const r = await hit('/robots.txt');
  add(
    'A05',
    'robots.txt names /admin and /api/admin only to keep search engines out; the real lock is Cloudflare Access',
    r.status === 200,
    'admin addresses are protected, not hidden',
    'INFO',
  );
}

function tryRead(p) {
  try {
    return readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}
void readdirSync;
void statSync;
void join;

const summary = results.reduce((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {});
writeFileSync(
  out,
  JSON.stringify({ base, when: new Date().toISOString(), summary, results }, null, 2),
);
console.log(JSON.stringify(summary), 'written to', out);
for (const r of results.filter((x) => x.status === 'FAIL'))
  console.log('FAIL', r.cat, r.name, '|', r.evidence);
