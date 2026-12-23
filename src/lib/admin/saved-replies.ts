// Saved replies (ADMIN.md §7, EMAILS.md #6–11). Choosing one fills the reply box; Angie edits it and sends. {name},
// {listing}, {event}, {link}, {change} and {domain} are filled in from the message; anything left in braces is for her
// to complete. The formatted versions of these emails arrive with the emails story; the words are the same.
import type { MessageType } from './inbox-rules';

export interface SavedReply {
  id: string;
  label: string;
  subject: string;
  body: string;
}

const SIGN = '\n\nHappy travels,\nAngie';

export const SAVED_REPLIES: Record<MessageType, SavedReply[]> = {
  suggest: [
    {
      id: 'live',
      label: 'Thanks, it’s live',
      subject: 'It’s live: {listing}',
      body: `Hi {name},\n\nThanks again for suggesting this. It’s now on Vivafolia, with a link straight to the official site.\n\nSee the listing: {link}\n\nIs it yours? Claim it to confirm the details and see how many travellers find it.${SIGN}`,
    },
    {
      id: 'no-official',
      label: 'Not added: no official page',
      subject: 'About your suggestion: {event}',
      body: `Hi {name},\n\nThanks for suggesting {event}. I couldn’t add it this time, because I couldn’t find an official page for it, and I only list events I can check at the source.\n\nIf something changes, like an official page going up, just reply and I’ll look again.${SIGN}`,
    },
    {
      id: 'not-public',
      label: 'Not added: not a public event',
      subject: 'About your suggestion: {event}',
      body: `Hi {name},\n\nThanks for suggesting {event}. I couldn’t add it this time, because it isn’t open to the public, and Vivafolia only lists public festivals and events.\n\nIf something changes, just reply and I’ll look again.${SIGN}`,
    },
    {
      id: 'country-later',
      label: 'Not added: country not live yet',
      subject: 'About your suggestion: {event}',
      body: `Hi {name},\n\nThanks for suggesting {event}. I couldn’t add it this time, because that country isn’t on Vivafolia yet. I’ve kept your suggestion for when it is.\n\nIf something changes, just reply and I’ll look again.${SIGN}`,
    },
  ],
  correct: [
    {
      id: 'fixed',
      label: 'Thanks, fixed',
      subject: 'Updated: {listing}',
      body: `Hi {name},\n\nThanks for the correction. I checked it against the official page and updated the listing.\n\nSee the listing: {link}\n\nIf anything else looks off, just reply.${SIGN}`,
    },
    {
      id: 'unchanged',
      label: 'Checked, left as it is',
      subject: 'Updated: {listing}',
      body: `Hi {name},\n\nThanks for the correction. I checked the official page, and it still shows what the listing says, so I’ve left it as it is. If you have a newer source, reply with the link and I’ll look again.\n\nSee the listing: {link}${SIGN}`,
    },
    {
      id: 'source',
      label: 'Need a source',
      subject: 'About {listing}',
      body: `Hi {name},\n\nThanks for the correction. I couldn’t find this on the official page yet. Could you send a link to where you saw it? Then I can check it and update the listing.${SIGN}`,
    },
  ],
  claim: [
    {
      id: 'approved',
      label: 'Claim approved',
      subject: '{listing} is yours on Vivafolia',
      body: `Hi {name},\n\nYou’re now confirmed as the organiser of this listing.\n\nWhat changes:\n- The listing shows “Details confirmed by the organiser”.\n- Ask for your report any time: just reply to this email.\n- Your messages go to the top of my inbox.\n\nYou can’t edit the listing yourself yet. To change anything, just reply to this email.\n\nSee the listing: {link}${SIGN}`,
    },
    {
      id: 'proof',
      label: 'Ask for proof',
      subject: 'One more step for {listing}',
      body: `Hi {name},\n\nThanks for claiming this listing. I couldn’t confirm you’re with the event from the email you used, so could you do one of these?\n\n1. Reply from an email address at {domain}.\n2. Or send a link to a page on the official site that names you or your team.\n3. Or ask someone at the organiser to reply to confirm.\n\nAs soon as I can confirm it, I’ll approve the claim.${SIGN}`,
    },
  ],
  remove: [
    {
      id: 'removed',
      label: 'Listing removed',
      subject: 'Removed: {listing}',
      body: `Hi {name},\n\nAs you asked, {listing} is no longer on Vivafolia. Its page has gone, and so have the links to it from other pages on the site.\n\nSearch engines can take a few weeks to drop old pages. If you change your mind, reply and I can put it back.${SIGN}`,
    },
    {
      id: 'keep',
      label: 'Keeping it listed',
      subject: 'About {listing}',
      body: `Hi {name},\n\nThanks for getting in touch. {listing} is a public event with an official page, so I’d like to keep it listed, with a link straight to your site. If a detail is wrong, reply with what should change and I’ll fix it.${SIGN}`,
    },
  ],
  early: [],
};

export interface ReplyContext {
  name: string | null;
  listing: string | null;
  event: string | null;
  link: string | null;
  change: string | null;
  domain: string | null;
}

/** Fills the braces. A missing name becomes "there", so "Hi there," still reads well. */
export function fillReply(text: string, c: ReplyContext): string {
  const first = (c.name ?? '').trim().split(/\s+/)[0] || 'there';
  const values: Record<string, string | null> = {
    name: first,
    listing: c.listing,
    event: c.event ?? c.listing,
    link: c.link,
    change: c.change,
    domain: c.domain || 'the official site’s domain',
  };
  return text.replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all);
}
