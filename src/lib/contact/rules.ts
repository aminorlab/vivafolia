// The five /contact forms: their choices, their checks and how an answer becomes a submission (prototype/contact.html,
// DESIGN.md "Contact", ADMIN.md "POST /api/submissions"). The browser form and the Worker both use this file, so a
// message the form lets through is one the Worker accepts, and the other way round.

export type FormType = 'suggest' | 'correct' | 'claim' | 'remove' | 'early';

export const FORM_TYPES: readonly { id: FormType; label: string; sub: string }[] = [
  { id: 'suggest', label: 'Suggest an event', sub: 'Something we should list' },
  { id: 'correct', label: 'Fix a listing', sub: 'A date, time or detail is wrong' },
  { id: 'claim', label: 'Claim a listing', sub: 'You organise it' },
  { id: 'remove', label: 'Remove a listing', sub: 'It shouldn’t be here' },
  { id: 'early', label: 'Organiser early access', sub: 'Be first to try new tools' },
];

export const isFormType = (v: unknown): v is FormType => FORM_TYPES.some((t) => t.id === v);

/** Fix, claim and remove are always about one listing; suggest and early access are not. */
export const needsListing = (t: FormType): boolean =>
  t === 'correct' || t === 'claim' || t === 'remove';

export const COUNTRY_PILLS: readonly (readonly [string, string])[] = [
  ['sg', 'Singapore'],
  ['my', 'Malaysia'],
  ['th', 'Thailand'],
  ['kr', 'South Korea'],
  ['jp', 'Japan'],
  ['tw', 'Taiwan'],
  ['other', 'Somewhere else'],
];

/** The address names a country by its page (`/contact?type=suggest&country=south-korea`). */
export const COUNTRY_BY_SLUG: Readonly<Record<string, string>> = {
  singapore: 'sg',
  malaysia: 'my',
  thailand: 'th',
  'south-korea': 'kr',
  japan: 'jp',
  taiwan: 'tw',
};

export const WRONG_OPTIONS = [
  'Dates',
  'Times',
  'Place',
  'Cost',
  'Official link',
  'Cancelled or postponed',
  'Something else',
] as const;

export const FEATURE_OPTIONS = [
  'List it yourself',
  'Feature page',
  'Sustainability',
  'Trip planning',
  'Something else',
] as const;

/** List your event links here with `want=self,page,green,trip`. */
export const FEATURE_BY_KEY: Readonly<Record<string, string>> = {
  self: 'List it yourself',
  page: 'Feature page',
  green: 'Sustainability',
  trip: 'Trip planning',
};

export const WHY_OPTIONS = [
  {
    id: 'organiser',
    label: 'I organise it and don’t want it listed',
    sub: 'I’ll take it off and reply to confirm.',
  },
  {
    id: 'ended',
    label: 'It has ended for good',
    sub: 'Not just this year: it won’t come back.',
  },
  {
    id: 'private',
    label: 'It isn’t open to the public',
    sub: 'e.g. a private or members-only event.',
  },
  { id: 'other', label: 'Something else', sub: 'Tell me below.' },
] as const;

export type Why = (typeof WHY_OPTIONS)[number]['id'];

/** What a visitor has typed or picked, across all five forms. */
export interface FormValues {
  listing: string | null;
  // Suggest
  name: string;
  url: string;
  country: string | null;
  countryOther: string;
  city: string;
  when: string;
  org: 'yes' | 'no' | null;
  note: string;
  // Fix
  wrong: string[];
  fix: string;
  link: string;
  // Claim
  role: string;
  consent: boolean;
  // Remove
  why: Why | null;
  // Claim and remove
  more: string;
  // Early access
  feats: string[];
  orgName: string;
  idea: string;
  optin: boolean;
  // About you
  pname: string;
  email: string;
}

export function emptyValues(): FormValues {
  return {
    listing: null,
    name: '',
    url: '',
    country: null,
    countryOther: '',
    city: '',
    when: '',
    org: null,
    note: '',
    wrong: [],
    fix: '',
    link: '',
    role: '',
    consent: false,
    why: null,
    more: '',
    feats: [],
    orgName: '',
    idea: '',
    optin: false,
    pname: '',
    email: '',
  };
}

// ── The checks ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const isEmail = (s: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
export const isHttps = (s: string): boolean => /^https:\/\/[^\s.]+\.[^\s]+$/.test(s);

/** The longest each kind of answer may be. The Worker refuses more, so the form says so first. */
export const LIMITS = { line: 120, short: 80, link: 500, long: 2000, email: 254 } as const;

/**
 * What is wrong with these answers, by field (empty = fine). The messages are the prototype's. `listing` is the one
 * extra: the prototype always showed a sample listing, the site has to ask which one when the address did not say.
 */
export function validate(
  type: FormType,
  v: FormValues,
  /** The official site's domain, for the claim form's example address. */
  claimDomain = '',
): Record<string, string> {
  const t = (s: string) => s.trim();
  const e: Record<string, string> = {};
  const tooLong = (key: string, s: string, max: number) => {
    if (!e[key] && t(s).length > max) e[key] = `Keep this to ${max} characters or fewer`;
  };
  const badEmail = (example: string) => {
    if (!t(v.email)) return false;
    if (!isEmail(t(v.email))) e.email = `Check the email address, e.g. ${example}`;
    return true;
  };

  if (needsListing(type) && !v.listing) e.listing = 'Pick the listing this is about';

  if (type === 'suggest') {
    if (t(v.name).length < 3) e.name = 'Add the name of the festival or event';
    if (!t(v.url)) e.url = 'Add a link to its official page';
    else if (!isHttps(t(v.url))) e.url = 'Use the full link, starting with https://';
    if (!v.country) e.country = 'Pick a country';
    if (v.country === 'other' && !t(v.countryOther)) e.countryOther = 'Say which country';
    badEmail('name@example.com');
    tooLong('name', v.name, LIMITS.line);
    tooLong('url', v.url, LIMITS.link);
    tooLong('countryOther', v.countryOther, LIMITS.short);
    tooLong('city', v.city, LIMITS.short);
    tooLong('when', v.when, LIMITS.short);
    tooLong('note', v.note, LIMITS.long);
  } else if (type === 'correct') {
    if (!v.wrong.length) e.wrong = 'Pick at least one thing that’s wrong';
    if (t(v.fix).length < 10) e.fix = 'Say what it should say, in a sentence or two';
    if (t(v.link) && !isHttps(t(v.link))) e.link = 'Use the full link, starting with https://';
    badEmail('name@example.com');
    tooLong('fix', v.fix, LIMITS.long);
    tooLong('link', v.link, LIMITS.link);
  } else if (type === 'claim') {
    if (!t(v.pname)) e.pname = 'Add your name';
    if (!t(v.role)) e.role = 'Add your role';
    if (!badEmail(`name@${claimDomain || 'yourevent.com'}`) && !t(v.email))
      e.email = 'Add your work email';
    if (!v.consent) e.consent = 'Confirm you can speak for this event';
    tooLong('role', v.role, LIMITS.short);
    tooLong('more', v.more, LIMITS.long);
  } else if (type === 'early') {
    if (!v.feats.length) e.feats = 'Pick at least one';
    if (!badEmail('name@example.com') && !t(v.email)) e.email = 'Add your email';
    if (!v.optin) e.optin = 'Tick this so I can email you';
    tooLong('orgName', v.orgName, LIMITS.line);
    tooLong('idea', v.idea, LIMITS.long);
  } else {
    if (!v.why) e.why = 'Pick a reason';
    if (v.why === 'other' && t(v.more).length < 10) e.more = 'Tell me a little more';
    if (!badEmail('name@example.com') && !t(v.email)) e.email = 'Add your email so I can reply';
    tooLong('more', v.more, LIMITS.long);
  }
  tooLong('pname', v.pname, LIMITS.short);
  tooLong('email', v.email, LIMITS.email);
  return e;
}

// ── What is sent ───────────────────────────────────────────────────────────────────────────────────────────────────

/** The body of POST /api/submissions (ADMIN.md, Public API). Empty answers are left out. */
export interface SubmissionBody {
  type: FormType;
  listing_id?: string;
  name?: string;
  email?: string;
  message: string;
  url?: string;
  details: Record<string, unknown>;
}

/**
 * Turns the answers into the stored shape (DATABASE.md, `submissions`). `message` is required in the table, so each
 * form puts its main free text there: the suggestion's event name goes on the first line, then any note.
 */
export function toSubmission(type: FormType, v: FormValues): SubmissionBody {
  const t = (s: string) => s.trim();
  const body: SubmissionBody = { type, message: '', details: {} };
  const put = <K extends 'name' | 'email' | 'url' | 'listing_id'>(k: K, s: string | null) => {
    if (s && t(s)) body[k] = t(s);
  };
  put('name', v.pname);
  put('email', v.email);
  if (needsListing(type)) put('listing_id', v.listing);

  if (type === 'suggest') {
    body.message = [t(v.name), t(v.note)].filter(Boolean).join('\n\n');
    put('url', v.url);
    body.details = {
      country: v.country,
      country_other: v.country === 'other' ? t(v.countryOther) : '',
      city: t(v.city),
      when: t(v.when),
      is_organiser: v.org === 'yes' ? true : v.org === 'no' ? false : null,
    };
  } else if (type === 'correct') {
    body.message = t(v.fix);
    put('url', v.link);
    body.details = { wrong: WRONG_OPTIONS.filter((w) => v.wrong.includes(w)) };
  } else if (type === 'claim') {
    body.message = t(v.more);
    body.details = { role: t(v.role), confirmed_authority: true };
  } else if (type === 'remove') {
    body.message = t(v.more);
    body.details = { reason: v.why };
  } else {
    body.message = t(v.idea);
    body.details = {
      features: FEATURE_OPTIONS.filter((f) => v.feats.includes(f)),
      organisation: t(v.orgName),
      opt_in: true,
    };
  }
  return body;
}

/** The word shown after "Reference": the submission's id, the same one the emails use (EMAILS.md). */
export const referenceOf = (id: number): string => `#${id}`;
