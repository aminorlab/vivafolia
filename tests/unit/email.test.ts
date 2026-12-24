import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendReply } from '../../src/lib/admin/inbox';
import { buildFormReply, sendFormReply } from '../../src/lib/email/form-replies';
import { compose, heading, paragraph, signoff, wrapReply } from '../../src/lib/email/layout';
import { makeSender, type OutgoingEmail } from '../../src/lib/email/send';
import {
  readUnsubscribeToken,
  unsubscribe,
  unsubscribeToken,
} from '../../src/lib/email/unsubscribe';
import { addListing, makeLive, resetData } from './fixtures';

const CTX = { origin: 'https://vivafolia.com', secret: 'test-secret' };

async function add(s: {
  type: string;
  listing_id?: string;
  name?: string;
  email?: string | null;
  message?: string;
  url?: string;
  details?: object;
}): Promise<number> {
  const r = await env.DB.prepare(
    `INSERT INTO submissions (type, listing_id, name, email, message, url, details, source, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'site', 'new', '2026-12-01T02:00:00Z')`,
  )
    .bind(
      s.type,
      s.listing_id ?? null,
      s.name ?? null,
      s.email === undefined ? 'sender@example.com' : s.email,
      s.message ?? '',
      s.url ?? null,
      JSON.stringify(s.details ?? {}),
    )
    .run();
  return r.meta.last_row_id;
}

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
  });
});

describe('the template', () => {
  it('makes matching HTML and plain text, and never lets typed words become markup', () => {
    const out = compose({
      subject: 'Hi <b>',
      preview: 'Preview',
      footer: 'form',
      blocks: [
        heading('Thanks, I’ve got *it.*'),
        paragraph('Hello <script>alert(1)</script> **Mika**'),
        signoff(),
      ],
    });
    expect(out.html).toContain('<title>Hi &lt;b&gt;</title>');
    expect(out.html).not.toContain('<script>');
    expect(out.html).toContain('<b>Mika</b>');
    expect(out.html).toContain('<i class="vf-teal"');
    expect(out.html).not.toMatch(/\{\{|\}\}/);
    expect(out.text).toContain('Thanks, I’ve got it.');
    expect(out.text).toContain('Happy travels,\nAngie');
    expect(out.text).toContain(
      'You’re getting this because you sent a message through vivafolia.com.',
    );
    // No tracking pixels and no rewritten links (EMAILS.md).
    expect(out.html).not.toMatch(/<img[^>]+(width="1"|height="1")/);
  });

  it('puts an Inbox reply in the template, links web addresses and keeps the sign-off once', () => {
    const out = wrapReply(
      'Updated: Sapporo',
      'Hi Mika,\n\nIt is fixed: https://vivafolia.com/japan/snow\n\nHappy travels,\nAngie',
    );
    expect(out.html).toContain('href="https://vivafolia.com/japan/snow"');
    expect(out.html.match(/Happy travels,/g)).toHaveLength(1);
    expect(out.html).toContain('in reply to a message you sent');
    const noSign = wrapReply('Re', 'Thanks!');
    expect(noSign.text).toContain('Happy travels,\nAngie');
  });
});

describe('the five emails sent after a form', () => {
  it('suggestion: says what was sent, from what they typed', async () => {
    const id = await add({
      type: 'suggest',
      name: 'Mika Tanaka',
      message: 'Riverside Lantern Walk\n\nlovely',
      url: 'https://www.lanternwalk.example/en',
      details: { country: 'th', city: 'Chiang Mai', when: 'March' },
    });
    const m = (await buildFormReply(env.DB, id, CTX))!;
    expect(m.to).toBe('sender@example.com');
    expect(m.subject).toBe('Thanks for suggesting Riverside Lantern Walk');
    expect(m.text).toContain('Hi Mika,');
    expect(m.text).toContain('Official page: lanternwalk.example');
    expect(m.text).toContain('Where: Chiang Mai, Thailand');
    expect(m.text).toContain(`Reference: #${id}`);
    expect(m.html).toContain('Riverside Lantern Walk');
  });

  it('is skipped when no email was given, and says "Hi there" with no name', async () => {
    const none = await add({ type: 'suggest', email: null, message: 'X' });
    expect(await buildFormReply(env.DB, none, CTX)).toBeNull();
    const anon = await add({ type: 'suggest', message: 'Lantern' });
    expect((await buildFormReply(env.DB, anon, CTX))!.text).toContain('Hi there,');
  });

  it('correction, claim and removal name the listing and the reference', async () => {
    const fix = await add({
      type: 'correct',
      listing_id: 'snow-2027',
      name: 'Mika',
      message: 'Lit until 10 pm',
      details: { wrong: ['Times'] },
    });
    const a = (await buildFormReply(env.DB, fix, CTX))!;
    expect(a.subject).toBe('Thanks, I’ll check Sapporo Snow Festival');
    expect(a.text).toContain('What’s wrong: Times');
    expect(a.text).toContain('You said: “Lit until 10 pm”');

    const claim = await add({
      type: 'claim',
      listing_id: 'snow-2027',
      name: 'Yuki Tanaka',
      email: 'yuki@gmail.example',
      details: { role: 'Marketing' },
    });
    const b = (await buildFormReply(env.DB, claim, CTX))!;
    expect(b.subject).toBe('Your claim for Sapporo Snow Festival');
    expect(b.text).toContain('Role: Marketing');
    expect(b.text).toContain('from an address at snow.example');

    const gone = await add({
      type: 'remove',
      listing_id: 'snow-2027',
      name: 'Aiko',
      details: { reason: 'organiser' },
    });
    const c = (await buildFormReply(env.DB, gone, CTX))!;
    expect(c.text).toContain('by Thursday 3 December');
    expect(c.text).toContain('Reason: I organise it and don’t want it listed');
  });

  it('early access: only with the box ticked, and always with a working Unsubscribe link', async () => {
    const yes = await add({
      type: 'early',
      name: 'Bird',
      details: { features: ['Feature page', 'Sustainability'], opt_in: true },
    });
    const m = (await buildFormReply(env.DB, yes, CTX))!;
    expect(m.subject).toBe('You’re on the list');
    expect(m.text).toContain('You picked: Feature page, Sustainability');
    const link = /https:\/\/vivafolia\.com\/unsubscribe\?t=([0-9]+\.[0-9a-f]{32})/.exec(m.text)!;
    expect(await readUnsubscribeToken(link[1]!, 'test-secret')).toBe(yes);
    expect(m.headers!['List-Unsubscribe']).toContain(link[0]);
    expect(m.headers!['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');

    const no = await add({ type: 'early', details: { features: [], opt_in: false } });
    expect(await buildFormReply(env.DB, no, CTX)).toBeNull();
    // No secret, no link, so no email.
    expect(await buildFormReply(env.DB, yes, { ...CTX, secret: undefined })).toBeNull();
  });

  it('a failing send is reported but never thrown', async () => {
    const id = await add({ type: 'suggest', message: 'Lantern' });
    const sent: OutgoingEmail[] = [];
    const ok = await sendFormReply(env.DB, id, {
      ...CTX,
      send: async (e) => (sent.push(e), { ok: true }),
    });
    expect(ok).toBe('sent');
    expect(sent[0]!.html).toContain('<table');
    const bad = await sendFormReply(env.DB, id, {
      ...CTX,
      send: async () => ({ ok: false, reason: 'no' }),
    });
    expect(bad).toBe('failed');
    const boom = await sendFormReply(env.DB, id, {
      ...CTX,
      send: async () => {
        throw new Error('down');
      },
    });
    expect(boom).toBe('failed');
  });
});

describe('the sender', () => {
  const mail: OutgoingEmail = { to: 'a@example.com', subject: 'Hello', text: 'Hi A,\n\nThanks.' };

  it('sends nothing, and says so, unless a driver is chosen', async () => {
    const r = await makeSender({})(mail);
    expect(r).toMatchObject({ ok: false });
    expect((r as { reason: string }).reason).toContain('isn’t switched on');
    expect(await makeSender({ EMAIL_DRIVER: 'resend' })(mail)).toMatchObject({ ok: false });
  });

  it('log driver prints and reports sent', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await makeSender({ EMAIL_DRIVER: 'log' })(mail)).toEqual({ ok: true });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('resend driver sends as notifications@ with Reply-To hello@, both HTML and text, key in the header only', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Response.json({ id: 'x' });
    }) as unknown as typeof fetch;
    const s = makeSender({ EMAIL_DRIVER: 'resend', RESEND_API_KEY: 're_test_key' }, fake);
    expect(await s({ ...mail, headers: { 'List-Unsubscribe': '<https://x>' } })).toEqual({
      ok: true,
    });
    expect(calls[0]!.url).toBe('https://api.resend.com/emails');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(
      'Bearer re_test_key',
    );
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({
      from: 'Angie at Vivafolia <notifications@vivafolia.com>',
      to: ['a@example.com'],
      reply_to: 'hello@vivafolia.com',
      subject: 'Hello',
      headers: { 'List-Unsubscribe': '<https://x>' },
    });
    expect(body.html).toContain('Thanks.');
    expect(body.text).toContain('Hi A,');
    expect(JSON.stringify(body)).not.toContain('re_test_key');
  });

  it('turns a Resend refusal into plain words, and never throws', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const refuse = (status: number, name: string) =>
      makeSender({ EMAIL_DRIVER: 'resend', RESEND_API_KEY: 'k' }, (async () =>
        Response.json({ name }, { status })) as unknown as typeof fetch);
    const why = async (s: ReturnType<typeof refuse>) =>
      ((await s(mail)) as { reason: string }).reason;
    expect(await why(refuse(403, 'validation_error'))).toContain('Verify the domain in Resend');
    expect(await why(refuse(401, 'invalid_api_key'))).toContain('didn’t accept the sending key');
    expect(await why(refuse(429, 'rate_limit_exceeded'))).toContain('Too many emails');
    const down = makeSender({ EMAIL_DRIVER: 'resend', RESEND_API_KEY: 'k' }, (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch);
    expect(await down(mail)).toMatchObject({ ok: false });
    // No key, no sending.
    expect(await makeSender({ EMAIL_DRIVER: 'resend' })(mail)).toMatchObject({ ok: false });
    err.mockRestore();
  });

  it('an Inbox reply is stored only if it really went out', async () => {
    const id = await add({ type: 'correct', listing_id: 'snow-2027', name: 'Mika' });
    const off = await sendReply(
      env.DB,
      'hello@vivafolia.com',
      id,
      { body: 'Thanks' },
      makeSender({}),
    );
    expect(off).toMatchObject({ ok: false, status: 503 });
    const on = await sendReply(
      env.DB,
      'hello@vivafolia.com',
      id,
      { body: 'Thanks' },
      makeSender({ EMAIL_DRIVER: 'log' }),
    );
    expect(on).toEqual({ ok: true });
  });
});

describe('unsubscribing', () => {
  it('only a token made with the secret works, and leaving is safe to repeat', async () => {
    const id = await add({ type: 'early', details: { opt_in: true } });
    const t = (await unsubscribeToken(id, 'test-secret'))!;
    expect(await readUnsubscribeToken(t, 'test-secret')).toBe(id);
    expect(await readUnsubscribeToken(t, 'other')).toBeNull();
    expect(await readUnsubscribeToken(`${id + 1}.${t.split('.')[1]}`, 'test-secret')).toBeNull();
    expect(await readUnsubscribeToken('nonsense', 'test-secret')).toBeNull();
    expect(await unsubscribeToken(id, undefined)).toBeNull();

    expect(await unsubscribe(env.DB, id, new Date('2026-12-02T00:00:00Z'))).toBe(true);
    expect(await unsubscribe(env.DB, id, new Date('2026-12-09T00:00:00Z'))).toBe(true);
    const row = await env.DB.prepare('SELECT unsubscribed_at FROM submissions WHERE id = ?')
      .bind(id)
      .first<{ unsubscribed_at: string }>();
    expect(row!.unsubscribed_at).toBe('2026-12-02T00:00:00.000Z');
    const notEarly = await add({ type: 'suggest', message: 'x' });
    expect(await unsubscribe(env.DB, notEarly)).toBe(false);
  });
});
