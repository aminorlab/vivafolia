// The visitor's saved destination, kept in the browser's local storage (never a cookie, never sent anywhere).
// Pure helpers so the rules are testable; the island does the reading and writing.
import type { CountryOpt, PlaceOpt, Where } from './landing-view';

export const SAVED_KEY = 'vf-destination'; // a Where as JSON, or "anywhere"
export const LOCATED_KEY = 'vf-located'; // "1" once "Use my location" has worked, so we can use it again
export const REVEAL_CLASS = 'vf-saved'; // set on <html> by an inline script while a saved choice is applied

/** What the saved text means: a place to start at, "anywhere" (a deliberate choice), or nothing usable. */
export type Saved = { where: Where } | null;

export function parseSaved(raw: string | null, countries: CountryOpt[], places: PlaceOpt[]): Saved {
  if (!raw) return null;
  if (raw === 'anywhere') return { where: null };
  try {
    const v = JSON.parse(raw) as { type?: string; slug?: string };
    if (v?.type === 'country' && countries.some((c) => c.slug === v.slug))
      return { where: { type: 'country', slug: v.slug! } };
    if (v?.type === 'place' && places.some((p) => p.slug === v.slug))
      return { where: { type: 'place', slug: v.slug! } };
  } catch {
    // not ours: ignore it
  }
  return null; // a country that is no longer live, or garbage
}

export const serialiseSaved = (where: Where): string =>
  where ? JSON.stringify(where) : 'anywhere';

/**
 * The inline script that runs before the page paints: when something is saved, the landing content stays
 * hidden until the island has applied it, so the sentence and list never jump (CSS in LandingSearch.vue).
 */
export const REVEAL_SCRIPT = `try{if(localStorage.getItem('${SAVED_KEY}')||localStorage.getItem('${LOCATED_KEY}'))document.documentElement.classList.add('${REVEAL_CLASS}')}catch(e){}`;
