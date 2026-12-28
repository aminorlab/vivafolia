import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadAuditLog, queryFrom, undoChange } from '../../src/lib/admin/audit-log';
import { readFreshness } from '../../src/lib/admin/freshness';
import { parseListingInput, publishChecks } from '../../src/lib/admin/listing-input';
import {
  checkValues,
  inviteMember,
  loadCategories,
  loadSettings,
  loadTeam,
  removeMember,
  saveSettings,
} from '../../src/lib/admin/settings';
import { addListing, resetData } from './fixtures';

const ME = 'hello@vivafolia.com';
const NOW = new Date('2026-12-18T04:00:00Z');

beforeEach(async () => {
  await resetData();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM audit_log'),
    env.DB.prepare(
      "DELETE FROM settings WHERE key LIKE 'recheck_%' OR key IN ('publish_source_max_days','duplicate_warning')",
    ),
    env.DB.prepare("DELETE FROM team_members WHERE email LIKE '%@settings.test'"),
    env.DB.prepare(
      "INSERT OR IGNORE INTO team_members (email, role, created_at) VALUES ('hello@vivafolia.com', 'owner', '2026-11-01T00:00:00Z')",
    ),
  ]);
});

const audit = async () =>
  (
    await env.DB.prepare(
      'SELECT user_email, action, entity, entity_id, diff FROM audit_log ORDER BY id',
    ).all<Record<string, string>>()
  ).results;

describe('settings values', () => {
  it('fall back to the built-in numbers when nothing is stored', async () => {
    const s = await loadSettings(env.DB);
    expect(s).toMatchObject({
      recheck_source_days: 30,
      recheck_soon_days: 42,
      recheck_soon_every: 7,
      publish_source_max_days: 60,
      duplicate_warning: 1,
    });
  });

  it('accept whole numbers in range and on/off switches, and refuse the rest', () => {
    expect(checkValues({ recheck_source_days: '45', duplicate_warning: false })).toEqual({
      ok: true,
      values: { recheck_source_days: 45, duplicate_warning: 0 },
    });
    expect(checkValues({ recheck_source_days: 0 })).toMatchObject({ ok: false, status: 422 });
    expect(checkValues({ recheck_soon_every: 1.5 })).toMatchObject({ ok: false });
    expect(checkValues({ recheck_source_days: 999 })).toMatchObject({ ok: false });
    expect(checkValues({ duplicate_warning: 'yes' })).toMatchObject({ ok: false });
  });

  it('save only what changed, with one audit entry per section', async () => {
    const r = await saveSettings(
      env.DB,
      ME,
      { values: { recheck_source_days: 45, recheck_soon_days: 42, publish_source_max_days: 30 } },
      NOW,
    );
    expect(r.ok).toBe(true);
    const s = await loadSettings(env.DB);
    expect(s.recheck_source_days).toBe(45);
    expect(s.publish_source_max_days).toBe(30);
    const rows = await audit();
    expect(rows.map((x) => [x.action, x.entity, x.entity_id])).toEqual([
      ['setting', 'setting', 'recheck'],
      ['setting', 'setting', 'publishing'],
    ]);
    expect(JSON.parse(rows[0]!.diff!)).toEqual({ recheck_source_days: [30, 45] });
    // saving the same numbers again writes nothing
    await saveSettings(env.DB, ME, { values: { recheck_source_days: 45 } }, NOW);
    expect(await audit()).toHaveLength(2);
  });

  it('refuse bad values without saving anything', async () => {
    const r = await saveSettings(
      env.DB,
      ME,
      { values: { recheck_source_days: 45, recheck_soon_every: 0 } },
      NOW,
    );
    expect(r).toMatchObject({ ok: false, status: 422 });
    expect((await loadSettings(env.DB)).recheck_source_days).toBe(30);
    expect(await audit()).toHaveLength(0);
  });
});

describe('the rules take effect', () => {
  it('re-check rules change when a listing needs a re-check', async () => {
    await addListing({
      id: 'old-source',
      status: 'published',
      start_date: '2027-09-01',
      end_date: '2027-09-02',
      date_status: 'confirmed',
    });
    const checked = new Date(Date.now() - 35 * 86_400_000).toISOString().slice(0, 10);
    await env.DB.prepare(
      'INSERT INTO listing_sources (listing_id, url, domain, last_checked, is_primary) VALUES (?, ?, ?, ?, 1)',
    )
      .bind('old-source', 'https://example.com/x', 'example.com', checked)
      .run();
    expect((await readFreshness(env.DB, 'old-source'))?.reason).toBe('Source older than 30 days');
    await saveSettings(env.DB, ME, { values: { recheck_source_days: 60 } }, NOW);
    expect((await readFreshness(env.DB, 'old-source'))?.reason).toBeNull();
    await saveSettings(env.DB, ME, { values: { recheck_source_days: 20 } }, NOW);
    expect((await readFreshness(env.DB, 'old-source'))?.reason).toBe('Source older than 20 days');
  });

  it('the publish source age is a parameter of the checklist', () => {
    const parsed = parseListingInput(
      {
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
          { url: 'https://example.com/yi-peng', note: 'dates', last_checked: '2026-11-01' },
        ],
      },
      null,
    );
    if (!parsed.ok) throw new Error('fixture is not valid');
    const input = parsed.input;
    const source = (days: number) =>
      publishChecks(input, '2026-12-18', days).find((c) => c.id === 'source');
    expect(source(60)?.ok).toBe(true);
    expect(source(30)?.ok).toBe(false);
    expect(source(30)?.message).toContain('last 30 days');
  });
});

describe('categories', () => {
  it('rename and reorder, keeping all of them, and log it', async () => {
    const before = await loadCategories(env.DB);
    const next = [...before]
      .reverse()
      .map((c) => ({ id: c.id, label: c.id === before[0]!.id ? 'Glow' : c.label }));
    expect((await saveSettings(env.DB, ME, { categories: next }, NOW)).ok).toBe(true);
    const after = await loadCategories(env.DB);
    expect(after.map((c) => c.id)).toEqual(next.map((c) => c.id));
    expect(after.find((c) => c.id === before[0]!.id)?.label).toBe('Glow');
    const [entry] = await audit();
    expect(entry).toMatchObject({ entity_id: 'categories' });
    expect(JSON.parse(entry!.diff!).order).toBeTruthy();
  });

  it('refuse a missing category or an empty name', async () => {
    const before = await loadCategories(env.DB);
    const some = before.slice(1).map((c) => ({ id: c.id, label: c.label }));
    expect(await saveSettings(env.DB, ME, { categories: some }, NOW)).toMatchObject({
      ok: false,
      status: 422,
    });
    const blank = before.map((c, i) => ({ id: c.id, label: i === 0 ? '  ' : c.label }));
    expect(await saveSettings(env.DB, ME, { categories: blank }, NOW)).toMatchObject({
      ok: false,
      status: 422,
    });
  });
});

describe('team', () => {
  it('invite, refuse duplicates and bad emails, and remove', async () => {
    expect((await inviteMember(env.DB, ME, ' Helper@Settings.test ', 'editor', NOW)).ok).toBe(true);
    expect((await loadTeam(env.DB)).find((m) => m.email === 'helper@settings.test')).toMatchObject({
      role: 'editor',
      invited_by: ME,
    });
    expect(await inviteMember(env.DB, ME, 'helper@settings.test', 'editor', NOW)).toMatchObject({
      ok: false,
      status: 409,
    });
    expect(await inviteMember(env.DB, ME, 'nope', 'editor', NOW)).toMatchObject({
      ok: false,
      status: 422,
    });
    expect(await inviteMember(env.DB, ME, 'x@settings.test', 'boss', NOW)).toMatchObject({
      ok: false,
      status: 422,
    });
    expect((await removeMember(env.DB, ME, 'helper@settings.test', NOW)).ok).toBe(true);
    expect((await audit()).map((a) => [a.action, a.entity])).toEqual([
      ['create', 'team'],
      ['delete', 'team'],
    ]);
  });

  it('never remove yourself or the last owner', async () => {
    expect(await removeMember(env.DB, ME, ME, NOW)).toMatchObject({ ok: false, status: 409 });
    await env.DB.prepare('DELETE FROM team_members WHERE email NOT IN (?)').bind(ME).run();
    await inviteMember(env.DB, ME, 'e@settings.test', 'editor', NOW);
    expect(await removeMember(env.DB, 'e@settings.test', ME, NOW)).toMatchObject({
      ok: false,
      status: 409,
    });
  });
});

describe('undoing a settings change', () => {
  it('puts the numbers back and logs it, but not after they moved again', async () => {
    await saveSettings(env.DB, ME, { values: { recheck_source_days: 45 } }, NOW);
    const first = await env.DB.prepare('SELECT id FROM audit_log ORDER BY id DESC').first<{
      id: number;
    }>();
    const page = await loadAuditLog(env.DB, queryFrom(new URLSearchParams('period=all')), NOW);
    expect(page.rows[0]).toMatchObject({ label: 'Re-check rules', canUndo: true });
    await saveSettings(env.DB, ME, { values: { recheck_source_days: 50 } }, NOW);
    expect(await undoChange(env.DB, ME, first!.id, NOW)).toMatchObject({ ok: false, status: 409 });
    const second = await env.DB.prepare('SELECT id FROM audit_log ORDER BY id DESC').first<{
      id: number;
    }>();
    expect((await undoChange(env.DB, ME, second!.id, NOW)).ok).toBe(true);
    expect((await loadSettings(env.DB)).recheck_source_days).toBe(45);
    expect((await audit()).at(-1)).toMatchObject({
      action: 'undo',
      entity: 'setting',
      entity_id: 'recheck',
    });
  });
});
