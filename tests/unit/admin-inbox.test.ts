import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  approveClaim,
  changeStatus,
  createDraftFromSuggestion,
  earlyCsv,
  earlyTally,
  getMessage,
  listMessages,
  newCount,
  saveNote,
  sendReply,
} from '../../src/lib/admin/inbox';
import {
  classifyLink,
  dueDate,
  sgDate,
  titleOf,
  workingDaysTaken,
} from '../../src/lib/admin/inbox-rules';
import { fillReply } from '../../src/lib/admin/saved-replies';
import { addListing, makeLive, resetData } from './fixtures';

const ME = 'hello@vivafolia.com';
const NOW = new Date('2026-12-02T03:00:00Z'); // Wednesday 2 Dec, 11:00 in Singapore

type Sub = {
  type: string;
  listing_id?: string | null;
  name?: string | null;
  email?: string | null;
  message?: string;
  url?: string | null;
  details?: object;
  source?: string;
  status?: string;
  created_at?: string;
  unsubscribed_at?: string | null;
};

async function add(s: Sub): Promise<number> {
  const r = await env.DB.prepare(
    `INSERT INTO submissions (type, listing_id, name, email, message, url, details, source, status, created_at, unsubscribed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      s.type,
      s.listing_id ?? null,
      s.name ?? null,
      s.email ?? null,
      s.message ?? '',
      s.url ?? null,
      JSON.stringify(s.details ?? {}),
      s.source ?? 'site',
      s.status ?? 'new',
      s.created_at ?? '2026-12-01T02:00:00Z',
      s.unsubscribed_at ?? null,
    )
    .run();
  return r.meta.last_row_id;
}
const audit = async (id: number) =>
  (
    await env.DB.prepare(
      'SELECT action, entity, entity_id, diff FROM audit_log WHERE entity_id = ? ORDER BY id',
    )
      .bind(String(id))
      .all<{ action: string; entity: string; entity_id: string; diff: string | null }>()
  ).results;

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM submission_replies'),
    env.DB.prepare('DELETE FROM submissions'),
    env.DB.prepare('DELETE FROM audit_log'),
  ]);
  await resetData();
  await makeLive('jp', 'sg');
  await addListing({
    id: 'snow-2027',
    name: 'Sapporo Snow Festival',
    country_id: 'jp',
    locality: 'Sapporo',
    admin_area: 'Hokkaido',
    start_date: '2027-02-04',
    end_date: '2027-02-11',
    official_url: 'https://www.snow.example/en/',
    cost_text: 'Free',
  });
});

describe('plain rules', () => {
  it('a request on a Tuesday is due on Thursday; weekends are skipped', () => {
    expect(dueDate('2026-12-01T02:00:00Z')).toBe('2026-12-03'); // Tue → Thu
    expect(dueDate('2026-12-04T02:00:00Z')).toBe('2026-12-08'); // Fri → Tue
    expect(dueDate('2026-12-05T02:00:00Z')).toBe('2026-12-08'); // Sat → Tue
  });

  it('counts Singapore days, not UTC days', () => {
    expect(sgDate('2026-12-01T17:30:00Z')).toBe('2026-12-02');
    expect(workingDaysTaken('2026-12-01T02:00:00Z', '2026-12-01T09:00:00Z')).toBe(0);
    expect(workingDaysTaken('2026-12-01T02:00:00Z', '2026-12-03T02:00:00Z')).toBe(2);
    expect(workingDaysTaken('2026-12-04T02:00:00Z', '2026-12-07T02:00:00Z')).toBe(1);
  });

  it('names a message from what it holds', () => {
    const base = { message: '', listingName: 'Sapporo Snow Festival', details: {} };
    expect(titleOf({ ...base, type: 'claim' })).toBe('Is this yours? Sapporo Snow Festival');
    expect(titleOf({ ...base, type: 'remove' })).toBe('Please remove Sapporo Snow Festival');
    expect(titleOf({ ...base, type: 'correct', details: { wrong: ['Dates', 'Times'] } })).toBe(
      'Sapporo Snow Festival: Dates, Times',
    );
    expect(titleOf({ ...base, type: 'suggest', message: 'Lantern Walk\n\nA note' })).toBe(
      'Lantern Walk',
    );
    expect(titleOf({ ...base, type: 'early', details: { features: ['Feature page'] } })).toBe(
      'Early access: Feature page',
    );
  });

  it('tells an organiser’s own page from a blog, a social page and a ticket site', () => {
    expect(classifyLink('https://www.snow.example/en/')).toBe('official');
    expect(classifyLink('https://mytrip.blogspot.com/2026/lanterns')).toBe('blog');
    expect(classifyLink('https://snow.example/blog/lanterns')).toBe('blog');
    expect(classifyLink('https://www.instagram.com/lanternfest')).toBe('social');
    expect(classifyLink('https://www.eventbrite.com/e/123')).toBe('tickets');
    expect(classifyLink('not a link')).toBe('official');
  });

  it('fills a saved reply, and leaves what it cannot fill for Angie', () => {
    const c = {
      name: 'Ji-woo Kim',
      listing: 'Seoul Lantern Festival',
      event: null,
      link: null,
      change: null,
      domain: null,
    };
    expect(fillReply('Hi {name}, about {listing}. {link}', c)).toBe(
      'Hi Ji-woo, about Seoul Lantern Festival. {link}',
    );
    expect(fillReply('Hi {name}', { ...c, name: null })).toBe('Hi there');
  });
});

describe('the list', () => {
  it('shows the tab asked for, counts every tab, and finds by person, listing or words', async () => {
    await add({
      type: 'correct',
      listing_id: 'snow-2027',
      name: 'Ji-woo',
      email: 'jiwoo@example.com',
      message: 'Ends 21 Dec',
      details: { wrong: ['Dates'] },
    });
    await add({
      type: 'suggest',
      message: 'Lantern Walk',
      status: 'in_progress',
      details: { country: 'jp' },
    });
    await add({
      type: 'remove',
      listing_id: 'snow-2027',
      email: 'a@example.com',
      status: 'done',
      details: { reason: 'ended' },
    });
    const fresh = await listMessages(env.DB, {}, NOW);
    expect(fresh.messages.map((m) => m.type)).toEqual(['correct']);
    expect(fresh.counts).toEqual({ new: 1, in_progress: 1, done: 1, rejected: 0 });
    expect(await newCount(env.DB)).toBe(1);
    expect((await listMessages(env.DB, { status: 'in_progress' }, NOW)).messages[0]!.title).toBe(
      'Lantern Walk',
    );
    expect((await listMessages(env.DB, { q: 'jiwoo' }, NOW)).messages).toHaveLength(1);
    expect((await listMessages(env.DB, { q: 'snow' }, NOW)).messages).toHaveLength(1);
    expect((await listMessages(env.DB, { q: '100%' }, NOW)).messages).toHaveLength(0);
  });

  it('puts messages from a confirmed organiser first, and dates open removals', async () => {
    await env.DB.prepare(
      "UPDATE listings SET claimed_at = '2026-11-01T00:00:00Z', claimed_by_email = 'mei@snow.example' WHERE id = 'snow-2027'",
    ).run();
    await add({ type: 'suggest', message: 'Newest', created_at: '2026-12-01T05:00:00Z' });
    await add({
      type: 'correct',
      listing_id: 'snow-2027',
      email: 'MEI@snow.example',
      message: 'Older',
      created_at: '2026-11-20T05:00:00Z',
      details: { wrong: ['Cost'] },
    });
    await add({
      type: 'remove',
      listing_id: 'snow-2027',
      email: 'x@example.com',
      created_at: '2026-11-25T02:00:00Z',
      details: { reason: 'ended' },
    });
    const { messages } = await listMessages(env.DB, {}, NOW);
    expect(messages[0]).toMatchObject({ type: 'correct', priority: true });
    const removal = messages.find((m) => m.type === 'remove')!;
    expect(removal.due).toEqual({ date: '2026-11-27', overdue: true });
    expect(messages.find((m) => m.type === 'suggest')!.due).toBeNull();
  });
});

describe('one message', () => {
  it('a correction shows what the listing says now', async () => {
    const id = await add({
      type: 'correct',
      listing_id: 'snow-2027',
      name: 'Ji-woo',
      email: 'j@example.com',
      message: 'Ends on the 12th',
      url: 'https://snow.example/en/news',
      details: { wrong: ['Dates', 'Cost'] },
    });
    const m = (await getMessage(env.DB, id, NOW))!;
    expect(m.title).toBe('Sapporo Snow Festival: Dates, Cost');
    expect(m.via).toBe('via “Fix a listing” on the site');
    expect(m.listing).toMatchObject({
      name: 'Sapporo Snow Festival',
      place: 'Sample Park, Sapporo, Japan',
      day: '4',
      month: 'FEB',
    });
    expect(m.listing!.now).toMatchObject({ Dates: '4 – 11 Feb', Cost: 'Free' });
    expect(m.saved.map((s) => s.id)).toEqual(['fixed', 'unchanged', 'source']);
    expect(m.saved[0]!.body).toContain('Hi Ji-woo,');
    expect(m.saved[0]!.subject).toBe('Updated: Sapporo Snow Festival');
    expect(m.timeline.map((e) => e.label)).toEqual(['Correction received']);
  });

  it('a suggestion is checked for a link, a live country, duplicates and non-official links', async () => {
    await addListing({ id: 'sg-lights', name: 'Marina Lights Festival', country_id: 'sg' });
    const good = await add({
      type: 'suggest',
      message: 'Hsinchu Lantern Festival',
      url: 'https://hsinchu.example/lantern',
      details: { country: 'jp', city: 'Sapporo' },
    });
    const bad = await add({
      type: 'suggest',
      message: 'Marina Lights Festival',
      url: 'https://mytrip.blogspot.com/lights',
      details: { country: 'sg' },
    });
    const other = await add({
      type: 'suggest',
      message: 'Somewhere',
      url: 'https://x.example/a',
      details: { country: 'other', country_other: 'Peru' },
    });
    const g = (await getMessage(env.DB, good, NOW))!;
    expect(g.checks.every((c) => c.ok)).toBe(true);
    expect(g.checks.map((c) => c.text)).toEqual([
      'Public link included',
      'In a live country: Japan',
      'Not already listed (no similar listing in Sapporo)',
    ]);
    const b = (await getMessage(env.DB, bad, NOW))!;
    expect(b.checks.filter((c) => !c.ok).map((c) => c.text)).toEqual([
      'Possibly already listed as “Marina Lights Festival”',
      expect.stringContaining('Link is a blog post'),
    ]);
    expect((await getMessage(env.DB, other, NOW))!.checks[1]).toEqual({
      ok: false,
      text: 'Not in a live country: Peru',
    });
  });

  it('a claim shows the domain, report-link and other-claim checks', async () => {
    const id = await add({
      type: 'claim',
      listing_id: 'snow-2027',
      name: 'Aiko',
      email: 'aiko@snow.example',
      source: 'report',
      details: { role: 'Marketing', confirmed_authority: true, domain_match: true },
    });
    const m = (await getMessage(env.DB, id, NOW))!;
    expect(m.checks.map((c) => [c.ok, c.text])).toEqual([
      [true, 'Email domain matches the official site (snow.example)'],
      [true, 'Came from an organiser report link'],
      [true, 'Listing has no other claim'],
    ]);
    const odd = await add({
      type: 'claim',
      listing_id: 'snow-2027',
      name: 'Bo',
      email: 'bo@gmail.com',
      details: { role: 'x', confirmed_authority: true, domain_match: false },
    });
    const o = (await getMessage(env.DB, odd, NOW))!;
    expect(o.checks.map((c) => c.ok)).toEqual([false, false, true]);
    expect(o.checks[0]!.text).toMatch(/^Email isn’t at the official site/);
  });

  it('a removal shows what is done, and how quickly', async () => {
    const id = await add({
      type: 'remove',
      listing_id: 'snow-2027',
      email: 'a@example.com',
      created_at: '2026-12-01T02:00:00Z',
      details: { reason: 'ended' },
    });
    let m = (await getMessage(env.DB, id, NOW))!;
    expect(m.due).toEqual({ date: '2026-12-03', overdue: false });
    expect(m.checks.map((c) => c.ok)).toEqual([false, false]);
    await env.DB.prepare("UPDATE listings SET status = 'archived' WHERE id = 'snow-2027'").run();
    const sent = await sendReply(
      env.DB,
      ME,
      id,
      { body: 'Removed.' },
      async () => ({ ok: true }),
      NOW,
    );
    expect(sent.ok).toBe(true);
    m = (await getMessage(env.DB, id, NOW))!;
    expect(m.checks.map((c) => [c.ok, c.text])).toEqual([
      [true, 'Listing archived: no longer on the site'],
      [true, 'Reply sent 2 Dec'],
      [true, 'Within 2 working days'],
    ]);
  });

  it('an unknown message is nothing', async () => {
    expect(await getMessage(env.DB, 999_999)).toBeNull();
  });
});

describe('doing things', () => {
  it('a status change records who and when, and reopening clears it', async () => {
    const id = await add({
      type: 'correct',
      listing_id: 'snow-2027',
      details: { wrong: ['Dates'] },
    });
    expect(await changeStatus(env.DB, ME, id, 'done', NOW)).toEqual({ ok: true });
    let m = (await getMessage(env.DB, id, NOW))!;
    expect(m).toMatchObject({ status: 'done', handled_by: ME, handled_at: NOW.toISOString() });
    expect((await audit(id)).map((a) => JSON.parse(a.diff!))).toEqual([
      { status: ['new', 'done'] },
    ]);
    expect(m.timeline.map((e) => e.label)).toEqual(['Correction received', 'Marked done']);
    await changeStatus(env.DB, ME, id, 'in_progress', NOW);
    m = (await getMessage(env.DB, id, NOW))!;
    expect(m).toMatchObject({ status: 'in_progress', handled_by: null, handled_at: null });
    expect(await changeStatus(env.DB, ME, id, 'nope' as never)).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(await changeStatus(env.DB, ME, 999_999, 'done')).toMatchObject({
      ok: false,
      status: 404,
    });
  });

  it('a note is kept, logged once, and not logged again when nothing changed', async () => {
    const id = await add({ type: 'suggest', message: 'X Fest' });
    await saveNote(env.DB, ME, id, '  Checked with the official Instagram ', NOW);
    await saveNote(env.DB, ME, id, 'Checked with the official Instagram', NOW);
    expect((await getMessage(env.DB, id, NOW))!.note).toBe('Checked with the official Instagram');
    expect(await audit(id)).toHaveLength(1);
    expect(await saveNote(env.DB, ME, id, 'x'.repeat(1001))).toMatchObject({
      ok: false,
      status: 422,
    });
  });

  it('approving a claim marks the listing, closes the message and logs both; a second claim is refused', async () => {
    const id = await add({
      type: 'claim',
      listing_id: 'snow-2027',
      name: 'Aiko',
      email: 'aiko@snow.example',
      details: { role: 'M', confirmed_authority: true },
    });
    const r = await approveClaim(env.DB, ME, id, NOW);
    expect(r).toEqual({ ok: true, listingId: 'snow-2027' });
    const l = await env.DB.prepare(
      "SELECT claimed_at, claimed_by_email FROM listings WHERE id = 'snow-2027'",
    ).first();
    expect(l).toEqual({ claimed_at: NOW.toISOString(), claimed_by_email: 'aiko@snow.example' });
    const pub = await env.DB.prepare(
      "SELECT claimed_at IS NOT NULL AS claimed FROM v_public_listings WHERE id = 'snow-2027'",
    ).first();
    expect(pub).toEqual({ claimed: 1 });
    expect((await getMessage(env.DB, id, NOW))!.status).toBe('done');
    expect((await audit('snow-2027' as never)).map((a) => a.action)).toEqual(['claim']);
    const second = await add({
      type: 'claim',
      listing_id: 'snow-2027',
      name: 'Bo',
      email: 'bo@other.example',
      details: { role: 'M', confirmed_authority: true },
    });
    expect(await approveClaim(env.DB, ME, second)).toMatchObject({ ok: false, status: 409 });
    const notClaim = await add({ type: 'suggest', message: 'X' });
    expect(await approveClaim(env.DB, ME, notClaim)).toMatchObject({ ok: false, status: 400 });
  });

  it('a draft from a suggestion carries the link, name and city, and is tied to the message', async () => {
    const id = await add({
      type: 'suggest',
      message: 'Hsinchu Lantern Festival\n\nProgramme in December',
      url: 'https://hsinchu.example/lantern',
      details: { country: 'jp', city: 'Sapporo' },
    });
    const r = await createDraftFromSuggestion(env.DB, ME, id, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const l = await env.DB.prepare(
      'SELECT name, status, locality, official_url, country_id FROM listings WHERE id = ?',
    )
      .bind(r.listingId)
      .first();
    expect(l).toEqual({
      name: 'Hsinchu Lantern Festival',
      status: 'draft',
      locality: 'Sapporo',
      official_url: 'https://hsinchu.example/lantern',
      country_id: 'jp',
    });
    const m = (await getMessage(env.DB, id, NOW))!;
    expect(m).toMatchObject({ draftListingId: r.listingId, status: 'in_progress' });
    expect(m.timeline.map((e) => e.label)).toContain('Draft created');
    // Pressing it again opens the same draft rather than making another.
    expect(await createDraftFromSuggestion(env.DB, ME, id, NOW)).toEqual({
      ok: true,
      listingId: r.listingId,
    });
  });

  it('no draft for a country that is not on the site, or a page that is already listed', async () => {
    const other = await add({
      type: 'suggest',
      message: 'X',
      url: 'https://x.example/a',
      details: { country: 'other', country_other: 'Peru' },
    });
    expect(await createDraftFromSuggestion(env.DB, ME, other)).toMatchObject({
      ok: false,
      status: 422,
    });
    await env.DB.prepare(
      "UPDATE listings SET official_url = 'https://hsinchu.example/lantern' WHERE id = 'snow-2027'",
    ).run();
    const twin = await add({
      type: 'suggest',
      message: 'Lantern',
      url: 'https://hsinchu.example/lantern',
      details: { country: 'jp' },
    });
    expect(await createDraftFromSuggestion(env.DB, ME, twin)).toMatchObject({
      ok: false,
      status: 409,
      existing: { id: 'snow-2027' },
    });
  });
});

describe('replies', () => {
  it('is kept with the message only when the email really went out', async () => {
    const id = await add({
      type: 'correct',
      listing_id: 'snow-2027',
      email: 'ji@example.com',
      details: { wrong: ['Dates'] },
    });
    const sentTo: string[] = [];
    const ok = await sendReply(
      env.DB,
      ME,
      id,
      { subject: 'Updated', body: ' Thanks! ' },
      async (m) => {
        sentTo.push(`${m.to}|${m.subject}|${m.text}`);
        return { ok: true };
      },
      NOW,
    );
    expect(ok).toEqual({ ok: true });
    expect(sentTo).toEqual(['ji@example.com|Updated|Thanks!']);
    const down = await sendReply(env.DB, ME, id, { body: 'Second' }, async () => ({
      ok: false,
      reason: 'No email yet',
    }));
    expect(down).toEqual({ ok: false, status: 503, message: 'No email yet' });
    const m = (await getMessage(env.DB, id, NOW))!;
    expect(m.replies.map((r) => [r.body, r.sent_by])).toEqual([['Thanks!', ME]]);
    expect(m.timeline.map((e) => e.label)).toEqual(['Correction received', 'Reply sent']);
  });

  it('refuses an empty reply, a message with no email, and (until the emails story) the real sender', async () => {
    const id = await add({
      type: 'correct',
      listing_id: 'snow-2027',
      email: 'ji@example.com',
      details: { wrong: ['Dates'] },
    });
    const none = await add({
      type: 'correct',
      listing_id: 'snow-2027',
      details: { wrong: ['Dates'] },
    });
    expect(await sendReply(env.DB, ME, id, { body: '   ' })).toMatchObject({
      ok: false,
      status: 422,
    });
    expect(
      await sendReply(env.DB, ME, none, { body: 'Hi' }, async () => ({ ok: true })),
    ).toMatchObject({ ok: false, status: 422 });
    const real = await sendReply(env.DB, ME, id, { body: 'Hi' });
    expect(real).toMatchObject({ ok: false, status: 503 });
    expect((await getMessage(env.DB, id, NOW))!.replies).toEqual([]);
  });
});

describe('early access', () => {
  it('counts and lists only people who agreed and have not left', async () => {
    const early = (email: string, features: string[], extra: Partial<Sub> = {}, opt_in = true) =>
      add({
        type: 'early',
        email,
        name: email.split('@')[0],
        message: 'idea, with a "quote"',
        details: { features, organisation: 'Org, Inc', opt_in },
        ...extra,
      });
    await early('a@example.com', ['Feature page', 'Sustainability']);
    await early('b@example.com', ['Feature page']);
    await early('gone@example.com', ['Trip planning'], { unsubscribed_at: '2026-12-01T00:00:00Z' });
    await early('never@example.com', ['Trip planning'], {}, false);
    expect(await earlyTally(env.DB)).toEqual({
      people: 2,
      features: [
        { label: 'Feature page', count: 2 },
        { label: 'Sustainability', count: 1 },
      ],
    });
    const csv = await earlyCsv(env.DB);
    const lines = csv.trim().split(/\r?\n/);
    expect(lines[0]).toBe('email,name,organisation,would_use,idea,joined');
    expect(lines).toHaveLength(3);
    expect(csv).toContain(
      'a@example.com,a,"Org, Inc",Feature page; Sustainability,"idea, with a ""quote""",2026-12-01',
    );
    expect(csv).not.toContain('gone@');
    expect(csv).not.toContain('never@');
  });
});
