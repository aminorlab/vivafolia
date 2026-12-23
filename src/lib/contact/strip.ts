// The "About this listing" strip on the Fix, Claim and Remove forms: a date tile, the name, the dates and the place.
import { formatDateLong, formatDateShort } from '../format';

/** What the form needs to show a listing. Built on the server so the browser never sees more than this. */
export interface ListingStrip {
  id: string;
  name: string;
  /** Tile: the day number and short month, or "TBA" with no month. */
  day: string;
  month: string;
  /** '4 – 11 Feb 2027 · Sapporo, Hokkaido, Japan' */
  line: string;
  /** The listing's own page, for "Back to …". */
  path: string;
  /** The official site's domain ('sapporo.travel'), so the claim form can say which email is quickest. */
  domain: string;
}

interface Row {
  id: string;
  name: string;
  date_status: string;
  start_date: string | null;
  end_date: string | null;
  location_scope: string;
  locality: string;
  admin_area: string;
  country_name: string;
  path: string;
  official_url: string;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** 'sapporo.travel' from 'https://www.sapporo.travel/en/', or '' when there is no usable link. */
export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function toStrip(r: Row): ListingStrip {
  const known = r.date_status !== 'tba' && !!r.start_date;
  let when = 'Dates to be announced';
  if (known) {
    const start = r.start_date!;
    const end = r.end_date && r.end_date !== start ? r.end_date : null;
    if (!end || end.slice(0, 4) === start.slice(0, 4)) {
      when = `${formatDateShort(start, end)} ${(end ?? start).slice(0, 4)}`;
    } else {
      when = `${formatDateLong(start)} – ${formatDateLong(end)}`;
    }
  }
  const place =
    r.location_scope === 'country'
      ? `Across ${r.country_name}`
      : [...new Set([r.locality, r.admin_area, r.country_name].filter(Boolean))].join(', ');
  return {
    id: r.id,
    name: r.name,
    day: known ? String(Number(r.start_date!.slice(8, 10))) : 'TBA',
    month: known ? MONTHS[Number(r.start_date!.slice(5, 7)) - 1]! : '',
    line: `${when} · ${place}`,
    path: r.path,
    domain: domainOf(r.official_url),
  };
}
