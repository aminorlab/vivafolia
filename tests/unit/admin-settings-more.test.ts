import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { dueDate } from '../../src/lib/admin/inbox-rules';
import { listMessages } from '../../src/lib/admin/inbox';
import { loadSettings, saveSettings } from '../../src/lib/admin/settings';
import {
  domainStatus,
  listReplies,
  loadEmailIdentity,
  saveEmailIdentity,
  saveReply,
  sendTest,
} from '../../src/lib/admin/settings-email';
import { reportLinkFor } from '../../src/lib/report';
import { makeSender } from '../../src/lib/email/send';
import { addListing, makeLive, resetData } from './fixtures';

const ME = 'hello@vivafolia.com';
const NOW = new Date('2026-12-18T04:00:00Z');

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM submission_replies'),
    env.DB.prepare('DELETE FROM submissions'),
    env.DB.prepare('DELETE FROM report_links'),
  ]);
  await resetData();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM audit_log'),
    env.DB.prepare(
      "DELETE FROM settings WHERE key LIKE 'email\\_%' ESCAPE '\\' OR key LIKE 'reply:%' OR key IN ('removal_reply_working_days','report_link_days','report_ranking_line')",
    ),
  ]);
});

const audit = async () =>
  (
    await env.DB.prepare('SELECT action, entity, entity_id, diff FROM audit_log ORDER BY id').all<
      Record<string, string>
    >()
  ).results;

describe('Inbox, report and email numbers', () => {
  it('start at the built-in values and are kept to sensible ranges', async () => {
    const v = await loadSettings(env.DB);
    expect(v.removal_reply_working_days).toBe(2);
    expect(v.report_link_days).toBe(30);
    expect(v.report_ranking_line).toBe(1);
    const bad = await saveSettings(env.DB, ME, { values: { removal_reply_working_days: 0 } });
    expect(bad.ok).toBe(false);
    const tooLong = await saveSettings(env.DB, ME, { values: { report_link_days: 400 } });
    expect(tooLong.ok).toBe(false);
  });

  it('a new removal deadline moves the due date the Inbox shows', async () => {
    // Tuesday 15 Dec 2026, 12:00 Singapore time
    await addListing({ id: 'sample-001' });
    await env.DB.prepare(
      `INSERT INTO submissions (type, listing_id, name, email, message, status, created_at)
       VALUES ('remove', 'sample-001', 'Sam', 'sam@example.com', 'Please remove', 'new', '2026-12-15T04:00:00Z')`,
    ).run();
    expect((await listMessages(env.DB, {}, NOW)).messages[0]!.due!.date).toBe(
      dueDate('2026-12-15T04:00:00Z', 2),
    );
    await saveSettings(env.DB, ME, { values: { removal_reply_working_days: 4 } }, NOW);
    const after = await listMessages(env.DB, {}, NOW);
    expect(after.removalDays).toBe(4);
    expect(after.messages[0]!.due!.date).toBe(dueDate('2026-12-15T04:00:00Z', 4));
  });

  it('report links last as many days as Settings says', async () => {
    await addListing({ id: 'sample-001' });
    await makeLive('sample-001');
    await saveSettings(env.DB, ME, { values: { report_link_days: 10 } }, NOW);
    const link = await reportLinkFor(env.DB, 'sample-001', ME, NOW);
    if (typeof link === 'string') throw new Error(link);
    expect(Date.parse(link.expires_at) - NOW.getTime()).toBe(10 * 86_400_000);
  });

  it('logs the change under its own section name', async () => {
    await saveSettings(env.DB, ME, { values: { report_link_days: 14 } }, NOW);
    const [row] = await audit();
    expect(row).toMatchObject({ action: 'setting', entity: 'setting', entity_id: 'reports' });
    expect(JSON.parse(row!.diff!)).toEqual({ report_link_days: [30, 14] });
  });
});

describe('Email sender', () => {
  it('starts as Angie at Vivafolia and is logged when changed', async () => {
    expect(await loadEmailIdentity(env.DB)).toEqual({
      name: 'Angie at Vivafolia',
      address: 'notifications@vivafolia.com',
      replyTo: 'hello@vivafolia.com',
    });
    const r = await saveEmailIdentity(env.DB, ME, { name: 'Vivafolia' }, NOW);
    expect(r.ok).toBe(true);
    expect((await loadEmailIdentity(env.DB)).name).toBe('Vivafolia');
    const [row] = await audit();
    expect(row).toMatchObject({ entity_id: 'email' });
    expect(JSON.parse(row!.diff!)).toEqual({ 'From name': ['Angie at Vivafolia', 'Vivafolia'] });
  });

  it('refuses a name or address that would break the From line', async () => {
    const r = await saveEmailIdentity(env.DB, ME, { name: 'A <b>', address: 'nope' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['address', 'name']);
    expect(await audit()).toHaveLength(0);
  });

  it('what Resend is told follows the saved sender', async () => {
    await saveEmailIdentity(env.DB, ME, { name: 'Vivafolia', replyTo: 'help@vivafolia.com' }, NOW);
    let sent: Record<string, unknown> = {};
    const send = makeSender({ EMAIL_DRIVER: 'resend', RESEND_API_KEY: 'k', DB: env.DB }, (async (
      _url: unknown,
      init: { body: string },
    ) => {
      sent = JSON.parse(init.body);
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch);
    expect(await sendTest('me@example.com', send)).toEqual({ ok: true });
    expect(sent.from).toBe('Vivafolia <notifications@vivafolia.com>');
    expect(sent.reply_to).toBe('help@vivafolia.com');
  });

  it('reads SPF, DKIM and DMARC from public DNS', async () => {
    const records: Record<string, string> = {
      'send.vivafolia.com': '"v=spf1 include:amazonses.com ~all"',
      'resend._domainkey.vivafolia.com': '"p=MIGfMA0GCSq"',
    };
    const fetcher = (async (url: string) => {
      const name = new URL(url).searchParams.get('name')!;
      const data = records[name];
      return Response.json({ Answer: data ? [{ type: 16, data }] : [] });
    }) as unknown as typeof fetch;
    expect(await domainStatus('notifications@vivafolia.com', fetcher)).toEqual({
      domain: 'vivafolia.com',
      spf: 'ok',
      dkim: 'ok',
      dmarc: 'missing',
    });
    const down = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect((await domainStatus('notifications@vivafolia.com', down)).dmarc).toBe('unknown');
  });
});

describe('Saved replies', () => {
  it('lists the originals and shows an edit laid over one', async () => {
    const before = (await listReplies(env.DB)).find((r) => r.id === 'fixed')!;
    expect(before.edited).toBe(false);
    const r = await saveReply(
      env.DB,
      ME,
      'fixed',
      { subject: 'Fixed: {listing}', body: 'Done.' },
      NOW,
    );
    expect(r).toEqual({ ok: true });
    const after = (await listReplies(env.DB)).find((x) => x.id === 'fixed')!;
    expect(after).toMatchObject({ subject: 'Fixed: {listing}', body: 'Done.', edited: true });
    const [row] = await audit();
    expect(row).toMatchObject({ entity_id: 'replies' });
  });

  it('puts the original back, and refuses an empty or unknown reply', async () => {
    await saveReply(env.DB, ME, 'fixed', { subject: 'x', body: 'y' }, NOW);
    expect(await saveReply(env.DB, ME, 'fixed', 'reset', NOW)).toEqual({ ok: true });
    expect((await listReplies(env.DB)).find((r) => r.id === 'fixed')!.edited).toBe(false);
    expect(
      await env.DB.prepare("SELECT 1 FROM settings WHERE key = 'reply:fixed'").first(),
    ).toBeNull();
    expect((await saveReply(env.DB, ME, 'fixed', { subject: '', body: 'x' })).ok).toBe(false);
    expect((await saveReply(env.DB, ME, 'nope', { subject: 'a', body: 'b' })).ok).toBe(false);
  });
});
