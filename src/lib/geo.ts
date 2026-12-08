// Which country is a pair of coordinates in? Point-in-polygon against the simplified outlines in
// src/data/borders.json (built by scripts/build-borders.mjs). No service, no cost, nothing stored.

/** slug -> outer rings, each a flat [lon, lat, lon, lat, ...] list. */
export type Borders = Record<string, number[][]>;

/** Ray casting: is the point inside this ring? */
function inRing(lat: number, lon: number, ring: number[]): boolean {
  let inside = false;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[2 * i]!;
    const yi = ring[2 * i + 1]!;
    const xj = ring[2 * j]!;
    const yj = ring[2 * j + 1]!;
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance in degrees (east-west scaled by latitude) from the point to the nearest edge of the ring. */
function edgeDistance(lat: number, lon: number, ring: number[]): number {
  const k = Math.cos((lat * Math.PI) / 180);
  let best = Infinity;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const x1 = ring[2 * j]! * k;
    const y1 = ring[2 * j + 1]!;
    const dx = ring[2 * i]! * k - x1;
    const dy = ring[2 * i + 1]! - y1;
    const px = lon * k - x1;
    const py = lat - y1;
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / len));
    best = Math.min(best, Math.hypot(px - t * dx, py - t * dy));
  }
  return best;
}

/** About 20 km: someone standing on a pier or a ferry still counts as being in the country. */
const COAST_SLACK = 0.2;

/** The slug of the country the point is in (or within a coast's reach of), or null. */
export function countryAt(lat: number, lon: number, borders: Borders): string | null {
  for (const [slug, rings] of Object.entries(borders)) {
    if (rings.some((r) => inRing(lat, lon, r))) return slug;
  }
  let nearest: string | null = null;
  let nearestD = COAST_SLACK;
  for (const [slug, rings] of Object.entries(borders)) {
    for (const r of rings) {
      const d = edgeDistance(lat, lon, r);
      if (d < nearestD) {
        nearestD = d;
        nearest = slug;
      }
    }
  }
  return nearest;
}
