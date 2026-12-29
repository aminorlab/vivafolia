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
  if (l.date_status === 'tba') return `${name}: usual dates, venue & map · Vivafolia`;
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
  if (l.image_key) data.image = canonicalUrl(`/img/${l.image_key}`);
  return data;
}

/** Who the site is: one WebSite and one Organization, for the home page. No social profiles are declared yet. */
export function siteJsonLd(site: string = SITE): Record<string, unknown>[] {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Vivafolia',
      url: canonicalUrl('/', site),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Vivafolia',
      url: canonicalUrl('/', site),
      logo: canonicalUrl('/logo/apple-touch-icon.png', site),
    },
  ];
}

/** A breadcrumb trail ("Vivafolia › Japan › Sapporo Snow Festival"). Every step has an address; the last is the page itself. */
export function breadcrumbJsonLd(
  steps: { name: string; path: string }[],
  site: string = SITE,
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: steps.map((s, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: s.name,
      item: canonicalUrl(s.path, site),
    })),
  };
}

/** The "Quick answers" on a listing page, as question and answer pairs for answer engines. */
export function faqJsonLd(
  answers: { question: string; answer: string }[],
): Record<string, unknown> | null {
  if (answers.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: answers.map((a) => ({
      '@type': 'Question',
      name: a.question,
      acceptedAnswer: { '@type': 'Answer', text: a.answer },
    })),
  };
}

/** The picture a link shows when shared: the page's own photo, or the Vivafolia card when it has none. */
export function shareImage(key: string | null | undefined, site: string = SITE): string {
  return canonicalUrl(key ? `/img/${key}` : '/og/default.png', site);
}

/** JSON for a <script type="application/ld+json"> tag. "<" is escaped so no text can close the tag early. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

/** "Festivals & events in Singapore | by Vivafolia": short enough to show whole in search results. */
export function countryTitle(countryName: string): string {
  return `Festivals & events in ${countryName} | by Vivafolia`;
}

/** From the counts: "12 festivals and 6 events in Singapore, soonest first… Next up: X (date)." */
export function countryDescription(
  countryName: string,
  festivals: number,
  events: number,
  next: { name: string; when: string } | null,
): string {
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const counts =
    festivals + events === 0
      ? `Festivals and events in ${countryName}`
      : `${[festivals ? plural(festivals, 'festival') : '', events ? plural(events, 'event') : ''].filter(Boolean).join(' and ')} in ${countryName}`;
  const base = `${counts}, soonest first, each with dates, a map and a link to the official site.`;
  const withNext = next ? `${base} Next up: ${next.name}, ${next.when}.` : base;
  return withNext.length <= DESCRIPTION_MAX ? withNext : base;
}

/** An ItemList of the listing pages on a Country page (each address once, in order). */
export function countryJsonLd(paths: string[], site: string = SITE): Record<string, unknown> {
  const unique = [...new Set(paths)];
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: unique.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: canonicalUrl(p, site),
    })),
  };
}
