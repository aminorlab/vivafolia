import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { RETENTION } from '../../src/config/site';
import { cleanUp, monthsBefore, runCleanUp } from '../../src/jobs/clean-up';
import { addListing, resetData } from './fixtures';

const NOW = new Date('2027-01-10T00:15:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM submission_replies'),
    env.DB.prepare('DELETE FROM submissions'),
    env.DB.prepare('DELETE FROM audit_log'),
  ]);
  await resetData();
  await addListing({ id: 'sample-001' });
});

async function early(email: string, unsubscribedAt: string | null) {
  await env.DB.prepare(
    `INSERT INTO submissions (type, name, email, message, details, status, created_at, unsubscribed_at, handled_by, handled_at)
     VALUES ('early', 'Pat', ?, 'Joined', '{"opt_in":true}', 'done', ?, ?, 'system', ?)`,
  )
    .bind(email, ago(200), unsubscribedAt, ago(200))
    .run();
}
async function message(status: string, handledAt: string | null, email = 'a@example.com') {
  const r = await env.DB.prepare(
    `INSERT INTO submissions (type, listing_id, name, email, message, status, created_at, handled_at)
     VALUES ('remove', 'sample-001', 'Sam', ?, 'Please remove', ?, ?, ?)`,
  )
    .bind(email, status, ago(900), handledAt)
    .run();
  return r.meta.last_row_id;
}
const count = async () =>
  (await env.DB.prepare('SELECT COUNT(*) AS n FROM submissions').first<{ n: number }>())!.n;

describe('the numbers', () => {
  it('are 1 day (so within 2 working days) and 3 months, as Privacy says', () => {
    expect(RETENTION).toEqual({ unsubscribeDays: 1, messageMonths: 3 });
    expect(monthsBefore(new Date('2027-01-10T00:00:00Z'), 3)).toBe('2026-10-10T00:00:00.000Z');
  });
});

describe('early-access details', () => {
  it('are deleted a day after unsubscribing, not before, and never for people still on the list', async () => {
    await early('gone@example.com', ago(1.1));
    await early('exactly@example.com', ago(1));
    await early('recent@example.com', ago(0.9));
    await early('subscribed@example.com', null);
    const r = await cleanUp(env.DB, NOW);
    expect(r).toEqual({ earlyAccess: 2, messages: 0 });
    const left = (
      await env.DB.prepare('SELECT email FROM submissions ORDER BY email').all<{ email: string }>()
    ).results.map((x) => x.email);
    expect(left).toEqual(['recent@example.com', 'subscribed@example.com']);
  });
});

describe('handled messages', () => {
  it('are deleted 3 months after they were handled, with their replies', async () => {
    const old = await message('done', monthsBefore(NOW, 4));
    const rejected = await message('rejected', monthsBefore(NOW, 6));
    await env.DB.prepare(
      "INSERT INTO submission_replies (submission_id, body, sent_by, sent_at) VALUES (?, 'Done', 'hello@vivafolia.com', ?)",
    )
      .bind(old, ago(800))
      .run();
    const recent = await message('done', monthsBefore(NOW, 2));
    const r = await cleanUp(env.DB, NOW);
    expect(r.messages).toBe(2);
    const ids = (
      await env.DB.prepare('SELECT id FROM submissions').all<{ id: number }>()
    ).results.map((x) => x.id);
    expect(ids).toEqual([recent]);
    expect(ids).not.toContain(rejected);
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM submission_replies').first<{ n: number }>())!
        .n,
    ).toBe(0);
  });

  it('are never deleted while still open, however old', async () => {
    await message('new', null);
    await message('in_progress', null);
    const r = await cleanUp(env.DB, NOW);
    expect(r.messages).toBe(0);
    expect(await count()).toBe(2);
  });
});

describe('the record of it', () => {
  it('writes one entry by system with counts only, and nothing when there is nothing to do', async () => {
    await cleanUp(env.DB, NOW);
    expect(
      (await env.DB.prepare('SELECT COUNT(*) AS n FROM audit_log').first<{ n: number }>())!.n,
    ).toBe(0);
    await early('gone@example.com', ago(40));
    await message('done', monthsBefore(NOW, 26), 'private@example.com');
    await cleanUp(env.DB, NOW);
    const rows = (
      await env.DB.prepare('SELECT user_email, action, entity, entity_id, diff FROM audit_log').all<
        Record<string, string>
      >()
    ).results;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      user_email: 'system',
      action: 'delete',
      entity: 'submission',
      entity_id: 'clean-up',
    });
    expect(JSON.parse(rows[0]!.diff!)).toEqual({
      'Early-access sign-ups deleted': [1, 0],
      'Handled messages deleted': [1, 0],
    });
    expect(rows[0]!.diff).not.toMatch(/example\.com/);
  });

  it('running twice does nothing the second time, and the wrapper never throws', async () => {
    await early('gone@example.com', ago(40));
    await cleanUp(env.DB, NOW);
    expect(await cleanUp(env.DB, NOW)).toEqual({ earlyAccess: 0, messages: 0 });
    await expect(
      runCleanUp({ DB: undefined as unknown as D1Database }, NOW),
    ).resolves.toBeUndefined();
  });
});
