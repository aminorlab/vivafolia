// Search-engine text for a listing page: title, description, and Event structured data (JSON-LD).
import { formatDateSpan, usuallyShort } from './format';
import { displayName } from './listing-view';
import type { PublicListing } from './types';

const SITE = 'https://vivafolia.com';
const DESCRIPTION_MAX = 160;

/** The permanent address as a full URL. Yearly festivals use the series address, never an edition's. */
export function canonicalUrl(path: string, site: string = SITE): string {
  return new URL(path, site).toString();
}

/** "Sapporo Snow Festival 2027: dates, times & map · Vivafolia" (ADMIN.md, Titles and descriptions). */
export function listingTitle(l: PublicListing): string {
  const name = displayName(l);
  // Be honest in the title when there are no dates to give.
  if (l.date_status === 'tba') return `${name}: when it usually runs, venue & map · Vivafolia`;
  return `${name}: dates, times & map · Vivafolia`;
}

function where(l: PublicListing): string {
  if (l.location_scope === 'country') return `across ${l.country_name}`;
  const place = [l.venue_name, l.locality].filter((p, i, a) => p && a.indexOf(p) === i).join(', ');
  return `${l.location_scope === 'address' ? 'at' : 'in'} ${place || l.country_name}`;
}

const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** A description from the listing's own facts, at most 160 characters. */
export function listingDescription(l: PublicListing): string {
  const name = displayName(l);
  let lead: string;
  if (l.start_date === null || l.date_status === 'tba') {
    const usually = usuallyShort(l.usually_text);
    lead = `${name} ${where(l)}: dates not announced yet${usually ? `, usually ${usually}` : ''}.`;
  } else {
    const span = formatDateSpan(l.start_date, l.end_date);
    const runs = l.end_date && l.end_date !== l.start_date ? 'runs' : 'is on';
    lead =
      l.date_status === 'confirmed'
        ? `${name} ${runs} ${span} ${where(l)}.`
        : `${name} is expected ${span} ${where(l)}, with dates still to be confirmed.`;
  }
  const cost = l.cost_text ? sentence(l.cost_text) : '';
  const tail = 'Dates, times, map and official link.';

  for (const text of [[lead, cost, tail], [lead, cost], [lead]].map((p) =>
    p.filter(Boolean).join(' '),
  )) {
    if (text.length <= DESCRIPTION_MAX) return text;
  }
  // Still too long: cut at a word and say so with an ellipsis.
  const cut = lead.slice(0, DESCRIPTION_MAX - 1).replace(/\s+\S*$/, '');
  return `${cut}…`;
}

const STATUS = {
  none: 'https://schema.org/EventScheduled',
  postponed: 'https://schema.org/EventPostponed',
  cancelled: 'https://schema.org/EventCancelled',
} as const;

/**
 * Event structured data: ONLY when the dates are confirmed. Expected and not-announced dates
 * would put guesses in front of search engines (ADMIN.md, Public pages).
 */
export function listingJsonLd(l: PublicListing, canonical: string): Record<string, unknown> | null {
  if (l.date_status !== 'confirmed' || l.start_date === null) return null;

  const address: Record<string, unknown> = {
    '@type': 'PostalAddress',
    addressCountry: l.country_id.toUpperCase(),
  };
  const street = [l.street, l.street2].filter(Boolean).join(', ');
  if (street) address.streetAddress = street;
  if (l.locality) address.addressLocality = l.locality;
  if (l.admin_area) address.addressRegion = l.admin_area;
  if (l.postal_code) address.postalCode = l.postal_code;

  const location: Record<string, unknown> = {
    '@type': 'Place',
    name: l.location_scope === 'country' ? l.country_name : l.venue_name || l.country_name,
    address,
  };
  if (l.latitude !== null && l.longitude !== null) {
    location.geo = { '@type': 'GeoCoordinates', latitude: l.latitude, longitude: l.longitude };
  }

  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': l.kind === 'festival' ? 'Festival' : 'Event',
    name: displayName(l),
    startDate: l.start_date,
    ...(l.end_date && l.end_date !== l.start_date ? { endDate: l.end_date } : {}),
    eventStatus: STATUS[l.change_status],
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    description: l.one_line,
    location,
    url: canonical,
  };
  if (l.change_status === 'postponed' && l.rescheduled_from)
    data.previousStartDate = l.rescheduled_from;
  if (l.organiser_name) data.organizer = { '@type': 'Organization', name: l.organiser_name };
  if (l.is_free) data.isAccessibleForFree = true;
  return data;
}

/** JSON for a <script type="application/ld+json"> tag. "<" is escaped so no text can close the tag early. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
