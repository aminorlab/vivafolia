// The Inbox's plain rules (ADMIN.md §7): what each message is called, when a reply is due, and which links are not an
// organiser's own site. No database in here, so the screen and the Worker use the same code.

export type MessageType = 'suggest' | 'correct' | 'remove' | 'claim' | 'early';
export type MessageStatus = 'new' | 'in_progress' | 'done' | 'rejected';

export const STATUS_LABEL: Record<MessageStatus, string> = {
  new: 'New',
  in_progress: 'In progress',
  done: 'Done',
  rejected: 'Rejected',
};
export const TYPE_LABEL: Record<MessageType, string> = {
  suggest: 'Suggestion',
  correct: 'Correction',
  remove: 'Removal request',
  claim: 'Claim',
  early: 'Early access',
};
export const REASON_LABEL: Record<string, string> = {
  organiser: 'I organise it and don’t want it listed',
  ended: 'It has ended for good',
  private: 'It isn’t open to the public',
  other: 'Something else',
};

interface Titled {
  type: MessageType;
  message: string;
  listingName: string | null;
  details: Record<string, unknown>;
}

/** The line shown in the list and as the heading. Messages have no subject, so it is built from what they hold. */
export function titleOf(m: Titled): string {
  const listing = m.listingName || 'a listing';
  switch (m.type) {
    case 'suggest':
      return m.message.split('\n')[0]?.trim() || 'Suggested event';
    case 'correct': {
      const wrong = Array.isArray(m.details.wrong) ? (m.details.wrong as string[]).join(', ') : '';
      return wrong ? `${listing}: ${wrong}` : listing;
    }
    case 'claim':
      return `Is this yours? ${listing}`;
    case 'remove':
      return `Please remove ${listing}`;
    case 'early': {
      const f = Array.isArray(m.details.features) ? (m.details.features as string[]) : [];
      return f.length ? `Early access: ${f.join(', ')}` : 'Early access';
    }
  }
}

// ── Working days (Singapore: Monday to Friday; public holidays are not counted out) ───────────────────────────────

const SG_OFFSET_MS = 8 * 3_600_000;

/** The Singapore calendar date ('2026-11-30') of a moment. */
export function sgDate(iso: string): string {
  return new Date(Date.parse(iso) + SG_OFFSET_MS).toISOString().slice(0, 10);
}
const dayOfWeek = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const plusDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const isWorkingDay = (date: string) => ![0, 6].includes(dayOfWeek(date));

/** The date `n` working days after the request arrived, e.g. a Tuesday request is due on Thursday. */
export function dueDate(receivedIso: string, n = 2): string {
  let d = sgDate(receivedIso);
  let left = n;
  while (left > 0) {
    d = plusDays(d, 1);
    if (isWorkingDay(d)) left--;
  }
  return d;
}

/** Working days from the request to when it was handled: 0 the same day, 1 the next working day. */
export function workingDaysTaken(receivedIso: string, handledIso: string): number {
  const end = sgDate(handledIso);
  let d = sgDate(receivedIso);
  let n = 0;
  while (d < end) {
    d = plusDays(d, 1);
    if (isWorkingDay(d)) n++;
  }
  return n;
}

// ── Links ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export type LinkKind = 'official' | 'blog' | 'social' | 'tickets';

const HOSTS: [LinkKind, RegExp][] = [
  [
    'blog',
    /(^|\.)(blogspot\.com|wordpress\.com|medium\.com|substack\.com|tistory\.com|ameblo\.jp|note\.com|hatenablog\.com|blog\.naver\.com|brunch\.co\.kr|pixnet\.net)$|^blog\./,
  ],
  [
    'social',
    /(^|\.)(facebook\.com|fb\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|youtube\.com|youtu\.be|threads\.net|linktr\.ee|line\.me|xiaohongshu\.com)$/,
  ],
  [
    'tickets',
    /(^|\.)(eventbrite\.[a-z.]+|klook\.com|kkday\.com|tripadvisor\.[a-z.]+|peatix\.com|ticketmaster\.[a-z.]+|trip\.com|viator\.com|getyourguide\.com|booking\.com)$/,
  ],
];

/** Whether a suggested link looks like the organiser's own page or a blog, a social post or a ticket site. */
export function classifyLink(url: string): LinkKind {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'official';
  }
  const host = u.hostname.toLowerCase();
  const path = u.pathname.toLowerCase();
  for (const [kind, re] of HOSTS) if (re.test(host)) return kind;
  if (/^\/(blog|blogs|posts?)\//.test(path)) return 'blog';
  return 'official';
}

export const LINK_WARNING: Record<Exclude<LinkKind, 'official'>, string> = {
  blog: 'Link is a blog post: find the official or tourism-board page before publishing',
  social: 'Link is a social media page: find the official or tourism-board page before publishing',
  tickets: 'Link is a ticket or travel site: find the organiser’s own page before publishing',
};
