import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  archiveListing,
  createDraft,
  deleteDraft,
  findDuplicates,
  loadListing,
  publishListing,
  readListing,
  restoreListing,
  saveListing,
} from '../../src/lib/admin/listing-service';
import { parseListingInput } from '../../src/lib/admin/listing-input';
import { resetData } from './fixtures';

const ME = 'hello@vivafolia.com';
const NOW = new Date('2026-12-18T04:00:00Z');

const finished = {
  kind: 'festival',
  name: 'Yi Peng Lantern Festival',
  type_label: 'Lantern festival',
  category_id: 'lights',
  one_line: 'Thousands of paper lanterns released into the night sky.',
  country_id: 'sg',
  venue_name: 'Gardens by the Bay',
  locality: 'Singapore',
  date_status: 'confirmed',
  start_date: '2027-11-25',
  end_date: '2027-11-26',
  cost_text: 'Free',
  is_free: true,
  official_url: 'https://example.com/yi-peng',
  sources: [
    { url: 'https://example.com/yi-peng', note: 'dates, venue', last_checked: '2026-12-18' },
  ],
};

async function audit() {
  const { results } = await env.DB.prepare(
    'SELECT user_email, action, entity, entity_id, diff FROM audit_log ORDER BY id',
  ).all<{
    user_email: string;
    action: string;
    entity: string;
    entity_id: string;
    diff: string | null;
  }>();
  return results;
}

async function must<T extends { ok: boolean }>(
  promise: Promise<T>,
): Promise<Extract<T, { ok: true }>> {
  const r = await promise;
  if (!r.ok) throw new Error('expected success: ' + JSON.stringify(r));
  return r as Extract<T, { ok: true }>;
}

beforeEach(async () => {
  await resetData();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM audit_log'),
    env.DB.prepare('DELETE FROM listing_times'),
    env.DB.prepare('DELETE FROM listing_sources'),
  ]);
});

describe('createDraft', () => {
  it('starts an untitled draft from just a kind and a country, and logs it', async () => {
    const r = await must(createDraft(env.DB, ME, { kind: 'event', country_id: 'sg' }, NOW));
    expect(r.id).toMatch(/^draft-[0-9a-f]{8}$/);
    const stored = await loadListing(env.DB, r.id);
    expect(stored?.status).toBe('draft');
    expect(stored?.input.name).toBe('Untitled draft');
    expect(stored?.updated_at).toBe(NOW.toISOString());
    expect(r.checklist.filter((c) => !c.ok).length).toBeGreaterThan(5);
    const log = await audit();
    expect(log).toEqual([
      { user_email: ME, action: 'create', entity: 'listing', entity_id: r.id, diff: null },
    ]);
  });

  it('rejects an unknown country or category, naming the field, and writes nothing', async () => {
    const bad = await createDraft(
      env.DB,
      ME,
      { kind: 'event', country_id: 'zz', category_id: 'nope' },
      NOW,
    );
    expect(bad).toMatchObject({ ok: false, status: 422 });
    if (!bad.ok)
      expect(Object.keys(bad.errors ?? {}).sort()).toEqual(['category_id', 'country_id']);
    expect(await audit()).toEqual([]);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM listings').first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it('rejects a bad shape (for example an http link) with the field named', async () => {
    const bad = await createDraft(
      env.DB,
      ME,
      { kind: 'event', country_id: 'sg', official_url: 'http://x.com' },
      NOW,
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors?.official_url).toMatch(/https/);
  });

  it('keeps times and sources with a draft', async () => {
    const r = await must(
      createDraft(
        env.DB,
        ME,
        {
          ...finished,
          times_mode: 'start_end',
          times: [{ start_time: '19:45', end_time: '00:15' }],
        },
        NOW,
      ),
    );
    const stored = await loadListing(env.DB, r.id);
    expect(stored?.input.times).toEqual([
      { days: 'all', start_time: '19:45', end_time: '00:15', last_entry: null },
    ]);
    expect(stored?.input.sources[0]).toMatchObject({
      url: 'https://example.com/yi-peng',
      is_primary: true,
    });
    const row = await env.DB.prepare('SELECT domain FROM listing_sources WHERE listing_id = ?')
      .bind(r.id)
      .first<{ domain: string }>();
    expect(row?.domain).toBe('example.com');
  });

  it('creates the series for a yearly draft, and refuses one with no usual month', async () => {
    const yearly = {
      ...finished,
      series: {
        date_pattern: 'fixed',
        pattern_rule: '11-25',
        usually_text: 'Usually late November',
      },
    };
    const r = await must(createDraft(env.DB, ME, yearly, NOW));
    const stored = await loadListing(env.DB, r.id);
    expect(stored?.series_id).toMatch(/^draft-/);
    expect(stored?.input.edition_year).toBe(2027);
    expect(stored?.input.series?.date_pattern).toBe('fixed');
    const noMonth = await createDraft(
      env.DB,
      ME,
      { kind: 'festival', country_id: 'sg', series: { date_pattern: 'announced' } },
      NOW,
    );
    expect(noMonth.ok).toBe(false);
    if (!noMonth.ok) expect(noMonth.errors?.['series.usual_month']).toBeDefined();
  });
});

describe('saveListing', () => {
  it('saves only what changed, bumps updated_at and logs the difference', async () => {
    const { id } = await must(createDraft(env.DB, ME, finished, NOW));
    await env.DB.prepare('DELETE FROM audit_log').run();
    const later = new Date('2026-12-18T05:00:00Z');
    const r = await must(
      saveListing(
        env.DB,
        'angie@example.com',
        id,
        { cost_text: 'S$25', is_free: false },
        { now: later },
      ),
    );
    expect(r.updated_at).toBe(later.toISOString());
    const stored = await loadListing(env.DB, id);
    expect(stored?.input.cost_text).toBe('S$25');
    expect(stored?.input.name).toBe('Yi Peng Lantern Festival');
    const [entry] = await audit();
    expect(entry).toMatchObject({
      user_email: 'angie@example.com',
      action: 'update',
      entity_id: id,
    });
    expect(JSON.parse(entry!.diff!)).toEqual({
      cost_text: ['Free', 'S$25'],
      is_free: [true, false],
    });
  });

  it('does nothing, and logs nothing, when nothing changed', async () => {
    const { id, updated_at } = await must(createDraft(env.DB, ME, finished, NOW));
    await env.DB.prepare('DELETE FROM audit_log').run();
    const r = await must(
      saveListing(env.DB, ME, id, { cost_text: 'Free' }, { now: new Date('2026-12-19T00:00:00Z') }),
    );
    expect(r.updated_at).toBe(updated_at);
    expect(await audit()).toEqual([]);
  });

  it('keeps an untitled draft untitled when the name is cleared', async () => {
    const { id } = await must(createDraft(env.DB, ME, finished, NOW));
    await must(saveListing(env.DB, ME, id, { name: '  ' }, { now: NOW }));
    expect((await loadListing(env.DB, id))?.input.name).toBe('Untitled draft');
  });

  it('replaces times and sources when they are sent', async () => {
    const { id } = await must(createDraft(env.DB, ME, finished, NOW));
    await must(
      saveListing(
        env.DB,
        ME,
        id,
        {
          times_mode: 'sessions',
          times: [{ start_time: '19:45' }, { start_time: '20:45' }],
          sources: [{ url: 'https://other.example/page', last_checked: '2026-12-18' }],
        },
        { now: NOW },
      ),
    );
    const stored = await loadListing(env.DB, id);
    expect(stored?.input.times.map((t) => t.start_time)).toEqual(['19:45', '20:45']);
    expect(stored?.input.sources.map((s) => s.url)).toEqual(['https://other.example/page']);
  });

  it('catches two people editing at once', async () => {
    const { id, updated_at } = await must(createDraft(env.DB, ME, finished, NOW));
    await must(
      saveListing(env.DB, ME, id, { cost_text: 'S$10' }, { now: new Date('2026-12-18T06:00:00Z') }),
    );
    const clash = await saveListing(
      env.DB,
      ME,
      id,
      { cost_text: 'S$20' },
      { ifUpdatedAt: updated_at },
    );
    expect(clash).toMatchObject({ ok: false, status: 409 });
    expect((await loadListing(env.DB, id))?.input.cost_text).toBe('S$10');
  });

  it('names the field when a save is invalid, and writes nothing', async () => {
    const { id } = await must(createDraft(env.DB, ME, finished, NOW));
    await env.DB.prepare('DELETE FROM audit_log').run();
    const bad = await saveListing(env.DB, ME, id, { end_date: '2027-11-01' });
    expect(bad).toMatchObject({ ok: false, status: 422 });
    if (!bad.ok) expect(bad.errors?.end_date).toMatch(/before/);
    expect(await audit()).toEqual([]);
    expect((await loadListing(env.DB, id))?.input.end_date).toBe('2027-11-26');
  });

  it('404s for a missing listing and refuses an archived one', async () => {
    expect(await saveListing(env.DB, ME, 'nope', {})).toMatchObject({ ok: false, status: 404 });
    const { id } = await must(createDraft(env.DB, ME, finished, NOW));
    await archiveListing(env.DB, ME, id, NOW);
    expect(await saveListing(env.DB, ME, id, { cost_text: 'S$1' })).toMatchObject({
      ok: false,
      status: 409,
    });
  });

  it('turns a one-off draft into a yearly one and back, without leaving a stray series', async () => {
    const { id } = await must(createDraft(env.DB, ME, finished, NOW));
    await must(
      saveListing(
        env.DB,
        ME,
        id,
        {
          series: {
            date_pattern: 'fixed',
            pattern_rule: '11-25',
            usually_text: 'Usually late November',
          },
        },
        { now: NOW },
      ),
    );
    expect((await loadListing(env.DB, id))?.series_id).not.toBeNull();
    await must(saveListing(env.DB, ME, id, { series: null }, { now: NOW }));
    expect((await loadListing(env.DB, id))?.series_id).toBeNull();
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM series').first<{ n: number }>();
    expect(n?.n).toBe(0);
  });
});

describe('publishListing', () => {
  it('refuses an unfinished draft and lists every field to fix, changing nothing', async () => {
    const { id } = await must(createDraft(env.DB, ME, { kind: 'event', country_id: 'sg' }, NOW));
    await env.DB.prepare('DELETE FROM audit_log').run();
    const r = await publishListing(env.DB, ME, id, { now: NOW });
    expect(r).toMatchObject({ ok: false, status: 422 });
    if (!r.ok) {
      expect(r.message).toMatch(/^Publish · \d+ to fix$/);
      expect(Object.keys(r.errors ?? {})).toEqual(
        expect.arrayContaining([
          'name',
          'category_id',
          'one_line',
          'typical_month',
          'venue_name',
          'cost_text',
          'official_url',
          'sources',
        ]),
      );
      expect(r.checklist?.some((c) => !c.ok)).toBe(true);
    }
    expect((await loadListing(env.DB, id))?.status).toBe('draft');
    expect(await audit()).toEqual([]);
  });

  it('publishes a finished draft, giving it a permanent address from its name', async () => {
    const draft = await must(createDraft(env.DB, ME, finished, NOW));
    await must(
      saveListing(
        env.DB,
        ME,
        draft.id,
        { times_mode: 'start_end', times: [{ start_time: '19:00' }] },
        { now: NOW },
      ),
    );
    await env.DB.prepare('DELETE FROM audit_log').run();
    const r = await must(publishListing(env.DB, ME, draft.id, { now: NOW }));
    expect(r.id).toBe('yi-peng-lantern-festival');
    expect(r.path_id).toBe('yi-peng-lantern-festival');
    expect(await loadListing(env.DB, draft.id)).toBeNull();
    const stored = await loadListing(env.DB, r.id);
    expect(stored?.status).toBe('published');
    expect(stored?.published_at).toBe(NOW.toISOString());
    // The children moved with it.
    expect(stored?.input.times).toHaveLength(1);
    expect(stored?.input.sources).toHaveLength(1);
    const [entry] = await audit();
    expect(entry).toMatchObject({ action: 'publish', entity_id: r.id });
    expect(JSON.parse(entry!.diff!)).toEqual({
      status: ['draft', 'published'],
      id: [draft.id, r.id],
    });
  });

  it('adds a number when the address is taken', async () => {
    const a = await must(createDraft(env.DB, ME, finished, NOW));
    await must(publishListing(env.DB, ME, a.id, { now: NOW }));
    const b = await must(createDraft(env.DB, ME, finished, NOW));
    const second = await must(publishListing(env.DB, ME, b.id, { now: NOW }));
    expect(second.id).toBe('yi-peng-lantern-festival-2');
  });

  it('gives a yearly edition its series address and a year', async () => {
    const yearly = {
      ...finished,
      series: {
        date_pattern: 'fixed',
        pattern_rule: '11-25',
        usually_text: 'Usually late November',
      },
    };
    const draft = await must(createDraft(env.DB, ME, yearly, NOW));
    const r = await must(publishListing(env.DB, ME, draft.id, { now: NOW }));
    expect(r.id).toBe('yi-peng-lantern-festival-2027');
    expect(r.path_id).toBe('yi-peng-lantern-festival');
    const stored = await loadListing(env.DB, r.id);
    expect(stored?.series_id).toBe('yi-peng-lantern-festival');
    expect(stored?.input.series?.usual_month).toBe(11);
  });

  it('moves an event that points at a draft festival when the festival gets its address', async () => {
    const fest = await must(createDraft(env.DB, ME, finished, NOW));
    const evt = await must(
      createDraft(
        env.DB,
        ME,
        { ...finished, kind: 'event', name: 'Lantern Walk', festival_id: fest.id },
        NOW,
      ),
    );
    const published = await must(publishListing(env.DB, ME, fest.id, { now: NOW }));
    expect((await loadListing(env.DB, evt.id))?.input.festival_id).toBe(published.id);
  });

  it('refuses a second publish, and an archived listing', async () => {
    const { id } = await must(createDraft(env.DB, ME, finished, NOW));
    const p = await must(publishListing(env.DB, ME, id, { now: NOW }));
    expect(await publishListing(env.DB, ME, p.id, { now: NOW })).toMatchObject({
      ok: false,
      status: 409,
    });
    await archiveListing(env.DB, ME, p.id, NOW);
    expect(await publishListing(env.DB, ME, p.id, { now: NOW })).toMatchObject({
      ok: false,
      status: 409,
    });
  });

  it('refuses a source that is too old', async () => {
    const stale = {
      ...finished,
      sources: [{ url: 'https://example.com/a', last_checked: '2026-09-01' }],
    };
    const { id } = await must(createDraft(env.DB, ME, stale, NOW));
    const r = await publishListing(env.DB, ME, id, { now: NOW });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors?.sources).toMatch(/60 days/);
  });
});

describe('a published listing', () => {
  it('can be updated while it stays complete, and not into an unfinished state', async () => {
    const d = await must(createDraft(env.DB, ME, finished, NOW));
    const { id } = await must(publishListing(env.DB, ME, d.id, { now: NOW }));
    await must(saveListing(env.DB, ME, id, { cost_text: 'S$12' }, { now: NOW }));
    const bad = await saveListing(env.DB, ME, id, { one_line: 'Too short' }, { now: NOW });
    expect(bad).toMatchObject({ ok: false, status: 422 });
    if (!bad.ok)
      expect(bad.errors?.one_line).toBe('Write at least 20 characters in your own words.');
    expect((await loadListing(env.DB, id))?.input.one_line).toMatch(/paper lanterns/);
    const noSwitch = await saveListing(
      env.DB,
      ME,
      id,
      { series: { date_pattern: 'announced', usual_month: 11 } },
      { now: NOW },
    );
    expect(noSwitch).toMatchObject({ ok: false, status: 422 });
  });
});

describe('archive, restore and delete', () => {
  it('archives and restores, logging each', async () => {
    const d = await must(createDraft(env.DB, ME, finished, NOW));
    const { id } = await must(publishListing(env.DB, ME, d.id, { now: NOW }));
    await env.DB.prepare('DELETE FROM audit_log').run();
    await must(archiveListing(env.DB, ME, id, NOW));
    expect((await loadListing(env.DB, id))?.status).toBe('archived');
    expect(await archiveListing(env.DB, ME, id, NOW)).toMatchObject({ ok: false, status: 409 });
    await must(restoreListing(env.DB, ME, id, NOW));
    expect((await loadListing(env.DB, id))?.status).toBe('draft');
    expect(await restoreListing(env.DB, ME, id, NOW)).toMatchObject({ ok: false, status: 409 });
    const log = await audit();
    expect(log.map((l) => l.action)).toEqual(['archive', 'restore']);
    expect(JSON.parse(log[0]!.diff!)).toEqual({ status: ['published', 'archived'] });
  });

  it('deletes a draft with its rows and its series, and refuses a published listing', async () => {
    const yearly = {
      ...finished,
      series: {
        date_pattern: 'fixed',
        pattern_rule: '11-25',
        usually_text: 'Usually late November',
      },
      times_mode: 'start_end',
      times: [{ start_time: '19:00' }],
    };
    const d = await must(createDraft(env.DB, ME, yearly, NOW));
    await env.DB.prepare('DELETE FROM audit_log').run();
    await must(deleteDraft(env.DB, ME, d.id, NOW));
    for (const t of ['listings', 'listing_times', 'listing_sources', 'series']) {
      const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first<{ n: number }>();
      expect([t, n?.n]).toEqual([t, 0]);
    }
    const [entry] = await audit();
    expect(entry).toMatchObject({ action: 'delete', entity_id: d.id });
    expect(JSON.parse(entry!.diff!)).toEqual({ name: ['Yi Peng Lantern Festival', null] });

    const p = await must(createDraft(env.DB, ME, finished, NOW));
    const pub = await must(publishListing(env.DB, ME, p.id, { now: NOW }));
    expect(await deleteDraft(env.DB, ME, pub.id, NOW)).toMatchObject({ ok: false, status: 409 });
  });

  it('keeps a festival that still has events during it', async () => {
    const fest = await must(createDraft(env.DB, ME, finished, NOW));
    await must(
      createDraft(
        env.DB,
        ME,
        { ...finished, kind: 'event', name: 'Walk', festival_id: fest.id },
        NOW,
      ),
    );
    expect(await deleteDraft(env.DB, ME, fest.id, NOW)).toMatchObject({ ok: false, status: 409 });
  });
});

describe('readListing and duplicates', () => {
  it('returns the form, the checklist and possible duplicates together', async () => {
    const a = await must(createDraft(env.DB, ME, finished, NOW));
    const b = await must(
      createDraft(
        env.DB,
        ME,
        {
          ...finished,
          name: 'Yi Peng Lantern Festival 2027',
          start_date: '2027-11-27',
          end_date: null,
        },
        NOW,
      ),
    );
    const read = await must(readListing(env.DB, b.id, NOW));
    expect(read.status).toBe('draft');
    expect(read.listing.name).toBe('Yi Peng Lantern Festival 2027');
    expect(read.checklist.every((c) => c.ok)).toBe(true);
    expect(read.duplicates.map((d) => d.id)).toEqual([a.id]);
    expect(await readListing(env.DB, 'nope')).toMatchObject({ ok: false, status: 404 });
  });

  it('does not flag different names, far-apart dates, other countries or archived listings', async () => {
    const a = await must(createDraft(env.DB, ME, finished, NOW));
    const input = (over: Record<string, unknown>) => {
      const r = parseListingInput({ ...finished, ...over });
      if (!r.ok) throw new Error('bad');
      return r.input;
    };
    expect(await findDuplicates(env.DB, null, input({ name: 'Marina Bay Countdown' }))).toEqual([]);
    expect(
      await findDuplicates(env.DB, null, input({ start_date: '2027-12-20', end_date: null })),
    ).toEqual([]);
    expect(await findDuplicates(env.DB, null, input({ country_id: 'jp' }))).toEqual([]);
    expect((await findDuplicates(env.DB, null, input({}))).map((d) => d.id)).toEqual([a.id]);
    await archiveListing(env.DB, ME, a.id, NOW);
    expect(await findDuplicates(env.DB, null, input({}))).toEqual([]);
    expect(await findDuplicates(env.DB, null, input({ name: 'Untitled draft' }))).toEqual([]);
  });
});
