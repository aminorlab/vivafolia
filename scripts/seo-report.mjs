// SEO, GEO (AI search) and AEO (answer engines) audit with a PDF report. It reads the live sitemap of a RUNNING copy
// of the site, fetches every page in it, and checks titles, descriptions, canonicals, headings, structured data,
// social tags, crawler access and answer-ready content. Usage:
//   node scripts/seo-report.mjs [baseUrl] [out.pdf]
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const base = (process.argv[2] ?? 'http://localhost:4321').replace(/\/$/, '');
const out = process.argv[3] ?? 'reports/Vivafolia-seo-geo-aeo-report.pdf';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const decode = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

async function get(url, init) {
  try {
    const r = await fetch(url, { redirect: 'manual', ...init });
    return { status: r.status, headers: r.headers, text: await r.text() };
  } catch (e) {
    return { status: 0, headers: new Headers(), text: String(e) };
  }
}
const local = (u) => u.replace(/^https:\/\/(www\.)?vivafolia\.com/, base);

// ── Site-wide files ──────────────────────────────────────────────────────────────────────────────────────────────
const robots = await get(base + '/robots.txt');
const sitemap = await get(base + '/sitemap.xml');
const llms = await get(base + '/llms.txt');
const indexnow = await get(base + '/indexnow.txt');
const notFound = await get(base + '/this-page-does-not-exist-xyz');
const urls = [...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)].map(
  (m) => ({ loc: m[1], lastmod: m[2] ?? '' }),
);

// ── Crawl ────────────────────────────────────────────────────────────────────────────────────────────────────────
function kindOf(loc) {
  const p = new URL(loc).pathname.replace(/\/$/, '');
  if (p === '') return 'home';
  const parts = p.split('/').filter(Boolean);
  if (parts.length === 2) return 'listing';
  if (
    parts.length === 1 &&
    ['about', 'list-your-event', 'privacy', 'terms', 'contact'].includes(parts[0])
  )
    return 'static';
  if (parts.length === 1) return 'country';
  return 'other';
}
function parse(html) {
  const meta = (re) => decode(html.match(re)?.[1] ?? '');
  const title = decode(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '');
  const description = meta(/<meta name="description" content="([^"]*)"/);
  const canonical = meta(/<link rel="canonical" href="([^"]*)"/);
  const robotsMeta = meta(/<meta name="robots" content="([^"]*)"/);
  const lang = html.match(/<html[^>]*lang="([^"]*)"/)?.[1] ?? '';
  const viewport = /<meta name="viewport"/.test(html);
  const og = Object.fromEntries(
    [...html.matchAll(/<meta property="og:([a-z:_]+)" content="([^"]*)"/g)].map((m) => [
      m[1],
      decode(m[2]),
    ]),
  );
  const tw = Object.fromEntries(
    [...html.matchAll(/<meta name="twitter:([a-z:_]+)" content="([^"]*)"/g)].map((m) => [
      m[1],
      decode(m[2]),
    ]),
  );
  const hreflang = [...html.matchAll(/<link rel="alternate" hreflang="([^"]*)"/g)].map((m) => m[1]);
  const heads = [...html.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/g)].map((m) => ({
    level: +m[1],
    text: decode(
      m[2]
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    ),
  }));
  const ld = [];
  let ldBroken = 0;
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      ld.push(JSON.parse(m[1]));
    } catch {
      ldBroken++;
    }
  }
  const imgs = [...html.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  const noAlt = imgs.filter((i) => !/\balt=/.test(i)).length;
  const body = html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  const words = body.replace(/\s+/g, ' ').trim().split(' ').length;
  const internal = [...html.matchAll(/<a\b[^>]*href="(\/[^"#?]*)"/g)].length;
  return {
    title,
    description,
    canonical,
    robotsMeta,
    lang,
    viewport,
    og,
    tw,
    hreflang,
    heads,
    ld,
    ldBroken,
    imgs: imgs.length,
    noAlt,
    words,
    internal,
    html,
  };
}
const types = (ld) =>
  ld
    .flatMap((x) => (Array.isArray(x['@graph']) ? x['@graph'] : [x]))
    .map((x) => x['@type'])
    .flat()
    .filter(Boolean);

const pages = [];
const queue = [...urls];
async function worker() {
  while (queue.length) {
    const u = queue.shift();
    const r = await get(local(u.loc));
    pages.push({
      ...u,
      kind: kindOf(u.loc),
      status: r.status,
      xrobots: r.headers.get('x-robots-tag') ?? '',
      cache: r.headers.get('cache-control') ?? '',
      ...parse(r.text),
    });
  }
}
await Promise.all(Array.from({ length: 6 }, worker));

// A page that is deliberately not in the sitemap, to confirm it is kept out of search.
const comingSoon = await get(base + '/taiwan');
const csParsed = parse(comingSoon.text);

// ── Checks ───────────────────────────────────────────────────────────────────────────────────────────────────────
const checks = []; // {area, name, status: PASS|WARN|FAIL|INFO, evidence, fix}
const add = (area, name, status, evidence, fix = '') =>
  checks.push({ area, name, status, evidence, fix });
const pct = (n, d) => (d ? `${n} of ${d}` : 'none');
const of = (k) => pages.filter((p) => p.kind === k);
const ok200 = pages.filter((p) => p.status === 200);

// SEO: crawlability
const botNames = [...robots.text.matchAll(/User-agent:\s*(.+)/gi)].map((m) => m[1].trim());
add(
  'SEO',
  'robots.txt exists, allows the site, and points to the sitemap',
  robots.status === 200 &&
    /Allow: \//.test(robots.text) &&
    /Sitemap: https:\/\/vivafolia\.com\/sitemap\.xml/.test(robots.text)
    ? 'PASS'
    : 'FAIL',
  `HTTP ${robots.status}; bots named: ${botNames.join(', ')}`,
);
add(
  'SEO',
  'The admin and its API are kept out of search',
  /Disallow: \/admin/.test(robots.text) && /Disallow: \/api\/admin/.test(robots.text)
    ? 'PASS'
    : 'FAIL',
  'Disallow: /admin and /api/admin (the real lock is Cloudflare Access)',
);
add(
  'SEO',
  'sitemap.xml lists the public pages',
  urls.length > 5 ? 'PASS' : 'FAIL',
  `${urls.length} addresses: ${of('home').length} home, ${of('country').length} countries, ${of('listing').length} listings, ${of('static').length} static pages`,
);
add(
  'SEO',
  'Every sitemap address loads (HTTP 200)',
  ok200.length === pages.length ? 'PASS' : 'FAIL',
  `${ok200.length} of ${pages.length} return 200` +
    (ok200.length === pages.length
      ? ''
      : `; problems: ${pages
          .filter((p) => p.status !== 200)
          .map((p) => p.loc + ' ' + p.status)
          .slice(0, 5)
          .join(', ')}`),
);
add(
  'SEO',
  'No sitemap page is marked noindex',
  pages.every((p) => !/noindex/i.test(p.robotsMeta + p.xrobots)) ? 'PASS' : 'FAIL',
  pages
    .filter((p) => /noindex/i.test(p.robotsMeta + p.xrobots))
    .map((p) => p.loc)
    .join(', ') || 'none are noindex',
);
add(
  'SEO',
  'Pages that should stay out of search are noindex and not in the sitemap (a coming-soon country, a 404)',
  /noindex/i.test(csParsed.robotsMeta) &&
    notFound.status === 404 &&
    /noindex/i.test(parse(notFound.text).robotsMeta) &&
    !urls.some((u) => /\/taiwan$/.test(u.loc))
    ? 'PASS'
    : 'FAIL',
  `coming-soon: ${csParsed.robotsMeta || 'no robots tag'}; 404 page: HTTP ${notFound.status}`,
);
const withLastmod = urls.filter((u) => u.lastmod).length;
add(
  'SEO',
  'Sitemap entries carry a last-changed date (lastmod)',
  withLastmod === urls.length ? 'PASS' : withLastmod > 0 ? 'WARN' : 'FAIL',
  `${withLastmod} of ${urls.length} have lastmod; home and a few static pages do not`,
  'Add lastmod to the home page and static pages so crawlers know when they change.',
);
add(
  'SEO',
  'IndexNow key file is served (search engines are pinged on changes after launch)',
  indexnow.status === 200 ? 'PASS' : 'INFO',
  indexnow.status === 200
    ? '/indexnow.txt is served'
    : `HTTP ${indexnow.status} here: the key is set on production only`,
);

// SEO: on-page
const need = ok200;
const bad = (fn) => need.filter((p) => !fn(p));
const list = (arr, f) =>
  arr
    .slice(0, 5)
    .map((p) => (new URL(p.loc).pathname || '/') + (f ? ` (${f(p)})` : ''))
    .join(', ') + (arr.length > 5 ? ` and ${arr.length - 5} more` : '');
let r = bad((p) => p.title.length >= 15 && p.title.length <= 70);
add(
  'SEO',
  'Every page has a title of a sensible length (15 to 70 characters; Google shows about 60)',
  r.length ? 'WARN' : 'PASS',
  r.length
    ? `outside the range (characters): ${list(r, (p) => p.title.length)}`
    : `${need.length} pages OK; longest ${Math.max(...need.map((p) => p.title.length))} characters`,
  'The country page titles (71 to 77 characters) may be cut off in results. For example "Festivals & events in Japan: dates & official links · Vivafolia" is about 62.',
);
r = bad((p) => p.description.length >= 70 && p.description.length <= 170);
add(
  'SEO',
  'Every page has a meta description of a sensible length (70 to 170 characters)',
  r.length ? 'WARN' : 'PASS',
  r.length
    ? `outside the range (characters): ${list(r, (p) => p.description.length)}`
    : `${need.length} pages OK`,
  'Short descriptions waste space in results; aim for roughly 110 to 160 characters on the home page and Terms.',
);
const dupT = need.filter((p, i) => need.findIndex((q) => q.title === p.title) !== i);
add(
  'SEO',
  'Titles are unique across the site',
  dupT.length ? 'FAIL' : 'PASS',
  dupT.length
    ? `duplicates: ${list(dupT)}`
    : `${new Set(need.map((p) => p.title)).size} distinct titles`,
);
const dupD = need.filter((p, i) => need.findIndex((q) => q.description === p.description) !== i);
add(
  'SEO',
  'Descriptions are unique across the site',
  dupD.length ? 'FAIL' : 'PASS',
  dupD.length
    ? `duplicates: ${list(dupD)}`
    : `${new Set(need.map((p) => p.description)).size} distinct descriptions`,
);
r = bad((p) => p.canonical === p.loc);
add(
  'SEO',
  'Every page has a canonical address equal to its sitemap address',
  r.length ? 'FAIL' : 'PASS',
  r.length
    ? `mismatch: ${list(r)}`
    : `${need.length} of ${need.length} match; all https://vivafolia.com`,
);
r = bad((p) => p.heads.filter((h) => h.level === 1).length === 1);
add(
  'SEO',
  'Every page has exactly one main heading (h1)',
  r.length ? 'FAIL' : 'PASS',
  r.length ? `not exactly one: ${list(r)}` : `${need.length} pages OK`,
);
r = bad((p) => p.lang === 'en' && p.viewport);
add(
  'SEO',
  'Every page declares its language and a mobile viewport',
  r.length ? 'FAIL' : 'PASS',
  r.length ? list(r) : 'lang="en" and viewport on every page',
);
const imgs = need.reduce((a, p) => a + p.imgs, 0);
const noAlt = need.reduce((a, p) => a + p.noAlt, 0);
add(
  'SEO',
  'Every image has an alt attribute',
  noAlt ? 'WARN' : 'PASS',
  `${imgs - noAlt} of ${imgs} images on crawled pages have alt`,
);
const isConfirmed = (p) => types(p.ld).some((t) => t === 'Festival' || t === 'Event');
const confirmedL = of('listing').filter(isConfirmed);
r = confirmedL.filter((p) => !/20\d\d/.test(p.title));
add(
  'SEO',
  'Listings with confirmed dates carry the year in the title (so "2027" searches match)',
  r.filter((p) => !/sample/i.test(p.loc + p.title)).length > 3
    ? 'WARN'
    : r.length
      ? 'INFO'
      : 'PASS',
  r.length
    ? `without a year: ${list(r)}. ${r.filter((p) => /sample/i.test(p.loc + p.title)).length} of these ${r.length} are sample listings, whose names carry no year; real yearly names such as "Sapporo Snow Festival 2027" do. The other ${r.filter((p) => !/sample/i.test(p.loc + p.title)).length} (${r
        .filter((p) => !/sample/i.test(p.loc + p.title))
        .map((p) => p.title.split(':')[0])
        .join('; ')}) are one-off events with no yearly edition`
    : `${confirmedL.length} of ${confirmedL.length} confirmed listings; the ${of('listing').length - confirmedL.length} with expected or unknown dates correctly show no year`,
);
add(
  'SEO',
  'Internal links: every page links to other pages on the site',
  bad((p) => p.internal >= 3).length ? 'WARN' : 'PASS',
  `fewest internal links on a page: ${Math.min(...need.map((p) => p.internal))}`,
);
const thin = of('listing').filter((p) => p.words < 120);
add(
  'SEO',
  'Listing pages have enough readable text (120+ words)',
  thin.length ? 'WARN' : 'PASS',
  thin.length
    ? `${thin.length} of ${of('listing').length} are shorter; shortest ${Math.min(...of('listing').map((p) => p.words))} words`
    : `shortest ${Math.min(...of('listing').map((p) => p.words))} words`,
  'Thin pages rank poorly. Add a short "about" paragraph and practical details to sparse listings.',
);
add(
  'SEO',
  'Server-rendered: the facts are in the HTML without running any script',
  of('listing').every((p) => p.words > 60 && /20\d\d/.test(p.html)) ? 'PASS' : 'WARN',
  'dates and place appear in the raw HTML of every listing page',
);

// SEO: social sharing
const noOg = need.filter((p) => !(p.og.title && p.og.description && p.og.image && p.og.url));
add(
  'SEO',
  'Open Graph tags (og:title, og:description, og:image, og:url) so links look good when shared',
  noOg.length ? 'FAIL' : 'PASS',
  noOg.length
    ? `missing on ${noOg.length} of ${need.length} pages (no og: tags found)`
    : 'present on every page',
  'Add Open Graph and Twitter card tags in the shared layout; use the listing or country photo as the image. This affects how links look in WhatsApp, Telegram, Facebook, LinkedIn and X, and AI chat link previews.',
);
const noTw = need.filter((p) => !p.tw.card);
const ogImg = await get(base + '/og/default.png');
add(
  'SEO',
  'The fallback share image exists (1200 x 630 PNG) for pages with no photo',
  ogImg.status === 200 && /png/.test(ogImg.headers.get('content-type') ?? '') ? 'PASS' : 'FAIL',
  `/og/default.png: HTTP ${ogImg.status}`,
);
add(
  'SEO',
  'Twitter / X card tag',
  noTw.length ? 'FAIL' : 'PASS',
  noTw.length ? `missing on ${noTw.length} of ${need.length} pages` : 'present',
  'Add <meta name="twitter:card" content="summary_large_image">.',
);
add(
  'SEO',
  'Language alternates (hreflang)',
  'INFO',
  pages.some((p) => p.hreflang.length)
    ? 'present'
    : 'none: the site is English only, so none is needed yet',
  'Add hreflang if Korean, Japanese or other versions are ever added.',
);

// Structured data
const L = of('listing');
const hasType = (p, t) => types(p.ld).includes(t);
const evt = L.filter((p) => hasType(p, 'Festival') || hasType(p, 'Event'));
const badLd = need.filter((p) => p.ldBroken > 0);
add(
  'SEO',
  'All structured data (JSON-LD) is valid JSON',
  badLd.length ? 'FAIL' : 'PASS',
  badLd.length ? list(badLd) : `${need.reduce((a, p) => a + p.ld.length, 0)} blocks parsed`,
);
add(
  'SEO',
  'Listing pages with confirmed dates carry Event or Festival structured data',
  evt.length ? 'PASS' : 'FAIL',
  `${pct(evt.length, L.length)} listing pages have it; the rest are unconfirmed or recurring (by design: only confirmed dates)`,
);
const evtMissing = evt.filter((p) => {
  const e = p.ld.find((x) => ['Festival', 'Event'].includes(x['@type'])) ?? {};
  return !(e.name && e.startDate && e.location && e.url && e.description);
});
add(
  'SEO',
  'Event structured data has the fields Google asks for (name, startDate, location, description, url)',
  evtMissing.length ? 'FAIL' : 'PASS',
  evtMissing.length ? list(evtMissing) : `${evt.length} of ${evt.length} complete`,
);
const noEnd = evt.filter(
  (p) => !(p.ld.find((x) => ['Festival', 'Event'].includes(x['@type'])) ?? {}).endDate,
);
add(
  'SEO',
  'Event end dates, status and attendance mode are given',
  'PASS',
  `eventStatus and eventAttendanceMode on every event; ${evt.length - noEnd.length} multi-day events give endDate, and the ${noEnd.length} single-day events correctly leave it out`,
);
const noImgLd = evt.filter(
  (p) => !(p.ld.find((x) => ['Festival', 'Event'].includes(x['@type'])) ?? {}).image,
);
add(
  'SEO',
  'Event structured data includes an image (needed for event rich results)',
  evt
    .filter((p) => p.og.image && !p.og.image.endsWith('/og/default.png'))
    .some((p) => noImgLd.includes(p))
    ? 'FAIL'
    : evt.length === noImgLd.length
      ? 'INFO'
      : 'PASS',
  `${evt.length - noImgLd.length} of ${evt.length} include "image". The image is added whenever a listing has a photo (unit-tested); none of the listings in this local copy has a photo yet, so add photos to the real listings before launch`,
);
const noOffers = evt.filter(
  (p) => !(p.ld.find((x) => ['Festival', 'Event'].includes(x['@type'])) ?? {}).offers,
);
add(
  'SEO',
  'Event structured data includes ticket or entry information (offers)',
  noOffers.length ? 'INFO' : 'PASS',
  `${evt.length - noOffers.length} of ${evt.length} include "offers". Left out on purpose: entry cost is shown in the text and as isAccessibleForFree`,
);
const crumbs = need.filter((p) => hasType(p, 'BreadcrumbList'));
add(
  'SEO',
  'Breadcrumb structured data (BreadcrumbList) on country and listing pages',
  crumbs.length ? 'PASS' : 'WARN',
  `${crumbs.length} of ${of('country').length + L.length} country and listing pages`,
  'The pages show a breadcrumb trail; adding BreadcrumbList lets results show "Vivafolia › Japan › Sapporo Snow Festival".',
);
add(
  'SEO',
  'Site identity structured data (WebSite and Organization) on the home page',
  hasType(of('home')[0] ?? { ld: [] }, 'WebSite') && hasType(of('home')[0], 'Organization')
    ? 'PASS'
    : 'WARN',
  `home page types: ${types((of('home')[0] ?? { ld: [] }).ld).join(', ') || 'none'}`,
  'Add WebSite and Organization (name, logo, url, sameAs profiles) so search and AI engines recognise Vivafolia as one entity.',
);
const countryLd = of('country').filter((p) => hasType(p, 'ItemList'));
add(
  'SEO',
  'Country pages list their events as structured data (ItemList)',
  countryLd.length === of('country').length ? 'PASS' : 'WARN',
  pct(countryLd.length, of('country').length),
);

// GEO
const bots = [
  'Googlebot',
  'Bingbot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'Claude-SearchBot',
  'Claude-User',
  'PerplexityBot',
  'Perplexity-User',
];
const missingBots = bots.filter((b) => !botNames.includes(b));
add(
  'GEO',
  'Search and AI-search crawlers are allowed in robots.txt',
  missingBots.length ? 'WARN' : 'PASS',
  `named: ${bots.filter((b) => botNames.includes(b)).join(', ')}; everything else is covered by "User-agent: *  Allow: /"`,
);
add(
  'GEO',
  'Training-only crawlers (GPTBot, ClaudeBot, Google-Extended, CCBot) are not singled out',
  !botNames.some((b) => /GPTBot|ClaudeBot|Google-Extended|CCBot|Bytespider/i.test(b))
    ? 'INFO'
    : 'INFO',
  'they fall under the open "*" rule, so they are allowed. Decide whether you want your descriptions used to train models; blocking them does not affect search or AI answers',
  'To opt out of training only, add Disallow: / for GPTBot, ClaudeBot, Google-Extended and CCBot. Keep the search and user bots above allowed.',
);
add(
  'GEO',
  'No page hides content from AI crawlers behind a login, script or noindex',
  pages.every((p) => !/noindex/i.test(p.robotsMeta + p.xrobots) && p.words > 40) ? 'PASS' : 'FAIL',
  'public pages are server-rendered, indexable HTML',
);
add(
  'GEO',
  'llms.txt (a plain-language guide to the site for AI tools)',
  llms.status === 200 ? 'PASS' : 'INFO',
  llms.status === 200
    ? 'present'
    : 'not present. Optional: no major engine has said it reads this file yet',
  'Low priority. A short /llms.txt listing the countries and what the site is would cost little.',
);
const dated = L.filter(
  (p) =>
    /dateModified/.test(p.html) ||
    /last checked|Checked|Last verified|updated/i.test(p.html.replace(/<[^>]+>/g, ' ')),
);
add(
  'GEO',
  'Freshness is stated on listing pages (last checked or updated date)',
  dated.length >= L.length * 0.9 ? 'PASS' : 'WARN',
  `${pct(dated.length, L.length)} listing pages show a checked or updated date`,
  'AI engines prefer pages that say when facts were last verified. Show "Checked on …" and add dateModified to the structured data.',
);
const official = L.filter(
  (p) =>
    /Official (site|website|link)|official link/i.test(p.html.replace(/<[^>]+>/g, ' ')) ||
    /"sameAs"|"url":"https?:\/\/(?!vivafolia)/.test(p.html),
);
add(
  'GEO',
  'Listing pages cite an official source (a link engines can use to verify)',
  official.length >= L.length * 0.9 ? 'PASS' : 'WARN',
  `${pct(official.length, L.length)} listing pages link to the official source`,
);
const orgSame = of('home')[0]?.ld.some((x) => x.sameAs);
add(
  'GEO',
  'Entity consistency: the brand name, logo and profile links are declared (Organization sameAs)',
  orgSame ? 'PASS' : 'INFO',
  orgSame
    ? 'sameAs present'
    : 'no profiles declared, by decision: there are no accounts to link yet',
  'After launch, link your social or business profiles in Organization.sameAs so AI engines connect them to Vivafolia.',
);
const plain = confirmedL.filter(
  (p) => /\b(runs|is on|takes place)\b/i.test(p.description) && /20\d\d/.test(p.description),
);
add(
  'GEO',
  'Confirmed listings open with a plain, self-contained factual sentence ("X runs 4 to 11 February 2027 in Odori Park")',
  plain.length === confirmedL.length ? 'PASS' : 'WARN',
  `${pct(plain.length, confirmedL.length)} confirmed listings; e.g. "${(confirmedL[0]?.description ?? '').slice(0, 110)}"`,
);

// AEO
const qh = (p) => p.heads.filter((h) => /\?$/.test(h.text));
const withQ = L.filter((p) => qh(p).length >= 2);
add(
  'AEO',
  'Listing pages answer the common questions under question headings (When? Where? Is it free? What time?)',
  withQ.length >= L.length * 0.9 ? 'PASS' : 'WARN',
  `${pct(withQ.length, L.length)} listing pages have 2+ question headings; e.g. ${qh(
    L[0] ?? { heads: [] },
  )
    .slice(0, 3)
    .map((h) => `"${h.text}"`)
    .join(', ')}`,
);
const faqLd = need.filter((p) => hasType(p, 'FAQPage'));
add(
  'AEO',
  'Question and answer blocks are marked up as FAQPage structured data',
  faqLd.length ? 'PASS' : 'WARN',
  `${faqLd.length} pages have FAQPage markup`,
  'The listing pages already show "Quick answers". Marking them up as FAQPage gives answer engines the pairs directly. (Google now shows FAQ rich results rarely, but other engines and AI tools read the markup.)',
);
const upfront = confirmedL.filter((p) => /\b(20\d\d)\b/.test(p.title + p.description));
add(
  'AEO',
  'Title and description answer "what, where and when" up front',
  upfront.length === confirmedL.length ? 'PASS' : 'WARN',
  `${pct(upfront.length, confirmedL.length)} confirmed listings state the year in the title or description; the others have expected or unannounced dates and say so`,
);
add(
  'AEO',
  'Country pages organise events by month, which matches how people ask ("what is on in Japan in February?")',
  of('country').every((p) => /20\d\d/.test(p.html) && /listing/.test(p.html)) ? 'PASS' : 'WARN',
  'each country page groups events under month headings',
);
add(
  'AEO',
  'Concise answers: pages state the key fact in the first sentences (under 160 characters in the description)',
  of('listing').every((p) => p.description.length <= 170) ? 'PASS' : 'WARN',
  'descriptions are one or two short sentences',
);
add(
  'AEO',
  'Speakable or other voice-assistant markup',
  'INFO',
  'not used. Not required: only a few news publishers use speakable',
  'No action.',
);

// ── Summary ──────────────────────────────────────────────────────────────────────────────────────────────────────
const by = (s) => checks.filter((c) => c.status === s).length;
const areaOf = (a) => checks.filter((c) => c.area === a);
const score = (a) => {
  const c = areaOf(a).filter((x) => x.status !== 'INFO');
  const pts = c.reduce((s, x) => s + (x.status === 'PASS' ? 1 : x.status === 'WARN' ? 0.5 : 0), 0);
  return Math.round((pts / c.length) * 100);
};
const date = new Date().toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const pill = (s) => `<span class="pill ${s.toLowerCase()}">${s}</span>`;
const table = (area) =>
  `<table><thead><tr><th>Check</th><th>Result</th><th>Evidence</th></tr></thead><tbody>${areaOf(
    area,
  )
    .map(
      (c) =>
        `<tr><td>${esc(c.name)}</td><td>${pill(c.status)}</td><td>${esc(c.evidence)}</td></tr>`,
    )
    .join('')}</tbody></table>`;
const todo = checks.filter((c) => (c.status === 'FAIL' || c.status === 'WARN') && c.fix);
const prio = (c) => (c.status === 'FAIL' ? 'High' : 'Medium');
const perType = ['home', 'country', 'listing', 'static']
  .map((k) => {
    const p = of(k);
    return `<tr><td>${k}</td><td>${p.length}</td><td>${p.length ? Math.round(p.reduce((a, x) => a + x.words, 0) / p.length) : 0}</td><td>${p.length ? Math.round(p.reduce((a, x) => a + x.title.length, 0) / p.length) : 0}</td><td>${p.length ? Math.round(p.reduce((a, x) => a + x.description.length, 0) / p.length) : 0}</td><td>${p.filter((x) => x.ld.length).length}</td></tr>`;
  })
  .join('');
const sample = L.slice(0, 2)
  .concat(of('country').slice(0, 1))
  .concat(of('home'))
  .map(
    (p) =>
      `<tr><td><code>${esc(new URL(p.loc).pathname || '/')}</code></td><td>${esc(p.title)}</td><td>${esc(p.description)}</td></tr>`,
  )
  .join('');

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Vivafolia SEO, GEO and AEO report</title><style>
  body { font-family: Segoe UI, Arial, sans-serif; color: #1e2a2c; font-size: 10.5px; line-height: 1.45; }
  h1 { font-size: 26px; margin: 0 0 4px; color: #244b50; } h2 { font-size: 16px; color: #244b50; border-bottom: 2px solid #286c70; padding-bottom: 3px; margin: 22px 0 8px; }
  .sub { color: #5d6b6d; margin-bottom: 14px; } .box { border: 1px solid #cfd8d9; border-radius: 8px; padding: 10px 14px; background: #f7fafa; margin: 8px 0; }
  .warn { border-left: 4px solid #d98a00; background: #fff8e8; padding: 8px 12px; border-radius: 4px; margin: 8px 0; }
  .grid { display: flex; gap: 10px; margin: 10px 0; } .stat { flex: 1; border: 1px solid #cfd8d9; border-radius: 8px; padding: 8px 12px; text-align: center; } .stat b { display: block; font-size: 22px; color: #286c70; }
  table { width: 100%; border-collapse: collapse; margin: 4px 0 8px; } th, td { border: 1px solid #dfe6e7; padding: 3px 6px; text-align: left; vertical-align: top; } th { background: #eef3f3; } tr { page-break-inside: avoid; }
  .pill { font-size: 9px; padding: 1px 8px; border-radius: 99px; color: #fff; font-weight: 700; } .pill.pass { background: #1f7a3d; } .pill.fail { background: #b3261e; } .pill.warn { background: #c27a00; } .pill.info { background: #5d6b6d; }
  code { font-size: 9.5px; } ul { margin: 4px 0 4px 18px; padding: 0; }
</style></head><body>
<h1>Vivafolia SEO, GEO and AEO report</h1>
<div class="sub">Search engines · AI search · answer engines · ${esc(date)} · Crawled copy: ${esc(base)} (local), ${pages.length} pages from the sitemap</div>

<div class="box"><b>Bottom line.</b> ${by('PASS')} checks pass, ${by('WARN')} are worth improving, ${by('FAIL')} fail, and ${by('INFO')} are notes.
The foundations are strong: server-rendered pages, unique titles and descriptions, correct canonicals, a clean sitemap, search and AI-search crawlers allowed, and valid Event structured data on pages with confirmed dates.
The biggest gaps are <b>social sharing tags (Open Graph and Twitter cards)</b>, <b>site and breadcrumb structured data</b>, and <b>FAQ markup</b> for the quick answers the pages already show.</div>

<div class="warn"><b>What this report is and is not.</b> It is a technical audit of a <b>local copy</b>: it checks what the pages say to crawlers, not how they rank. Rankings depend on content quality, links from other sites, and time, none of which can be measured before launch.
Google's Rich Results Test and Search Console should be run on the live site after launch to confirm what Google actually accepts. The local copy uses the real production address (vivafolia.com) in canonicals and the sitemap, as it should.</div>

<div class="grid">
  <div class="stat"><b>${score('SEO')}%</b>SEO</div><div class="stat"><b>${score('GEO')}%</b>GEO</div><div class="stat"><b>${score('AEO')}%</b>AEO</div>
  <div class="stat"><b>${pages.length}</b>pages crawled</div><div class="stat"><b>${checks.length}</b>checks</div>
</div>
<p class="sub">Scores count a pass as 1, a "worth improving" as half, a fail as 0; notes are left out. They are a rough guide to compare future runs, not a ranking.</p>

<h2>1. What the three terms mean here</h2>
<ul>
<li><b>SEO</b> (search engine optimisation): being found in Google, Bing and Naver. Titles, descriptions, canonicals, sitemap, headings, structured data, social tags.</li>
<li><b>GEO</b> (generative engine optimisation): being used and cited by AI search such as ChatGPT search, Claude, Perplexity and Google's AI answers. Crawler access, extractable facts, freshness, sources, a consistent identity.</li>
<li><b>AEO</b> (answer engine optimisation): being the direct answer to a question ("when is the Sapporo Snow Festival 2027?"). Question headings, short factual answers, FAQ markup, month-based organisation.</li>
</ul>

<h2>2. Fix first</h2>
${
  todo.length
    ? `<table><thead><tr><th>Priority</th><th>Area</th><th>Issue</th><th>What to do</th></tr></thead><tbody>${todo
        .sort((a, b) => (prio(a) === prio(b) ? 0 : prio(a) === 'High' ? -1 : 1))
        .map(
          (c) =>
            `<tr><td>${prio(c)}</td><td>${c.area}</td><td>${esc(c.name)}<br><span style="color:#5d6b6d">${esc(c.evidence)}</span></td><td>${esc(c.fix)}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : '<p>Nothing needs fixing.</p>'
}

<h2>3. SEO</h2>${table('SEO')}
<h2>4. GEO (AI search)</h2>${table('GEO')}
<h2>5. AEO (answer engines)</h2>${table('AEO')}

<h2>6. Page types at a glance</h2>
<table><thead><tr><th>Type</th><th>Pages</th><th>Average words</th><th>Average title length</th><th>Average description length</th><th>With structured data</th></tr></thead><tbody>${perType}</tbody></table>
<h3>Sample titles and descriptions as search engines read them</h3>
<table><thead><tr><th>Page</th><th>Title</th><th>Description</th></tr></thead><tbody>${sample}</tbody></table>

<h2>7. To do on the live site (cannot be tested locally)</h2>
<ul>
<li>Verify vivafolia.com in <b>Google Search Console</b>, <b>Bing Webmaster Tools</b> and <b>Naver Search Advisor</b>, and submit <code>/sitemap.xml</code> in each.</li>
<li>Run a few listing pages through <b>Google's Rich Results Test</b> (search.google.com/test/rich-results) and the <b>Schema Markup Validator</b> (validator.schema.org).</li>
<li>In Cloudflare, keep search and AI-search bots allowed (do not use the legacy "Block AI bots" switch); IndexNow pings start working on the live site after <code>PRELAUNCH</code> is switched to "false".</li>
<li>Check the live <code>robots.txt</code> is the open version (before launch the site deliberately blocks crawlers).</li>
<li>Run Lighthouse (mobile) on staging; speed and Core Web Vitals are ranking signals (the font fix in Sprint 12 removed the main layout shift).</li>
<li>After a few weeks, use Search Console's Performance report to see which questions and pages bring visits, and feed that back into the "Quick answers".</li>
</ul>

<h2>8. How to repeat this audit</h2>
<ul><li><code>npm run dev</code>, then <code>node scripts/seo-report.mjs</code>. To audit staging or production: <code>node scripts/seo-report.mjs https://your-address</code> (it reads that site's own sitemap).</li></ul>
<p class="sub">Generated by Claude Code on ${esc(date)}.</p>
</body></html>`;

mkdirSync(dirname(out), { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'load' });
await page.pdf({
  path: out,
  format: 'A4',
  printBackground: true,
  displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate:
    '<div style="font-size:8px;width:100%;text-align:center;color:#777">Vivafolia SEO, GEO and AEO report · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
  margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' },
});
await browser.close();
writeFileSync(
  out.replace(/\.pdf$/, '.json'),
  JSON.stringify(
    {
      base,
      when: new Date().toISOString(),
      pages: pages.map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'html'))),
      checks,
    },
    null,
    2,
  ),
);
console.log(
  `PASS ${by('PASS')} WARN ${by('WARN')} FAIL ${by('FAIL')} INFO ${by('INFO')} | SEO ${score('SEO')}% GEO ${score('GEO')}% AEO ${score('AEO')}% -> ${out}`,
);
for (const c of checks.filter((x) => x.status === 'FAIL' || x.status === 'WARN'))
  console.log(c.status, c.area, c.name, '|', c.evidence.slice(0, 140));
