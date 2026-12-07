// Map links are built in code, never stored, unless the listing has its own `map_url` (DATABASE.md, Map link).

export interface MapSource {
  location_scope: 'country' | 'area' | 'address';
  venue_name: string;
  street: string;
  locality: string;
  admin_area: string;
  postal_code: string;
  latitude: number | null;
  longitude: number | null;
  map_url: string;
  country_name: string;
}

const GOOGLE = 'https://www.google.com/maps/search/?api=1&query=';
const APPLE = 'https://maps.apple.com/?q=';
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The text searched for: venue, street, city, region, postcode, country, leaving out empty or repeated parts. */
export function mapQuery(l: MapSource): string {
  const parts = [l.venue_name, l.street];
  if (l.locality && !same(l.locality, l.venue_name) && !same(l.locality, l.country_name)) {
    parts.push(l.locality);
  }
  if (l.admin_area && !same(l.admin_area, l.locality) && !same(l.admin_area, l.venue_name)) {
    parts.push(l.admin_area);
  }
  parts.push(l.postal_code, l.country_name);
  return parts.filter((p) => p.trim() !== '').join(', ');
}

/** The Google Maps link, or null for a country-wide listing ("Across Singapore" has no map). */
export function mapLink(l: MapSource): string | null {
  if (l.location_scope === 'country') return null;
  if (l.map_url) return l.map_url;
  if (l.latitude !== null && l.longitude !== null) return `${GOOGLE}${l.latitude},${l.longitude}`;
  return GOOGLE + encodeURIComponent(mapQuery(l));
}

/** The Apple Maps version of a generated search link; null when the link was pasted by hand (or there is none). */
export function appleMapLink(l: MapSource): string | null {
  if (l.location_scope === 'country' || l.map_url) return null;
  if (l.latitude !== null && l.longitude !== null) return `${APPLE}${l.latitude},${l.longitude}`;
  return APPLE + encodeURIComponent(mapQuery(l));
}

/** Second line under the venue: 'Sapporo, Hokkaido, Japan' (no repeats). */
export function placeLine(l: Pick<MapSource, 'locality' | 'admin_area' | 'country_name'>): string {
  const out: string[] = [];
  for (const p of [l.locality, l.admin_area, l.country_name]) {
    if (p && !out.some((o) => same(o, p))) out.push(p);
  }
  return out.join(', ');
}
