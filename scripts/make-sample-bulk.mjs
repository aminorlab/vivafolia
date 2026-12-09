// Writes seed/sample_bulk.sql: 82 made-up listings, every name ending "(sample)", for testing a list of 100+
// (18 from seed/sample_data.sql + 82 = 100). Loaded into LOCAL and STAGING only, never production.
// Deterministic: running it again writes the same file. Run with: node scripts/make-sample-bulk.mjs
import { writeFileSync } from 'node:fs';

const COUNT = 82;
let seed = 20261207;
const rnd = () => {
  // mulberry32: a tiny, repeatable random number generator
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(rnd() * list.length)];
const esc = (s) => String(s).replace(/'/g, "''");

// [country id, weight, tz-free places as [locality, admin area, venue]]
const PLACES = {
  sg: [
    ['Singapore', '', 'Marina Bay'],
    ['Singapore', '', 'Chinatown'],
    ['Singapore', '', 'Little India'],
    ['Singapore', '', 'Sentosa'],
    ['Singapore', '', 'East Coast Park'],
  ],
  my: [
    ['Kuala Lumpur', '', 'Merdeka Square'],
    ['George Town', 'Penang', 'Armenian Street'],
    ['Kuching', 'Sarawak', 'Waterfront'],
    ['Malacca', 'Malacca', 'Jonker Street'],
    ['Johor Bahru', 'Johor', 'City Square'],
  ],
  th: [
    ['Bangkok', '', 'Lumphini Park'],
    ['Chiang Mai', '', 'Old City'],
    ['Phuket', 'Phuket', 'Old Town'],
    ['Ayutthaya', '', 'Historical Park'],
    ['Pai', 'Mae Hong Son', 'Walking Street'],
  ],
  kr: [
    ['Seoul', '', 'Han River Park'],
    ['Busan', '', 'Haeundae Beach'],
    ['Jeju', 'Jeju', 'Hallasan Foothills'],
    ['Jeonju', 'Jeonbuk', 'Hanok Village'],
    ['Gangneung', 'Gangwon', 'Gyeongpo Lake'],
  ],
  jp: [
    ['Tokyo', '', 'Ueno Park'],
    ['Kyoto', '', 'Gion'],
    ['Osaka', '', 'Dotonbori'],
    ['Sapporo', 'Hokkaido', 'Odori Park'],
    ['Nara', '', 'Nara Park'],
  ],
};
const WEIGHTS = [
  ['sg', 22],
  ['my', 14],
  ['th', 16],
  ['kr', 14],
  ['jp', 16],
];
const CATEGORIES = {
  lights: ['Lantern festival', 'Light show', 'Light trail'],
  street: ['Street party', 'Parade', 'Night market'],
  heritage: ['Heritage festival', 'Temple fair', 'Procession'],
  cultural: ['Arts festival', 'Culture week', 'Craft fair'],
  music: ['Music festival', 'Concert', 'Jazz night'],
  fire: ['Fireworks', 'Fire festival', 'Bonfire night'],
  food: ['Food festival', 'Street food fair', 'Tea fair'],
  seasonal: ['Flower festival', 'Winter festival', 'Harvest fair'],
};
const CAT_IDS = Object.keys(CATEGORIES);
const ADJ = [
  'Harbour',
  'Golden',
  'Midnight',
  'Old Town',
  'Riverside',
  'Lantern',
  'Spring',
  'Winter',
  'Coastal',
  'Hilltop',
  'Garden',
  'Moonlit',
  'Heritage',
  'Festive',
  'Sunset',
];
const NOUN = [
  'Gathering',
  'Carnival',
  'Weekend',
  'Celebration',
  'Showcase',
  'Fair',
  'Nights',
  'Parade',
  'Market',
  'Fiesta',
];
const LINES = [
  'A made-up listing for testing a long list: dates, place and cost are all invented.',
  'Sample entry used to check the page with 100 listings. Nothing here is real.',
  'Invented for the long-list test: please ignore the details, they are not real.',
];

function weighted() {
  const total = WEIGHTS.reduce((n, [, w]) => n + w, 0);
  let r = rnd() * total;
  for (const [id, w] of WEIGHTS) {
    if ((r -= w) < 0) return id;
  }
  return 'sg';
}
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

const listings = [];
for (let i = 1; i <= COUNT; i++) {
  const id = `sample-${String(i).padStart(3, '0')}`;
  const country = weighted();
  const [locality, admin, venue] = pick(PLACES[country]);
  const kind = rnd() < 0.4 ? 'festival' : 'event';
  const countryWide = kind === 'festival' && rnd() < 0.12;
  const category = CAT_IDS[i % CAT_IDS.length];
  const name = `${pick(ADJ)} ${pick(NOUN)} ${i} (sample)`;
  const roll = rnd();
  const dateStatus = roll < 0.7 ? 'confirmed' : roll < 0.9 ? 'expected' : 'tba';
  // spread starts over the next 11 months from 10 Dec 2026
  const start = addDays(new Date('2026-12-10T00:00:00Z'), Math.floor(rnd() * 340));
  const length = kind === 'festival' ? 2 + Math.floor(rnd() * 12) : Math.floor(rnd() * 3);
  const startIso = iso(start);
  const endIso = length ? iso(addDays(start, length)) : null;
  const free = rnd() < 0.45;
  listings.push({
    id,
    country,
    locality: countryWide ? '' : locality,
    admin: countryWide ? '' : admin,
    venue: countryWide ? '' : venue,
    scope: countryWide ? 'country' : 'address',
    kind,
    category,
    type: pick(CATEGORIES[category]),
    name,
    dateStatus,
    start: dateStatus === 'tba' ? null : startIso,
    end: dateStatus === 'tba' ? null : endIso,
    month: dateStatus === 'tba' ? Number(startIso.slice(5, 7)) : null,
    free,
    cost: free ? 'Free' : pick(['Ticketed', 'See official site', 'From a small fee']),
    line: pick(LINES),
    festival: null,
  });
}
// About half the events happen during a festival in the same country: move them inside its dates.
const festivals = listings.filter(
  (l) => l.kind === 'festival' && l.start && l.dateStatus === 'confirmed' && l.scope !== 'country',
);
for (const e of listings.filter((l) => l.kind === 'event' && l.dateStatus === 'confirmed')) {
  const options = festivals.filter((x) => x.country === e.country);
  if (rnd() < 0.55 && options.length) {
    const f = pick(options);
    const span = Math.max(
      1,
      Math.round((new Date(f.end ?? f.start) - new Date(f.start)) / 86400000),
    );
    const start = addDays(new Date(f.start + 'T00:00:00Z'), Math.floor(rnd() * span));
    e.start = iso(start);
    e.end = null;
    e.festival = f.id;
  }
}

const NOW = '2026-12-01T00:00:00Z';
const q = (v) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${esc(v)}'`);
// Festivals go in first: an event's festival must already exist when the event is added.
const ordered = [...listings].sort(
  (a, b) => Number(b.kind === 'festival') - Number(a.kind === 'festival'),
);
const rows = ordered.map((l) => {
  const v = [
    l.id,
    null,
    null,
    l.kind,
    l.name,
    l.type,
    l.category,
    l.festival,
    l.line,
    l.country,
    l.scope,
    l.venue,
    '',
    '',
    l.locality,
    l.admin,
    l.dateStatus,
    l.start,
    l.end,
    l.month,
    'all_day',
    null,
    'none',
    null,
    null,
    l.cost,
    l.free ? 1 : 0,
    `https://sample.example/${l.id}`,
    'published',
    null,
    null,
    null,
    NOW,
    NOW,
    NOW,
  ];
  return `(${v.map(q).join(', ')})`;
});
const sources = listings.map(
  (l) =>
    `('${l.id}', 'https://sample.example/${l.id}', 'sample.example', 'sample', '2026-12-01', 1)`,
);

const sql = `-- Vivafolia v1: BULK SAMPLE data, ${COUNT} made-up listings, every name ending "(sample)".
-- For testing a list of 100+ (with seed/sample_data.sql's 18, that is 100). LOCAL and STAGING only, NEVER production.
-- Generated by scripts/make-sample-bulk.mjs (deterministic): edit the script, not this file.
--   local:    npm run db:seed:bulk
--   staging:  npx wrangler d1 execute vivafolia-staging --remote --env staging --file seed/sample_bulk.sql
-- Load AFTER seed/sample_data.sql. Safe to run again: it removes the earlier sample rows first.
-- Remove them: DELETE FROM listings WHERE id LIKE 'sample-%';

PRAGMA defer_foreign_keys = ON;

DELETE FROM listings WHERE id LIKE 'sample-%';

INSERT INTO listings (id, series_id, edition_year, kind, name, type_label, category_id, festival_id, one_line, country_id, location_scope, venue_name, street, postal_code, locality, admin_area, date_status, start_date, end_date, typical_month, times_mode, recurrence, change_status, rescheduled_from, when_override, cost_text, is_free, official_url, status, organiser_name, claimed_at, claimed_by_email, created_at, updated_at, published_at) VALUES
${rows.join(',\n')};

INSERT INTO listing_sources (listing_id, url, domain, note, last_checked, is_primary) VALUES
${sources.join(',\n')};
`;
writeFileSync('seed/sample_bulk.sql', sql);
const byCountry = {};
for (const l of listings) byCountry[l.country] = (byCountry[l.country] ?? 0) + 1;
console.log(
  `${COUNT} listings`,
  byCountry,
  `${listings.filter((l) => l.kind === 'festival').length} festivals, ${listings.filter((l) => l.festival).length} during a festival`,
);
