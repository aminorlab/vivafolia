// Events during a festival: the list, adding one, and carrying last edition's events over.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  addEventDuring,
  carryOver,
  carryOverFor,
  listFestivalEvents,
} from '../../src/lib/admin/festival-events';
import { loadListing } from '../../src/lib/admin/listing-service';
import { addListing, resetData } from './fixtures';

const ME = 'hello@vivafolia.com';
const NOW = new Date('2027-01-04T00:15:00Z');

async function series(id: string) {
  await env.DB.prepare(
    "INSERT INTO series (id, country_id, date_pattern, pattern_rule, usually_text, usual_month, created_at) VALUES (?, 'sg', 'announced', NULL, 'Usually November', 11, '2025-01-01')",
  )
    .bind(id)
    .run();
}

async function festivalEditions() {
  await series('xmas');
  await addListing({
    id: 'xmas-2026',
    name: 'Christmas',
    series_id: 'xmas',
    edition_year: 2026,
    venue_name: 'Orchard Road',
    locality: 'Singapore',
    start_date: '2026-11-17',
    end_date: '2027-01-03',
  });
  await addListing({
    id: 'xmas-2027',
    name: 'Christmas',
    series_id: 'xmas',
    edition_year: 2027,
    status: 'draft',
    date_status: 'tba',
    start_date: null,
    end_date: null,
    venue_name: 'Orchard Road',
    locality: 'Singapore',
  });
}

beforeEach(async () => {
  await resetData();
  await env.DB.batch([env.DB.prepare('DELETE FROM audit_log')]);
});

describe('listFestivalEvents', () => {
  it('lists the events of a festival, soonest first, with their re-check reason, and leaves out archived ones', async () => {
    await addListing({ id: 'fest', name: 'Festival', kind: 'festival' });
    await addListing({
      id: 'late',
      name: 'Late',
      kind: 'event',
      festival_id: 'fest',
      start_date: '2027-03-01',
    });
    await addListing({
      id: 'early',
      name: 'Early',
      kind: 'event',
      festival_id: 'fest',
      start_date: '2027-02-11',
    });
    await addListing({
      id: 'gone',
      name: 'Gone',
      kind: 'event',
      festival_id: 'fest',
      status: 'archived',
    });
    await addListing({ id: 'other', name: 'Other', kind: 'event' });
    const events = await listFestivalEvents(env.DB, 'fest');
    expect(events.map((e) => e.id)).toEqual(['early', 'late']);
    expect(events[0]?.recheck_reason).toBe('Not checked yet'); // no source yet
  });
});

describe('addEventDuring', () => {
  it('starts a draft event with the festival, country and place filled in', async () => {
    await addListing({
      id: 'fest',
      name: 'Festival',
      kind: 'festival',
      country_id: 'sg',
      location_scope: 'area',
      venue_name: 'Orchard Road',
      locality: 'Singapore',
      postal_code: '238801',
    });
    const r = await addEventDuring(env.DB, ME, 'fest', NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const stored = await loadListing(env.DB, r.id);
    expect(stored?.status).toBe('draft');
    expect(stored?.input).toMatchObject({
      kind: 'event',
      festival_id: 'fest',
      country_id: 'sg',
      location_scope: 'area',
      venue_name: 'Orchard Road',
      locality: 'Singapore',
      postal_code: '238801',
    });
  });

  it('gives an event of a whole-country festival an area to fill in', async () => {
    await addListing({
      id: 'fest',
      name: 'Festival',
      kind: 'festival',
      location_scope: 'country',
      venue_name: '',
      locality: '',
    });
    const r = await addEventDuring(env.DB, ME, 'fest', NOW);
    expect(r.ok).toBe(true);
    if (r.ok) expect((await loadListing(env.DB, r.id))?.input.location_scope).toBe('area');
  });

  it('refuses an event, an archived festival and a missing one', async () => {
    await addListing({ id: 'ev', name: 'Event', kind: 'event' });
    await addListing({ id: 'old', name: 'Old', kind: 'festival', status: 'archived' });
    expect(await addEventDuring(env.DB, ME, 'ev')).toMatchObject({ ok: false, status: 409 });
    expect(await addEventDuring(env.DB, ME, 'old')).toMatchObject({ ok: false, status: 409 });
    expect(await addEventDuring(env.DB, ME, 'nope')).toMatchObject({ ok: false, status: 404 });
  });
});

describe('carrying events over', () => {
  async function events() {
    await festivalEditions();
    // A one-off event during last edition's festival.
    await addListing({
      id: 'party',
      name: 'Street Party',
      kind: 'event',
      festival_id: 'xmas-2026',
      start_date: '2026-12-24',
      times_mode: 'start_end',
      venue_name: 'Orchard Road',
    });
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO listing_sources (listing_id, url, domain, last_checked, is_primary) VALUES ('party', 'https://example.com/p', 'example.com', '2026-12-01', 1)",
      ),
      env.DB.prepare(
        "INSERT INTO listing_times (listing_id, days, start_time, sort) VALUES ('party', 'all', '19:00', 0)",
      ),
    ]);
    // A yearly event; its 2027 edition exists but is not linked, and another whose 2027 edition does not exist yet.
    await series('lights');
    await addListing({
      id: 'lights-2026',
      name: 'Lights',
      kind: 'event',
      series_id: 'lights',
      edition_year: 2026,
      festival_id: 'xmas-2026',
      start_date: '2026-12-05',
    });
    await addListing({
      id: 'lights-2027',
      name: 'Lights',
      kind: 'event',
      series_id: 'lights',
      edition_year: 2027,
      status: 'draft',
      date_status: 'tba',
      start_date: null,
      end_date: null,
    });
    await series('walk');
    await addListing({
      id: 'walk-2026',
      name: 'Walk',
      kind: 'event',
      series_id: 'walk',
      edition_year: 2026,
      festival_id: 'xmas-2026',
      start_date: '2026-12-12',
    });
  }

  it('says what can be done with each event', async () => {
    await events();
    const offer = await carryOverFor(env.DB, 'xmas-2027');
    expect(offer?.fromYear).toBe(2026);
    const by = Object.fromEntries((offer?.items ?? []).map((i) => [i.id, i]));
    expect(by['party']).toMatchObject({ state: 'ready', how: 'copy' });
    expect(by['lights-2026']).toMatchObject({ state: 'ready', how: 'link', target: 'lights-2027' });
    expect(by['walk-2026']).toMatchObject({ state: 'waiting' });
  });

  it('offers nothing for a first edition, a one-off festival, or an edition with no events before it', async () => {
    await festivalEditions();
    expect(await carryOverFor(env.DB, 'xmas-2026')).toBeNull();
    expect(await carryOverFor(env.DB, 'xmas-2027')).toBeNull(); // last year had no events
    await addListing({ id: 'solo', name: 'Solo', kind: 'festival' });
    expect(await carryOverFor(env.DB, 'solo')).toBeNull();
  });

  it('copies a one-off event as a draft with dates to be announced, and links a yearly one’s next edition', async () => {
    await events();
    const r = await carryOver(env.DB, ME, 'xmas-2027', null, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.done.map((d) => d.how).sort()).toEqual(['copy', 'link']);

    const copy = r.done.find((d) => d.how === 'copy')!;
    const draft = await loadListing(env.DB, copy.to);
    expect(draft).toMatchObject({ status: 'draft' });
    expect(draft?.input).toMatchObject({
      name: 'Street Party',
      festival_id: 'xmas-2027',
      date_status: 'tba',
      start_date: null,
      venue_name: 'Orchard Road',
      typical_month: 12,
    });
    expect(draft?.input.sources[0]).toMatchObject({
      url: 'https://example.com/p',
      last_checked: null,
    });
    expect(draft?.input.times).toHaveLength(1);

    expect((await loadListing(env.DB, 'lights-2027'))?.input.festival_id).toBe('xmas-2027');
    // The old edition's events stay where they were.
    expect((await loadListing(env.DB, 'party'))?.input.festival_id).toBe('xmas-2026');

    // Now everything that could be carried over is, and a second go does nothing.
    const offer = await carryOverFor(env.DB, 'xmas-2027');
    expect(offer?.items.map((i) => i.state).sort()).toEqual(['done', 'done', 'waiting']);
    const again = await carryOver(env.DB, ME, 'xmas-2027', null, NOW);
    expect(again.ok && again.done).toEqual([]);
  });

  it('carries over only the ones asked for, and refuses one that is not ready', async () => {
    await events();
    const one = await carryOver(env.DB, ME, 'xmas-2027', ['party'], NOW);
    expect(one.ok && one.done.map((d) => d.id)).toEqual(['party']);
    expect((await loadListing(env.DB, 'lights-2027'))?.input.festival_id).toBeNull();
    expect(await carryOver(env.DB, ME, 'xmas-2027', ['walk-2026'], NOW)).toMatchObject({
      ok: false,
      status: 409,
    });
    expect(await carryOver(env.DB, ME, 'xmas-2027', ['party'], NOW)).toMatchObject({
      ok: false,
      status: 409,
    });
  });

  it('writes who carried what into the audit log', async () => {
    await events();
    await carryOver(env.DB, ME, 'xmas-2027', null, NOW);
    const log = await env.DB.prepare(
      'SELECT user_email, action, entity_id FROM audit_log ORDER BY id',
    ).all();
    expect(log.results).toHaveLength(2);
    expect(log.results.every((r) => r.user_email === ME)).toBe(true);
  });
});
