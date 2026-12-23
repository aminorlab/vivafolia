// Shared types. Grows with each sprint (listings, submissions, stats events).

/** A row of the `countries` table (DATABASE.md). Only the columns the site reads so far. */
export interface Country {
  id: string; // ISO code, lowercase: 'sg'
  slug: string; // page address: 'singapore'
  name: string;
  region: string;
  tz: string;
  intro: string; // up to 160 characters, in our own words
  image_key: string | null; // R2 key; null = leaf fallback
  image_credit: string | null;
  image_alt: string | null;
  image_focus_x: number;
  image_focus_y: number;
}

/** A listing as the public site and API show it (a whitelist of `v_public_listings`; see db/listings.ts). */
export interface PublicListing {
  id: string;
  series_id: string | null;
  edition_year: number | null;
  kind: 'festival' | 'event';
  name: string;
  type_label: string;
  category_id: string | null;
  festival_id: string | null;
  one_line: string;
  country_id: string;
  country_slug: string;
  country_name: string;
  path: string; // permanent address: '/japan/sapporo-snow-festival'
  page_kind: 'automatic' | 'dedicated';
  location_scope: 'country' | 'area' | 'address';
  venue_name: string;
  street: string;
  street2: string;
  locality: string;
  admin_area: string;
  postal_code: string;
  latitude: number | null;
  longitude: number | null;
  map_url: string;
  venue_tz: string;
  date_status: 'confirmed' | 'expected' | 'tba';
  start_date: string | null;
  end_date: string | null;
  month_hint: number | null;
  usually_text: string | null;
  times_mode: 'all_day' | 'start_end' | 'sessions' | 'varies' | 'tba';
  recurrence: string | null;
  change_status: 'none' | 'postponed' | 'cancelled';
  rescheduled_from: string | null;
  when_override: string | null;
  cost_text: string;
  is_free: 0 | 1;
  official_url: string;
  organiser_name: string | null;
  /** 1 once Angie has approved the organiser's claim: the page says "Details confirmed by the organiser". */
  claimed: number;
  image_key: string | null;
  image_w: number | null;
  image_h: number | null;
  image_alt: string;
  image_credit: string;
  image_focus_x: number;
  image_focus_y: number;
  updated_at: string;
}

/** A city or region with something coming up (`v_places`). */
export interface PlaceRow {
  kind: 'city' | 'region';
  country_id: string;
  country_slug: string;
  name: string;
  inside: string | null; // the region a city is in
  listings: number;
  upcoming: number;
}

/** One time slot of a listing, in the venue's local time. */
export interface ListingTime {
  days: string; // 'all', or a label such as '24 & 31 Dec'
  start_time: string; // 'HH:MM'
  end_time: string | null; // earlier than start_time = next day
  last_entry: string | null;
}

/** Where a fact came from, shown as "From {domain}". */
export interface ListingSource {
  url: string;
  domain: string;
  note: string | null;
  last_checked: string | null; // 'YYYY-MM-DD'; null = "Not checked yet"
  is_primary: 0 | 1;
}

/** One year of a yearly festival, for the "Every year" table. */
export interface EditionRow {
  id: string;
  edition_year: number;
  date_status: 'confirmed' | 'expected' | 'tba';
  start_date: string | null;
  end_date: string | null;
  change_status: 'none' | 'postponed' | 'cancelled';
}

/** A category and its drawing (the inner SVG of a 48×48 box). */
export interface Category {
  id: string;
  label: string;
  bg: string;
  ink: string;
  svg: string;
}
