// The text settings (ADMIN.md 10): who emails are sent as, and the saved replies. Numbers and switches are in
// settings.ts. Both of these are logged in the Audit log like every other change, without Undo.
import { auditStatement } from './audit';
import { SAVED_REPLIES } from './saved-replies';
import type { Sender } from '../email/send';

export const EMAIL_DEFAULTS = {
  name: 'Angie at Vivafolia',
  address: 'notifications@vivafolia.com',
  replyTo: 'hello@vivafolia.com',
};
export type EmailIdentity = typeof EMAIL_DEFAULTS;

const KEYS = {
  name: 'email_from_name',
  address: 'email_from_address',
  replyTo: 'email_reply_to',
} as const;
const LABEL = { name: 'From name', address: 'From address', replyTo: 'Reply-to address' } as const;

export async function loadEmailIdentity(db: D1Database): Promise<EmailIdentity> {
  try {
    const rows = (
      await db
        .prepare("SELECT key, value FROM settings WHERE key LIKE 'email\\_%' ESCAPE '\\'")
        .all<{ key: string; value: string }>()
    ).results;
    const m = new Map(rows.map((r) => [r.key, r.value.trim()]));
    return {
      name: m.get(KEYS.name) || EMAIL_DEFAULTS.name,
      address: m.get(KEYS.address) || EMAIL_DEFAULTS.address,
      replyTo: m.get(KEYS.replyTo) || EMAIL_DEFAULTS.replyTo,
    };
  } catch {
    return EMAIL_DEFAULTS;
  }
}

const EMAIL = /^[^\s@<>",]+@[^\s@<>",]+\.[^\s@<>",]+$/;
type Fail = { ok: false; status: 422; message: string; errors: Record<string, string> };

export async function saveEmailIdentity(
  db: D1Database,
  by: string,
  input: Partial<EmailIdentity>,
  now: Date = new Date(),
): Promise<{ ok: true } | Fail> {
  const errors: Record<string, string> = {};
  const next: Partial<EmailIdentity> = {};
  for (const f of ['name', 'address', 'replyTo'] as const) {
    if (input[f] === undefined) continue;
    const v = String(input[f]).trim();
    if (f === 'name') {
      if (!v || v.length > 60 || /[<>"\r\n]/.test(v)) {
        errors[f] = 'Use 1 to 60 characters, without quotes or angle brackets.';
      }
    } else if (!EMAIL.test(v) || v.length > 120) {
      errors[f] = 'Enter an email address, like notifications@vivafolia.com.';
    }
    next[f] = v;
  }
  if (Object.keys(errors).length) {
    return { ok: false, status: 422, message: 'Some settings need fixing.', errors };
  }
  const current = await loadEmailIdentity(db);
  const statements: D1PreparedStatement[] = [];
  const diff: Record<string, [unknown, unknown]> = {};
  for (const f of ['name', 'address', 'replyTo'] as const) {
    const v = next[f];
    if (v === undefined || v === current[f]) continue;
    diff[LABEL[f]] = [current[f], v];
    statements.push(
      db
        .prepare(
          'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        )
        .bind(KEYS[f], v),
    );
  }
  if (statements.length) {
    statements.push(
      auditStatement(
        db,
        { email: by, action: 'setting', entity: 'setting', entityId: 'email', diff },
        now,
      ),
    );
    await db.batch(statements);
  }
  return { ok: true };
}

/** "Angie at Vivafolia <notifications@vivafolia.com>" */
export const fromLine = (i: EmailIdentity) => `${i.name} <${i.address}>`;

// ---------- Saved replies ----------

export interface ReplyRow {
  id: string;
  type: string;
  label: string;
  subject: string;
  body: string;
  edited: boolean;
}

const replyKey = (id: string) => `reply:${id}`;

export async function loadReplyOverrides(
  db: D1Database,
): Promise<Map<string, { subject: string; body: string }>> {
  const out = new Map<string, { subject: string; body: string }>();
  try {
    const rows = (
      await db
        .prepare("SELECT key, value FROM settings WHERE key LIKE 'reply:%'")
        .all<{ key: string; value: string }>()
    ).results;
    for (const r of rows) {
      try {
        const v = JSON.parse(r.value) as { subject?: unknown; body?: unknown };
        if (typeof v.subject === 'string' && typeof v.body === 'string') {
          out.set(r.key.slice(6), { subject: v.subject, body: v.body });
        }
      } catch {
        // A damaged value just means the original wording is used.
      }
    }
  } catch {
    // No settings table to read yet: use the original wording.
  }
  return out;
}

/** Every saved reply, grouped as the Inbox shows them, with any edits laid over the original wording. */
export async function listReplies(db: D1Database): Promise<ReplyRow[]> {
  const over = await loadReplyOverrides(db);
  const rows: ReplyRow[] = [];
  for (const [type, list] of Object.entries(SAVED_REPLIES)) {
    for (const s of list) {
      const o = over.get(s.id);
      rows.push({
        id: s.id,
        type,
        label: s.label,
        subject: o?.subject ?? s.subject,
        body: o?.body ?? s.body,
        edited: !!o && (o.subject !== s.subject || o.body !== s.body),
      });
    }
  }
  return rows;
}

export async function saveReply(
  db: D1Database,
  by: string,
  id: string,
  input: { subject?: unknown; body?: unknown } | 'reset',
  now: Date = new Date(),
): Promise<{ ok: true } | { ok: false; status: 404 | 422; message: string }> {
  const original = Object.values(SAVED_REPLIES)
    .flat()
    .find((s) => s.id === id);
  if (!original) return { ok: false, status: 404, message: 'That saved reply doesn’t exist.' };
  const subject = input === 'reset' ? original.subject : String(input.subject ?? '').trim();
  const body = input === 'reset' ? original.body : String(input.body ?? '').trim();
  if (!subject || subject.length > 150) {
    return { ok: false, status: 422, message: 'The subject needs 1 to 150 characters.' };
  }
  if (!body || body.length > 4000) {
    return { ok: false, status: 422, message: 'The reply needs 1 to 4000 characters.' };
  }
  const before = (await listReplies(db)).find((r) => r.id === id)!;
  if (before.subject === subject && before.body === body) return { ok: true };
  const diff: Record<string, [unknown, unknown]> = {};
  if (before.subject !== subject) diff[`${original.label} (subject)`] = [before.subject, subject];
  if (before.body !== body) diff[`${original.label} (reply)`] = [before.body, body];
  const same = subject === original.subject && body === original.body;
  await db.batch([
    same
      ? db.prepare('DELETE FROM settings WHERE key = ?').bind(replyKey(id))
      : db
          .prepare(
            'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
          )
          .bind(replyKey(id), JSON.stringify({ subject, body })),
    auditStatement(
      db,
      { email: by, action: 'setting', entity: 'setting', entityId: 'replies', diff },
      now,
    ),
  ]);
  return { ok: true };
}

// ---------- Is the sending domain set up? ----------

export type DnsState = 'ok' | 'missing' | 'unknown';
export interface DomainStatus {
  domain: string;
  spf: DnsState;
  dkim: DnsState;
  dmarc: DnsState;
}

async function txt(name: string, fetcher: typeof fetch): Promise<string[] | null> {
  try {
    const res = await fetcher(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`,
      { headers: { Accept: 'application/dns-json' } },
    );
    if (!res.ok) return null;
    const j = (await res.json()) as { Answer?: { type: number; data: string }[] };
    return (j.Answer ?? [])
      .filter((a) => a.type === 16)
      .map((a) => a.data.replace(/"\s*"/g, '').replace(/^"|"$/g, ''));
  } catch {
    return null;
  }
}

/** Looks the domain's public DNS records up. Only the domain is sent, nothing about people. */
export async function domainStatus(
  address: string,
  fetcher: typeof fetch = fetch,
): Promise<DomainStatus> {
  const domain = address.split('@')[1]?.toLowerCase() ?? '';
  const state = (records: string[] | null, test: (r: string) => boolean): DnsState =>
    records === null ? 'unknown' : records.some(test) ? 'ok' : 'missing';
  // Resend sends from its own subdomain ("send") for SPF and signs with a key under resend._domainkey.
  const [root, send, dkim, dmarc] = await Promise.all([
    txt(domain, fetcher),
    txt(`send.${domain}`, fetcher),
    txt(`resend._domainkey.${domain}`, fetcher),
    txt(`_dmarc.${domain}`, fetcher),
  ]);
  const spfOf = (r: string[] | null) => state(r, (x) => /^v=spf1\b/i.test(x));
  const spf = spfOf(send) === 'ok' || spfOf(root) === 'ok' ? 'ok' : spfOf(send);
  return {
    domain,
    spf: send === null && root === null ? 'unknown' : spf,
    dkim: state(dkim, (x) => /^v=DKIM1|p=/i.test(x)),
    dmarc: state(dmarc, (x) => /^v=DMARC1/i.test(x)),
  };
}

/** Sends a short test email to the person who asked, so they can see the sender and that it arrives. */
export async function sendTest(
  to: string,
  send: Sender,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  return send({
    to,
    subject: 'Test email from Vivafolia',
    text: 'This is a test from Settings. If you can read it, replies and emails from Vivafolia will reach people.\n\nNothing else to do.',
  });
}
