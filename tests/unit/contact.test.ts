import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { createLimiter } from '../../src/lib/contact/rate-limit';
import {
  emptyValues,
  toSubmission,
  validate,
  type FormType,
  type FormValues,
} from '../../src/lib/contact/rules';
import { SubmissionSchema, saveSubmission } from '../../src/lib/contact/service';
import { emailMatchesSite } from '../../src/lib/contact/claim';
import { domainOf, toStrip } from '../../src/lib/contact/strip';
import { verifyTurnstile } from '../../src/lib/contact/turnstile';
import { getListingStrip, searchListings } from '../../src/lib/db/contact';
import { addListing, makeLive, resetData } from './fixtures';

const filled = (over: Partial<FormValues>): FormValues => ({ ...emptyValues(), ...over });

// One good set of answers for each form.
const GOOD: Record<FormType, FormValues> = {
  suggest: filled({
    name: 'Hsinchu Lantern Festival',
    url: 'https://example.tw/lantern',
    country: 'tw',
    city: 'Hsinchu',
    org: 'yes',
    note: 'The English programme comes out in December.',
    pname: 'Mei',
    email: 'mei@example.com',
  }),
  correct: filled({
    listing: 'snow-2027',
    wrong: ['Dates', 'Times'],
    fix: 'The 2027 hours are out: 10:00 to 22:00.',
    link: 'https://example.jp/hours',
  }),
  claim: filled({
    listing: 'snow-2027',
    pname: 'Aiko',
    role: 'Marketing',
    email: 'aiko@snow.example',
    consent: true,
  }),
  remove: filled({ listing: 'snow-2027', why: 'ended', email: 'a@example.com' }),
  early: filled({ feats: ['Feature page'], email: 'a@example.com', optin: true }),
};

beforeEach(async () => {
  // Messages point at listings, so they go first.
  await env.DB.prepare('DELETE FROM submissions').run();
  await resetData();
  await makeLive('jp');
  await addListing({
    id: 'snow-2027',
    name: 'Sapporo Snow Festival 2027',
    country_id: 'jp',
    locality: 'Sapporo',
    admin_area: 'Hokkaido',
    start_date: '2027-02-04',
    end_date: '2027-02-11',
    official_url: 'https://www.snow.example/en/',
  });
});

describe('the checks, as the prototype words them', () => {
  it('every form passes with good answers', () => {
    for (const [type, v] of Object.entries(GOOD)) {
      expect(validate(type as FormType, v), type).toEqual({});
    }
  });

  it('suggest asks for the name, a full https link and a country', () => {
    const e = validate('suggest', emptyValues());
    expect(e.name).toBe('Add the name of the festival or event');
    expect(e.url).toBe('Add a link to its official page');
    expect(e.country).toBe('Pick a country');
    expect(validate('suggest', filled({ ...GOOD.suggest, url: 'http://x.com' })).url).toBe(
      'Use the full link, starting with https://',
    );
    expect(validate('suggest', filled({ ...GOOD.suggest, country: 'other' })).countryOther).toBe(
      'Say which country',
    );
    expect(validate('suggest', filled({ ...GOOD.suggest, email: 'nope' })).email).toMatch(
      /^Check the email address/,
    );
  });

  it('fix needs one thing wrong and a sentence', () => {
    const e = validate('correct', filled({ listing: 'x' }));
    expect(e.wrong).toBe('Pick at least one thing that’s wrong');
    expect(e.fix).toBe('Say what it should say, in a sentence or two');
  });

  it('claim needs name, role, email and the tick; the example email uses the official domain', () => {
    const e = validate('claim', filled({ listing: 'x', email: 'bad' }), 'sapporo.travel');
    expect(Object.keys(e).sort()).toEqual(['consent', 'email', 'pname', 'role']);
    expect(e.email).toBe('Check the email address, e.g. name@sapporo.travel');
  });

  it('remove needs a reason and an email, and more words when the reason is "something else"', () => {
    const e = validate('remove', filled({ listing: 'x', why: 'other' }));
    expect(e.more).toBe('Tell me a little more');
    expect(e.email).toBe('Add your email so I can reply');
  });

  it('early access needs a pick, an email and the permission tick', () => {
    const e = validate('early', emptyValues());
    expect(e).toEqual({
      feats: 'Pick at least one',
      email: 'Add your email',
      optin: 'Tick this so I can email you',
    });
  });

  it('fix, claim and remove must say which listing', () => {
    for (const t of ['correct', 'claim', 'remove'] as const) {
      expect(validate(t, filled({ ...GOOD[t], listing: null })).listing, t).toBe(
        'Pick the listing this is about',
      );
    }
    expect(validate('suggest', GOOD.suggest).listing).toBeUndefined();
  });

  it('refuses answers that are too long', () => {
    expect(validate('suggest', filled({ ...GOOD.suggest, note: 'x'.repeat(2001) })).note).toMatch(
      /2000/,
    );
  });
});

describe('what is sent, and what the Worker accepts', () => {
  it('every form builds a body the Worker accepts', () => {
    for (const [type, v] of Object.entries(GOOD)) {
      const body = { ...toSubmission(type as FormType, v), token: 't' };
      const parsed = SubmissionSchema.safeParse(body);
      expect(parsed.success, `${type}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
    }
  });

  it('suggest puts the event name first in the message and keeps the structured answers', () => {
    const b = toSubmission('suggest', GOOD.suggest);
    expect(b.message.split('\n')[0]).toBe('Hsinchu Lantern Festival');
    expect(b.details).toEqual({
      country: 'tw',
      country_other: '',
      city: 'Hsinchu',
      when: '',
      is_organiser: true,
    });
    expect(b.listing_id).toBeUndefined();
  });

  it('the Worker refuses what the form would not send', () => {
    const base = { ...toSubmission('claim', GOOD.claim), token: 't' };
    const bad: unknown[] = [
      { ...base, email: undefined }, // a claim needs an email
      { ...base, name: undefined },
      { ...base, listing_id: undefined },
      { ...base, details: { role: 'x', confirmed_authority: false } },
      { ...base, extra: 1 },
      { ...base, type: 'spam' },
      { ...toSubmission('suggest', GOOD.suggest), token: 't', url: 'http://plain.example' },
      { ...toSubmission('early', GOOD.early), token: 't', details: { features: [], opt_in: true } },
      { ...toSubmission('early', GOOD.early), token: '' },
    ];
    for (const b of bad)
      expect(SubmissionSchema.safeParse(b).success, JSON.stringify(b)).toBe(false);
  });
});

describe('saving', () => {
  const parse = (type: FormType) => {
    const { token, ...rest } = SubmissionSchema.parse({
      ...toSubmission(type, GOOD[type]),
      token: 't',
    });
    expect(token).toBe('t');
    return rest as ReturnType<typeof SubmissionSchema.parse>;
  };

  it('stores each of the five forms and returns a growing reference number', async () => {
    const ids: number[] = [];
    for (const t of ['suggest', 'correct', 'claim', 'remove', 'early'] as const) {
      const r = await saveSubmission(env.DB, parse(t), new Date('2026-12-23T01:02:03.000Z'));
      expect(r.ok, t).toBe(true);
      if (r.ok) ids.push(r.id);
    }
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(new Set(ids).size).toBe(5);
    const rows = await env.DB.prepare(
      'SELECT type, listing_id, status, source, created_at, details FROM submissions ORDER BY id',
    ).all<{
      type: string;
      listing_id: string | null;
      status: string;
      source: string;
      created_at: string;
      details: string;
    }>();
    expect(rows.results.map((r) => r.type)).toEqual([
      'suggest',
      'correct',
      'claim',
      'remove',
      'early',
    ]);
    expect(rows.results.map((r) => r.listing_id)).toEqual([
      null,
      'snow-2027',
      'snow-2027',
      'snow-2027',
      null,
    ]);
    expect(rows.results.map((r) => r.status)).toEqual(['new', 'new', 'new', 'new', 'done']);
    expect(rows.results.every((r) => r.source === 'site')).toBe(true);
    expect(rows.results[0]!.created_at).toBe('2026-12-23T01:02:03.000Z');
    expect(JSON.parse(rows.results[4]!.details)).toEqual({
      features: ['Feature page'],
      organisation: '',
      opt_in: true,
    });
  });

  it('refuses a listing that is not on the site', async () => {
    const p = { ...parse('correct'), listing_id: 'nope' } as ReturnType<typeof parse>;
    const r = await saveSubmission(env.DB, p);
    expect(r).toMatchObject({ ok: false, status: 422, fields: ['listing_id'] });
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM submissions').first<{ n: number }>();
    expect(n!.n).toBe(0);
  });

  it('refuses a draft listing too', async () => {
    await addListing({ id: 'secret', country_id: 'jp', status: 'draft', name: 'Secret' });
    const p = { ...parse('remove'), listing_id: 'secret' } as ReturnType<typeof parse>;
    expect((await saveSubmission(env.DB, p)).ok).toBe(false);
  });
});

describe('the rate limit', () => {
  it('allows a few, then says when to try again, and forgets over time', () => {
    const l = createLimiter(3, 1000);
    expect(l.hit('a', 0).ok && l.hit('a', 10).ok && l.hit('a', 20).ok).toBe(true);
    const r = l.hit('a', 500);
    expect(r).toEqual({ ok: false, retryAfter: 1 });
    expect(l.hit('b', 500).ok).toBe(true); // someone else is fine
    expect(l.hit('a', 1001).ok).toBe(true); // the first try has aged out
  });
});

describe('the spam check', () => {
  const answer = (body: unknown, ok = true) =>
    (async () => new Response(JSON.stringify(body), { status: ok ? 200 : 500 })) as typeof fetch;

  it('passes only when Cloudflare says success', async () => {
    expect(await verifyTurnstile('s', 't', '1.2.3.4', answer({ success: true }))).toBe(true);
    expect(await verifyTurnstile('s', 't', null, answer({ success: false }))).toBe(false);
    expect(await verifyTurnstile('s', 't', null, answer({}, false))).toBe(false);
  });

  it('fails closed with no secret, no token or no network', async () => {
    expect(await verifyTurnstile(undefined, 't', null, answer({ success: true }))).toBe(false);
    expect(await verifyTurnstile('s', '', null, answer({ success: true }))).toBe(false);
    const down = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    expect(await verifyTurnstile('s', 't', null, down)).toBe(false);
  });

  it('sends the secret, the token and the visitor address to Cloudflare', async () => {
    let seen: URLSearchParams | undefined;
    const spy = (async (_u: unknown, init: RequestInit) => {
      seen = init.body as URLSearchParams;
      return new Response('{"success":true}');
    }) as unknown as typeof fetch;
    await verifyTurnstile('SECRET', 'TOKEN', '9.9.9.9', spy);
    expect(Object.fromEntries(seen!)).toEqual({
      secret: 'SECRET',
      response: 'TOKEN',
      remoteip: '9.9.9.9',
    });
  });
});

describe('the listing strip', () => {
  it('shows the tile, the dates and the place the way the board does', async () => {
    const s = await getListingStrip(env.DB, 'snow-2027');
    expect(s).toMatchObject({
      id: 'snow-2027',
      name: 'Sapporo Snow Festival 2027',
      day: '4',
      month: 'FEB',
      line: '4 – 11 Feb 2027 · Sapporo, Hokkaido, Japan',
      domain: 'snow.example',
    });
    expect(s!.path).toMatch(/^\/japan\//);
  });

  it('copes with dates across a year end, no dates, and a whole country', () => {
    const base = {
      id: 'x',
      name: 'X',
      date_status: 'confirmed',
      start_date: '2026-12-30',
      end_date: '2027-01-02',
      location_scope: 'address',
      locality: 'Tokyo',
      admin_area: 'Tokyo',
      country_name: 'Japan',
      path: '/japan/x',
      official_url: '',
    };
    expect(toStrip(base).line).toBe('30 Dec 2026 – 2 Jan 2027 · Tokyo, Japan');
    expect(
      toStrip({ ...base, date_status: 'tba', start_date: null, end_date: null }),
    ).toMatchObject({
      day: 'TBA',
      month: '',
      line: 'Dates to be announced · Tokyo, Japan',
    });
    expect(toStrip({ ...base, location_scope: 'country' }).line).toMatch(/Across Japan$/);
    expect(toStrip(base).domain).toBe('');
  });

  it('only shows published listings in live countries', async () => {
    await addListing({ id: 'hidden', country_id: 'sg', name: 'Hidden Festival' });
    await addListing({ id: 'drafty', country_id: 'jp', status: 'draft', name: 'Drafty Festival' });
    expect(await getListingStrip(env.DB, 'hidden')).toBeNull();
    expect(await getListingStrip(env.DB, 'drafty')).toBeNull();
  });

  it('knows a site from its link', () => {
    expect(domainOf('https://www.sapporo.travel/en/')).toBe('sapporo.travel');
    expect(domainOf('nonsense')).toBe('');
  });
});

describe('finding a listing by name', () => {
  it('matches part of a name or a city, and wants two letters at least', async () => {
    await addListing({
      id: 'tokyo-lights',
      country_id: 'jp',
      name: 'Tokyo Lights',
      locality: 'Tokyo',
    });
    expect((await searchListings(env.DB, 'snow')).map((l) => l.id)).toEqual(['snow-2027']);
    expect((await searchListings(env.DB, 'tok')).map((l) => l.id)).toEqual(['tokyo-lights']);
    expect(await searchListings(env.DB, 's')).toEqual([]);
    expect(await searchListings(env.DB, '100%')).toEqual([]); // % is just a letter here
  });
});

describe('claims at the official site', () => {
  it('matches the site, its www, and its subdomains, either way round', () => {
    const site = 'https://www.sapporo.travel/en/';
    expect(emailMatchesSite('aiko@sapporo.travel', site)).toBe(true);
    expect(emailMatchesSite('Aiko@SAPPORO.travel', site)).toBe(true);
    expect(emailMatchesSite('aiko@mail.sapporo.travel', site)).toBe(true);
    expect(emailMatchesSite('aiko@sapporo.travel', 'https://events.sapporo.travel/')).toBe(true);
  });

  it('does not match lookalikes, free mail, shared endings or nothing at all', () => {
    const site = 'https://www.sapporo.travel/en/';
    expect(emailMatchesSite('aiko@notsapporo.travel', site)).toBe(false);
    expect(emailMatchesSite('aiko@sapporo.travel.evil.example', site)).toBe(false);
    expect(emailMatchesSite('aiko@gmail.com', site)).toBe(false);
    expect(emailMatchesSite('aiko@co.jp', 'https://snow.co.jp/')).toBe(false);
    expect(emailMatchesSite('aiko@travel', 'https://sapporo.travel/')).toBe(false);
    expect(emailMatchesSite('aiko@sapporo.travel', '')).toBe(false);
    expect(emailMatchesSite('', site)).toBe(false);
    expect(emailMatchesSite(null, site)).toBe(false);
  });

  const claim = (email: string) => {
    const { token, ...rest } = SubmissionSchema.parse({
      ...toSubmission('claim', { ...GOOD.claim, email }),
      token: 't',
    });
    expect(token).toBe('t');
    return rest as ReturnType<typeof SubmissionSchema.parse>;
  };
  const stored = async (id: number) =>
    JSON.parse(
      (await env.DB.prepare('SELECT details FROM submissions WHERE id = ?')
        .bind(id)
        .first<{ details: string }>())!.details,
    );

  it('a saved claim says whether the email is at the official site', async () => {
    const yes = await saveSubmission(env.DB, claim('aiko@snow.example'));
    const no = await saveSubmission(env.DB, claim('aiko@gmail.com'));
    if (!yes.ok || !no.ok) throw new Error('not saved');
    expect(await stored(yes.id)).toEqual({
      role: 'Marketing',
      confirmed_authority: true,
      domain_match: true,
    });
    expect(await stored(no.id)).toMatchObject({ domain_match: false });
  });

  it('other kinds of message get no flag, and the form cannot send one', async () => {
    const r = await saveSubmission(
      env.DB,
      SubmissionSchema.parse({ ...toSubmission('remove', GOOD.remove), token: 't' }),
    );
    if (!r.ok) throw new Error('not saved');
    expect(await stored(r.id)).toEqual({ reason: 'ended' });
    const sneaky = { ...toSubmission('claim', GOOD.claim), token: 't' };
    sneaky.details = { ...sneaky.details, domain_match: true };
    expect(SubmissionSchema.safeParse(sneaky).success).toBe(false);
  });
});
