// A claim is quicker to approve when the sender's email is at the event's own website (ADMIN.md, Inbox: "checks").
// This only says whether it is; the Inbox shows it as a tick and Angie still decides.
import { domainOf } from './strip';

/**
 * True when the email's domain is the listing's official site, or a part of it either way round
 * (name@sapporo.travel and www.sapporo.travel, or name@mail.sapporo.travel and sapporo.travel). The dot is part of the
 * test, so name@notsapporo.travel does not match, and a bare ending such as "travel" or "co.jp" never counts.
 */
export function emailMatchesSite(
  email: string | null | undefined,
  officialUrl: string | null | undefined,
): boolean {
  const at = (email ?? '').lastIndexOf('@');
  if (at < 1) return false;
  const mail = (email as string)
    .slice(at + 1)
    .trim()
    .toLowerCase();
  const site = domainOf(officialUrl ?? '').toLowerCase();
  if (!mail.includes('.') || !site.includes('.')) return false;
  if (mail === site) return true;
  const [long, short] = mail.length > site.length ? [mail, site] : [site, mail];
  // Two parts at least ("sapporo.travel"), and not a public ending such as "co.jp".
  return short.split('.').length >= 2 && !PUBLIC_ENDINGS.has(short) && long.endsWith(`.${short}`);
}

const PUBLIC_ENDINGS = new Set([
  'co.jp',
  'or.jp',
  'ne.jp',
  'ac.jp',
  'go.jp',
  'co.kr',
  'or.kr',
  'go.kr',
  'com.sg',
  'gov.sg',
  'edu.sg',
  'org.sg',
  'com.my',
  'org.my',
  'gov.my',
  'co.th',
  'or.th',
  'go.th',
  'ac.th',
  'com.tw',
  'org.tw',
  'gov.tw',
  'edu.tw',
  'co.uk',
  'org.uk',
  'com.au',
]);
