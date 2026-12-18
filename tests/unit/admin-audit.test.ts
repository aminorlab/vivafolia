import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { auditStatement, diffOf, writeAudit } from '../../src/lib/admin/audit';

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM audit_log').run();
});

describe('diffOf', () => {
  it('lists only what changed, as [old, new]', () => {
    expect(diffOf({ name: 'A', cost: 'Free', n: 1 }, { name: 'B', cost: 'Free', n: 2 })).toEqual({
      name: ['A', 'B'],
      n: [1, 2],
    });
  });

  it('treats missing and null the same, and is empty when nothing changed', () => {
    expect(diffOf({ a: null }, { a: undefined })).toEqual({});
    expect(diffOf({ a: 'x' }, { a: 'x' })).toEqual({});
  });
});

describe('the audit log', () => {
  it('records who did what to which thing', async () => {
    await writeAudit(env.DB, {
      email: 'hello@vivafolia.com',
      action: 'update',
      entity: 'listing',
      entityId: 'sg-light-show',
      diff: { name: ['Old', 'New'] },
    });
    const row = await env.DB.prepare('SELECT * FROM audit_log').first<Record<string, string>>();
    expect(row).toMatchObject({
      user_email: 'hello@vivafolia.com',
      action: 'update',
      entity: 'listing',
      entity_id: 'sg-light-show',
    });
    expect(JSON.parse(row!.diff)).toEqual({ name: ['Old', 'New'] });
    expect(Date.parse(row!.created_at)).not.toBeNaN();
  });

  it('stores no diff when there is nothing to compare', async () => {
    await writeAudit(env.DB, {
      email: 'a@b.co',
      action: 'create',
      entity: 'listing',
      entityId: 'x',
    });
    const row = await env.DB.prepare('SELECT diff FROM audit_log').first<{ diff: string | null }>();
    expect(row?.diff).toBeNull();
  });

  it('goes in the same batch as the change, so both happen or neither does', async () => {
    const bad = env.DB.prepare(
      "INSERT INTO team_members (email, role, created_at) VALUES ('not-an-email', 'owner', 'x')",
    );
    await expect(
      env.DB.batch([
        bad,
        auditStatement(env.DB, {
          email: 'a@b.co',
          action: 'create',
          entity: 'team',
          entityId: 'x',
        }),
      ]),
    ).rejects.toThrow();
    const n = await env.DB.prepare('SELECT count(*) AS n FROM audit_log').first<{ n: number }>();
    expect(n?.n).toBe(0);
  });
});
