// The five emails that go out straight after a form is sent (EMAILS.md #1–5). Built from the saved message, so the
// words are always what the person sent, and sent only to the address they typed (never when they left none).
import { SITE } from '../../config/site';
import { REASON_LABEL, dueDate } from '../admin/inbox-rules';
import { COUNTRY_PILLS, referenceOf } from '../contact/rules';
import { getListingStrip } from '../db/contact';
import {
  button,
  compose,
  details,
  heading,
  list,
  listing,
  paragraph,
  plain,
  signoff,
  type Built,
  type Block,
} from './layout';
import { sendEmail, type Sender } from './send';
import { unsubscribeToken } from './unsubscribe';

interface Row {
  id: number;
  type: 'suggest' | 'correct' | 'remove' | 'claim' | 'early';
  listing_id: string | null;
  name: string | null;
  email: string | null;
  message: string;
  url: string | null;
  details: string | null;
  created_at: string;
}

export interface FormReplyContext {
  /** 'https://vivafolia.com': the start of the Unsubscribe link. */
  origin: string;
  /** UNSUBSCRIBE_SECRET. Without it no early-access email goes out (every one must carry a working link). */
  secret: string | undefined;
  send?: Sender;
}

const greeting = (name: string | null): string => {
  const first = (name ?? '').trim().split(/\s+/)[0];
  return first ? `Hi ${plain(first)},` : 'Hi there,';
};
const domainOnly = (url: string | null): string => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
};
const days = SITE.replyWorkingDays;

/** The email for one saved message, or null when there is none to send (no address, or it needs a link we can't make). */
export async function buildFormReply(
  db: D1Database,
  id: number,
  ctx: Pick<FormReplyContext, 'origin' | 'secret'>,
): Promise<(Built & { to: string; headers?: Record<string, string> }) | null> {
  const r = await db
    .prepare(
      'SELECT id, type, listing_id, name, email, message, url, details, created_at FROM submissions WHERE id = ?',
    )
    .bind(id)
    .first<Row>();
  if (!r || !r.email) return null;
  const d = (r.details ? JSON.parse(r.details) : {}) as Record<string, unknown>;
  const strip = r.listing_id ? await getListingStrip(db, r.listing_id) : null;
  const ref = referenceOf(r.id);
  const hi = paragraph(greeting(r.name));
  const card: Block[] = strip ? [listing(plain(strip.name), strip.line)] : [];
  const listingName = strip?.name ?? 'this listing';
  const to = r.email;

  if (r.type === 'suggest') {
    const event = plain(r.message.split('\n')[0]!.trim()) || 'your event';
    const where = [d.city, d.country === 'other' ? d.country_other : countryName(d.country)]
      .filter((x) => typeof x === 'string' && x)
      .join(', ');
    const sent: [string, string][] = [['Event', plain(event)]];
    if (r.url) {
      const shown = plain(domainOnly(r.url) || r.url);
      // A link when the address is simple enough to mark up safely; otherwise just the name.
      sent.push([
        'Official page',
        /^https:\/\/[^\s()[\]*]+$/.test(r.url) ? `[${shown}](${r.url})` : shown,
      ]);
    }
    if (where) sent.push(['Where', plain(where)]);
    if (typeof d.when === 'string' && d.when) sent.push(['When', plain(d.when)]);
    sent.push(['Reference', ref]);
    return {
      to,
      ...compose({
        subject: `Thanks for suggesting ${event}`,
        preview: `I’ll check it against the official page within ${days} working days.`,
        footer: 'form',
        blocks: [
          heading('Thanks, I’ve got *it.*'),
          hi,
          paragraph(
            `Thanks for suggesting **${event}**. I check every listing against the official page before it goes up, so here’s what happens next.`,
          ),
          list(
            'What happens next',
            [
              `I check the official page, within ${days} working days.`,
              'If it’s a fit, I write a short listing in my own words.',
              'When it’s live, I’ll email you the link.',
            ],
            'numbers',
          ),
          details('What you sent', sent),
          paragraph(
            'If you organise it, you can claim it once it’s live to confirm the details and see how many travellers find it.',
          ),
          signoff(),
        ],
      }),
    };
  }

  if (r.type === 'correct') {
    const wrong = Array.isArray(d.wrong) ? (d.wrong as string[]).join(', ') : '';
    const sent: [string, string][] = [];
    if (wrong) sent.push(['What’s wrong', plain(wrong)]);
    if (r.message) sent.push(['You said', `“${plain(r.message)}”`]);
    sent.push(['Reference', ref]);
    return {
      to,
      ...compose({
        subject: `Thanks, I’ll check ${listingName}`,
        preview: `I’ll compare it with the official page and reply within ${days} working days.`,
        footer: 'form',
        blocks: [
          heading('Thanks for the *fix.*'),
          hi,
          paragraph(
            'Thanks for letting me know about this listing. I’ll check what you sent against the official page and update it if something has changed.',
          ),
          ...card,
          details('What you sent', sent),
          paragraph('I’ll email you when it’s done.'),
          signoff(),
        ],
      }),
    };
  }

  if (r.type === 'claim') {
    const domain = strip?.domain;
    const sent: [string, string][] = [
      ['Name', plain(r.name ?? '')],
      ...(typeof d.role === 'string' && d.role
        ? [['Role', plain(d.role)] as [string, string]]
        : []),
      ['Email', plain(r.email)],
      ['Reference', ref],
    ];
    return {
      to,
      ...compose({
        subject: `Your claim for ${listingName}`,
        preview: `I’ll confirm you’re with the event, usually within ${days} working days.`,
        footer: 'form',
        blocks: [
          heading('Almost *yours.*'),
          hi,
          paragraph(
            `Thanks for claiming this listing. I just need to confirm you’re with the event, which usually takes up to ${days} working days.`,
          ),
          ...card,
          list(
            'Once it’s approved',
            [
              '“Details confirmed by the organiser” shows on the listing.',
              'You can ask for your report any time: page views, clicks to your site and where travellers come from.',
              'Your messages go to the top of my inbox.',
            ],
            'ticks',
          ),
          details('What you sent', sent),
          ...(domain
            ? [
                paragraph(
                  `Quickest way to confirm: if you used a personal email, reply to this one from an address at **${domain}**.`,
                ),
              ]
            : []),
          signoff(),
        ],
      }),
    };
  }

  if (r.type === 'remove') {
    const reason = REASON_LABEL[String(d.reason)] ?? '';
    const by = new Intl.DateTimeFormat('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(new Date(`${dueDate(r.created_at, days)}T00:00:00Z`));
    return {
      to,
      ...compose({
        subject: `Your request to remove ${listingName}`,
        preview: `I’ll reply within ${days} working days.`,
        footer: 'form',
        blocks: [
          heading('I’ll take a *look.*'),
          hi,
          paragraph(
            `I’ve got your request to remove this listing. I’ll reply within ${days} working days, by ${by}.`,
          ),
          ...card,
          details('What you sent', [
            ...(reason ? [['Reason', reason] as [string, string]] : []),
            ['Reference', ref],
          ]),
          paragraph(
            'If only a detail is wrong, a correction might be all it needs: just reply with what should change.',
          ),
          signoff(),
        ],
      }),
    };
  }

  // Early access: only for people who ticked the box, and only with a working Unsubscribe link.
  if (d.opt_in !== true) return null;
  const token = await unsubscribeToken(r.id, ctx.secret);
  if (!token) return null;
  const unsub = `${ctx.origin}/unsubscribe?t=${token}`;
  const picked = Array.isArray(d.features) ? (d.features as string[]).join(', ') : '';
  return {
    to,
    headers: {
      'List-Unsubscribe': `<${unsub}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
    ...compose({
      subject: 'You’re on the list',
      preview: 'I’ll only email you about organiser tools, and not often.',
      footer: 'early',
      unsubUrl: unsub,
      blocks: [
        heading('You’re on the *list.*'),
        hi,
        paragraph(
          'Thanks for your interest in what’s next for organisers. None of these tools are ready yet, and plans may change, but you’ll be among the first to try them.',
        ),
        ...(picked ? [paragraph(`You picked: **${plain(picked)}**`)] : []),
        paragraph(
          'I’ll only email you about organiser tools, and not often. Got an idea, or something you’d love to see? Just reply.',
        ),
        button('See what’s in the works', `${ctx.origin}/list-your-event#works`),
        signoff(),
      ],
    }),
  };
}

function countryName(code: unknown): string {
  return COUNTRY_PILLS.find(([id]) => id === code)?.[1] ?? '';
}

/** Builds and sends the reply for a saved message. Never throws: a failed email must not undo a saved message. */
export async function sendFormReply(
  db: D1Database,
  id: number,
  ctx: FormReplyContext,
): Promise<'sent' | 'skipped' | 'failed'> {
  try {
    const built = await buildFormReply(db, id, ctx);
    if (!built) return 'skipped';
    const r = await (ctx.send ?? sendEmail)({
      to: built.to,
      subject: built.subject,
      text: built.text,
      html: built.html,
      headers: built.headers,
    });
    return r.ok ? 'sent' : 'failed';
  } catch (err) {
    console.error('[email] form reply failed', err instanceof Error ? err.message : err);
    return 'failed';
  }
}
