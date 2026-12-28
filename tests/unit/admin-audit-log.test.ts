import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { auditCsv, loadAuditLog, queryFrom, undoChange } from '../../src/lib/admin/audit-log';
import { auditStatement, writeAudit } from '../../src/lib/admin/audit';
import { createDraft, loadListing, saveListing } from '../../src/lib/admin/listing-service';
import { resetData } from './fixtures';

const ME = 'hello@vivafolia.com';
const NOW = new Date('2026-12-18T04:00:00Z');
const q = (s = '') => queryFrom(new URLSearchParams(s));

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

async function made() {
  const r = await createDraft(env.DB, ME, finished, NOW);
  if (!r.ok) throw new Error('draft failed');
  await env.DB.prepare('DELETE FROM audit_log').run();
  return r.id;
}

beforeEach(async () => {
  await resetData();
  await env.DB.prepare('DELETE FROM audit_log').run();
});

describe('reading the audit log', () => {
  it('lists newest first with the listing name, the person and their changes', async () => {
    const id = await made();
    await saveListing(env.DB, ME, id, { cost_text: 'S$25', is_free: false }, { now: NOW });
    await writeAudit(env.DB, {
      email: 'system',
      action: 'create',
      entity: 'listing',
      entityId: id,
    });
    const page = await loadAuditLog(env.DB, q('period=all'), NOW);
    expect(page.total).toBe(2);
    expect(page.rows[0]).toMatchObject({
      isSystem: true,
      role: 'Nightly job',
      label: 'Yi Peng Lantern Festival',
    });
    const update = page.rows[1]!;
    expect(update).toMatchObject({ action: 'update', canUndo: true, entityWord: 'listing' });
    expect(update.changes.map((c) => c.field)).toContain('Cost text');
    expect(update.changes.find((c) => c.field === 'Cost text')).toMatchObject({
      from: 'Free',
      to: 'S$25',
    });
  });

  it('filters by search, person, type and system jobs', async () => {
    const id = await made();
    await saveListing(env.DB, ME, id, { cost_text: 'S$25' }, { now: NOW });
    await writeAudit(env.DB, {
      email: 'system',
      action: 'create',
      entity: 'listing',
      entityId: id,
    });
    await writeAudit(env.DB, {
      email: 'a@example.com',
      action: 'update',
      entity: 'country',
      entityId: 'sg',
    });
    const all = (s: string) => loadAuditLog(env.DB, q(`period=all&${s}`), NOW);
    expect((await all('q=yi+peng')).total).toBe(2);
    expect((await all('q=singapore')).total).toBe(1);
    expect((await all(`person=${ME}`)).total).toBe(1);
    expect((await all('type=countries')).total).toBe(1);
    expect((await all('type=system')).total).toBe(1);
    expect((await all('type=imports')).total).toBe(0);
  });

  it('keeps to the period', async () => {
    await auditStatement(
      env.DB,
      { email: ME, action: 'update', entity: 'setting', entityId: 'recheck' },
      new Date('2026-01-01T00:00:00Z'),
    ).run();
    expect((await loadAuditLog(env.DB, q('period=30'), new Date())).total).toBe(0);
    expect((await loadAuditLog(env.DB, q('period=all'), new Date())).total).toBe(1);
  });

  it('writes a CSV with the changes spelled out', async () => {
    const id = await made();
    await saveListing(env.DB, ME, id, { cost_text: 'S$25' }, { now: NOW });
    const csv = await auditCsv(env.DB, q('period=all'), NOW);
    expect(csv.split('\r\n')[0]).toContain('Time (UTC),Who,Role');
    expect(csv).toContain('Cost text: Free → S$25');
  });
});

describe('undoing a change', () => {
  it('puts the old value back and logs it as a new entry', async () => {
    const id = await made();
    await saveListing(env.DB, ME, id, { cost_text: 'S$25' }, { now: NOW });
    const entry = await env.DB.prepare('SELECT id FROM audit_log ORDER BY id DESC').first<{
      id: number;
    }>();
    const r = await undoChange(env.DB, 'editor@example.com', entry!.id, NOW);
    expect(r.ok).toBe(true);
    expect((await loadListing(env.DB, id))?.input.cost_text).toBe('Free');
    const rows = (
      await env.DB.prepare('SELECT action, user_email FROM audit_log ORDER BY id').all<{
        action: string;
        user_email: string;
      }>()
    ).results;
    expect(rows.map((x) => x.action)).toEqual(['update', 'undo']);
    expect(rows[1]!.user_email).toBe('editor@example.com');
  });

  it('refuses when the field has changed again since', async () => {
    const id = await made();
    await saveListing(env.DB, ME, id, { cost_text: 'S$25' }, { now: NOW });
    const first = await env.DB.prepare('SELECT id FROM audit_log ORDER BY id DESC').first<{
      id: number;
    }>();
    await saveListing(env.DB, ME, id, { cost_text: 'S$30' }, { now: NOW });
    const r = await undoChange(env.DB, ME, first!.id, NOW);
    expect(r).toMatchObject({ ok: false, status: 409 });
    expect((await loadListing(env.DB, id))?.input.cost_text).toBe('S$30');
  });

  it('only undoes listing edits', async () => {
    await writeAudit(env.DB, {
      email: ME,
      action: 'update',
      entity: 'country',
      entityId: 'sg',
      diff: { intro: ['a', 'b'] },
    });
    const e = await env.DB.prepare('SELECT id FROM audit_log').first<{ id: number }>();
    expect(await undoChange(env.DB, ME, e!.id, NOW)).toMatchObject({ ok: false, status: 409 });
    expect(await undoChange(env.DB, ME, 99999, NOW)).toMatchObject({ ok: false, status: 404 });
  });
});
