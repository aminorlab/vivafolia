// Builds src/data/borders.json: simplified outlines of the launch countries, used by the Worker to turn a
// visitor's coordinates into a country (BRIEF.md §4, Location). The outlines never go to the browser.
//
// Source: Natural Earth 1:50m "Admin 0 – Countries" (public domain, naturalearthdata.com), e.g.
// https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
// Run with: node scripts/build-borders.mjs path/to/ne_50m_admin_0_countries.geojson
// Add a country by adding its ISO code and slug below, then re-running.
import { readFileSync, writeFileSync } from 'node:fs';

const COUNTRIES = {
  SG: 'singapore',
  MY: 'malaysia',
  TH: 'thailand',
  KR: 'south-korea',
  JP: 'japan',
  TW: 'taiwan',
};
const TOLERANCE = 0.003; // degrees, about 300 m: Singapore and Johor are only ~1 km apart
const MIN_AREA = 0.002; // square degrees (~20 km²): drops specks, keeps Singapore's main island

const input = process.argv[2];
if (!input) {
  console.error('Usage: node scripts/build-borders.mjs <ne_50m_admin_0_countries.geojson>');
  process.exit(1);
}

function dist2(p, a, b) {
  const [x, y] = p;
  let [x1, y1] = a;
  const [x2, y2] = b;
  let dx = x2 - x1;
  let dy = y2 - y1;
  if (dx !== 0 || dy !== 0) {
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
    x1 += dx * t;
    y1 += dy * t;
  }
  dx = x - x1;
  dy = y - y1;
  return dx * dx + dy * dy;
}

// Douglas-Peucker, iterative so very long coastlines can't overflow the stack.
function simplify(points, tol) {
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let max = 0;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = dist2(points[i], points[s], points[e]);
      if (d > max) {
        max = d;
        idx = i;
      }
    }
    if (idx !== -1 && max > tol * tol) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

const area = (ring) => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
};

const geo = JSON.parse(readFileSync(input, 'utf8'));
const out = {};
for (const f of geo.features) {
  const iso = f.properties.ISO_A2_EH ?? f.properties.ISO_A2;
  const slug = COUNTRIES[iso];
  if (!slug) continue;
  const polygons =
    f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const rings = [];
  for (const poly of polygons) {
    const outer = poly[0]; // holes (lakes) don't matter for "which country"
    if (area(outer) < MIN_AREA) continue;
    const s = simplify(outer, TOLERANCE);
    if (s.length < 4) continue;
    // Flat [lon, lat, lon, lat, ...] with 3 decimals keeps the file small.
    rings.push(
      s.flatMap(([lon, lat]) => [Math.round(lon * 1000) / 1000, Math.round(lat * 1000) / 1000]),
    );
  }
  out[slug] = rings;
}
const missing = Object.values(COUNTRIES).filter((s) => !out[s]?.length);
if (missing.length) throw new Error(`No outline found for: ${missing.join(', ')}`);

writeFileSync('src/data/borders.json', JSON.stringify(out));
for (const [slug, rings] of Object.entries(out))
  console.log(
    slug.padEnd(12),
    rings.length,
    'polygons',
    rings.reduce((n, r) => n + r.length / 2, 0),
    'points',
  );
