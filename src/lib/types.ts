// Shared types. Grows with each sprint (listings, submissions, stats events).

/** A row of the `countries` table (DATABASE.md). Only the columns the site reads so far. */
export interface Country {
  id: string; // ISO code, lowercase: 'sg'
  slug: string; // page address: 'singapore'
  name: string;
  region: string;
  tz: string;
}
