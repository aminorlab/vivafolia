// The one email template (EMAILS.md, "The template"): a shell and the nine blocks, each making its HTML and its plain
// text together, so the two versions never drift apart. The markup is the markup in `emails/*.html`: tables and
// inline styles only, with the class names the dark-mode rules look for.
import { SITE } from '../../config/site';
import { SHELL_BOTTOM as shellBottom, SHELL_TOP as shellTop } from './shell';

export interface Block {
  html: string;
  text: string;
}

const ORIGIN = 'https://vivafolia.com';

export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FONT = 'font-family: Manrope, Helvetica, Arial, sans-serif;';
const EXACT = 'mso-line-height-rule: exactly;';
const type = (px: number, line: number, weight: number, color: string) =>
  `${FONT} font-size: ${px}px; line-height: ${line}px; ${EXACT} font-weight: ${weight}; color: ${color};`;
const INK = '#383238';
const MUTE = '#6B6468';
const TEAL = '#406B6F';

const LINK = (href: string, label: string) =>
  `<a class="vf-teal" href="${esc(href)}" style="color: ${TEAL}; font-weight: 700; text-decoration: underline">${label}</a>`;

/**
 * Words with a little markup: **bold**, and [label](https://link). Everything else is plain text, so a name someone
 * typed can never become markup. Returns the HTML and the plain-text version.
 */
export function inline(s: string): { html: string; text: string } {
  const token = /\*\*(.+?)\*\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let html = '';
  let text = '';
  let at = 0;
  for (const m of s.matchAll(token)) {
    const before = s.slice(at, m.index);
    html += esc(before);
    text += before;
    if (m[1] !== undefined) {
      html += `<b>${esc(m[1])}</b>`;
      text += m[1];
    } else {
      html += LINK(m[3]!, esc(m[2]!));
      text += `${m[2]} (${m[3]})`;
    }
    at = m.index + m[0].length;
  }
  html += esc(s.slice(at));
  text += s.slice(at);
  return { html: html.replace(/\n/g, '<br>'), text };
}

/** Keeps a typed value from carrying `**` or `[x](https://…)` into the wording. */
export const plain = (s: string): string =>
  s.replace(/\*\*/g, '').replace(/\[/g, '(').replace(/\]/g, ')');

/** The big heading, with one italic teal phrase between asterisks: "Almost *yours.*". */
export function heading(s: string): Block {
  const m = /^(.*?)\*(.+)\*$/.exec(s);
  const lead = m ? esc(m[1]!) : esc(s);
  const em = m
    ? `<i class="vf-teal" style="font-weight: 500; font-style: italic; color: ${TEAL}">${esc(m[2]!)}</i>`
    : '';
  return {
    html: `<tr><td style="padding: 0 0 20px"><h1 class="vf-ink vf-h1" style="margin: 0; font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-size: 30px; line-height: 36px; ${EXACT} font-weight: 700; color: ${INK}; letter-spacing: -0.5px;">${lead}${em}</h1></td></tr>`,
    text: s.replace(/\*/g, ''),
  };
}

export function paragraph(s: string): Block {
  const i = inline(s);
  return {
    html: `<tr><td style="padding: 0 0 16px"><p class="vf-ink" style="margin: 0; ${type(16, 26, 400, INK)}">${i.html}</p></td></tr>`,
    text: i.text,
  };
}

const small = (s: string) =>
  `<p class="vf-ink" style="margin: 0 0 6px; ${type(14, 21, 700, INK)}">${esc(s)}</p>`;

/** Numbered (1. 2. 3.) or ticked (✓) list, with an optional bold title. */
export function list(title: string, items: string[], kind: 'numbers' | 'ticks'): Block {
  const rows = items
    .map((item, n) => {
      const mark = kind === 'numbers' ? `${n + 1}.` : '&#10003;';
      const cls = kind === 'numbers' ? 'vf-ink' : 'vf-teal';
      const col = kind === 'numbers' ? INK : TEAL;
      return `<tr><td width="24" valign="top" class="${cls}" style="padding: 2px 0; width: 24px; ${type(16, 24, 700, col)}">${mark}</td><td valign="top" class="vf-ink" style="padding: 2px 0; ${type(16, 24, 400, INK)}">${inline(item).html}</td></tr>`;
    })
    .join('');
  return {
    html: `<tr><td style="padding: 0 0 18px">${title ? small(title) : ''}<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${rows}</table></td></tr>`,
    text:
      (title ? `${title}\n` : '') +
      items
        .map((item, n) => `${kind === 'numbers' ? `${n + 1}.` : '✓'} ${inline(item).text}`)
        .join('\n'),
  };
}

/** A bold title, then grey labels and their values ("What you sent"). */
export function details(title: string, rows: [string, string][]): Block {
  const body = rows
    .map(
      ([label, value]) =>
        `<tr><td class="vf-mute" valign="top" width="36%" style="padding: 3px 12px 3px 0; ${type(14, 21, 400, MUTE)}">${esc(label)}</td><td class="vf-ink" valign="top" style="padding: 3px 0; ${type(14, 21, 400, INK)}">${inline(value).html}</td></tr>`,
    )
    .join('');
  return {
    html: `<tr><td style="padding: 0 0 20px">${small(title)}<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${body}</table></td></tr>`,
    text: `${title}\n${rows.map(([l, v]) => `${l}: ${inline(v).text}`).join('\n')}`,
  };
}

/** The listing: its name, one grey line, optionally the confirmed tick. */
export function listing(name: string, line: string, confirmed = false): Block {
  const tick = confirmed
    ? `<p class="vf-teal" style="margin: 4px 0 0; ${type(13, 20, 700, TEAL)}">&#10003; Details confirmed by the organiser</p>`
    : '';
  return {
    html: `<tr><td style="padding: 0 0 20px"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr><td class="vf-line" style="padding: 14px 0; border-top: 1px solid #EDE4DC; border-bottom: 1px solid #EDE4DC"><p class="vf-ink" style="margin: 0 0 2px; font-family: 'Bricolage Grotesque', Helvetica, Arial, sans-serif; font-size: 19px; line-height: 24px; ${EXACT} font-weight: 700; color: ${INK};">${esc(name)}</p><p class="vf-mute" style="margin: 0; ${type(14, 21, 400, MUTE)}">${esc(line)}</p>${tick}</td></tr></table></td></tr>`,
    text: `${name}\n${line}${confirmed ? '\n✓ Details confirmed by the organiser' : ''}`,
  };
}

/** The one orange pill. */
export function button(label: string, href: string): Block {
  const width = Math.round(label.length * 9 + 56);
  return {
    html: `<tr><td style="padding: 0 0 24px"><!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${esc(href)}" style="height:46px;v-text-anchor:middle;width:${width}px;" arcsize="50%" stroke="f" fillcolor="#D68651"><w:anchorlock/><center style="color:#383238;font-family:Arial,sans-serif;font-size:16px;font-weight:bold;">${esc(label)}</center></v:roundrect><![endif]--><!--[if !mso]><!--><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#D68651" style="background-color: #D68651; border-radius: 23px"><a href="${esc(href)}" style="display: inline-block; padding: 13px 24px; ${FONT} font-size: 16px; line-height: 20px; ${EXACT} font-weight: 700; color: ${INK}; text-decoration: none; border-radius: 23px">${esc(label)}</a></td></tr></table><!--<![endif]--></td></tr>`,
    text: `${label}: ${href}`,
  };
}

export const signoff = (): Block => ({
  html: `<tr><td style="padding: 8px 0 32px"><p class="vf-ink" style="margin: 0; ${type(16, 26, 400, INK)}">Happy travels,<br>Angie</p></td></tr>`,
  text: 'Happy travels,\nAngie',
});

/** Why they got this one. Only the early-access kind has an Unsubscribe link. */
export type FooterKind = 'form' | 'reply' | 'early';

const WHY: Record<FooterKind, string> = {
  form: 'You’re getting this because you sent a message through vivafolia.com.',
  reply: 'You’re getting this in reply to a message you sent through vivafolia.com.',
  early: 'You’re getting this because you joined the organiser early-access list on vivafolia.com.',
};

function footer(kind: FooterKind, unsubUrl?: string): Block {
  const mute = (s: string) =>
    `<p class="vf-mute" style="margin: 0 0 6px; ${type(12, 18, 400, MUTE)}">${s}</p>`;
  const a = (href: string, label: string) =>
    `<a class="vf-mute" href="${esc(href)}" style="color: ${MUTE}; text-decoration: underline">${label}</a>`;
  const address = SITE.businessAddress ? ` &middot; ${esc(SITE.businessAddress)}` : '';
  const why =
    kind === 'early' && unsubUrl
      ? `${esc(WHY.early)} ${a(unsubUrl, 'Unsubscribe')}`
      : esc(WHY[kind]);
  return {
    html: `<tr><td class="vf-line" style="padding: 20px 0 0; border-top: 1px solid #EDE4DC">${mute(why)}<p class="vf-mute" style="margin: 0; ${type(12, 18, 400, MUTE)}">Vivafolia${address} &middot; ${a(`${ORIGIN}/privacy`, 'Privacy')}</p></td></tr>`,
    text: `--\n${WHY[kind]}${kind === 'early' && unsubUrl ? ` Unsubscribe: ${unsubUrl}` : ''}\nVivafolia${SITE.businessAddress ? ` · ${SITE.businessAddress}` : ''} · ${ORIGIN} · Privacy: ${ORIGIN}/privacy`,
  };
}

export interface Built {
  subject: string;
  html: string;
  text: string;
}

/** Puts blocks in the shell. `preview` is the grey line after the subject in the inbox. */
export function compose(opts: {
  subject: string;
  preview: string;
  blocks: Block[];
  footer: FooterKind;
  unsubUrl?: string;
}): Built {
  const foot = footer(opts.footer, opts.unsubUrl);
  const top = shellTop
    .split('{{title}}')
    .join(esc(opts.subject))
    .split('{{preview}}')
    .join(esc(opts.preview));
  const html = `${top}\n${opts.blocks.map((b) => b.html).join('\n')}\n</table></td></tr>\n${foot.html}\n${shellBottom}`;
  const text = `${opts.blocks.map((b) => b.text).join('\n\n')}\n\n${foot.text}\n`;
  return { subject: opts.subject, html, text };
}

/**
 * An Inbox reply (EMAILS.md #6–11): the words Angie wrote, put in the same template. Paragraphs are split at blank
 * lines, a numbered line stays numbered, and a closing "Happy travels, Angie" becomes the sign-off.
 */
export function wrapReply(subject: string, body: string): Built {
  const paras = body
    .trim()
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const blocks: Block[] = [];
  let signed = false;
  for (const p of paras) {
    if (/^happy travels,?\s*\n?\s*angie\.?$/i.test(p)) {
      blocks.push(signoff());
      signed = true;
    } else {
      blocks.push(paragraph(autoLink(plain(p))));
    }
  }
  if (!signed) blocks.push(signoff());
  return compose({ subject, preview: preview(paras[0] ?? ''), blocks, footer: 'reply' });
}

/** Turns bare web addresses into links, so a pasted link is clickable. */
const autoLink = (s: string): string => s.replace(/https?:\/\/[^\s)]+/g, (u) => `[${u}](${u})`);

const preview = (s: string): string =>
  (s.length > 110 ? `${s.slice(0, 107).trimEnd()}…` : s).replace(/\s+/g, ' ');
