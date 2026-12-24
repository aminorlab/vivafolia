# Vivafolia: emails

Every email Vivafolia sends, with its wording and when it goes out. They all use **one template**, so they look like one family. Sample on the canvas: **"Emails"** (pick an email on the left, switch Desktop / Phone). Ready-to-send files are in `emails/` in the site zip: one `.html` and one plain-text `.txt` per email, named by the ids below. The files show sample names and numbers; the words in braces are filled in when an email is sent.

## Sender and voice
- **From:** Angie at Vivafolia &lt;notifications@vivafolia.com&gt;, with **Reply-To: hello@vivafolia.com**, so replies reach Angie's own inbox. The site only ever sends from `notifications@`. `hello@` is a real mailbox (Namecheap Private Email) and keeps its own MX records.
- **Who sends what:** the site sends #1–11 itself. #12 is not sent in v1. #13 and #14 are written and sent by Angie by hand from her own inbox: don't build sending for them.
- **Voice:** Angie, first person ("I"), warm and short, as on the About page. Plain words, no hype, no emoji. Every email ends with "Happy travels, Angie".
- **Always send both** the HTML and the plain-text version (multipart). The plain text is in each `.txt` file.
- **No tracking** in emails: no open-tracking pixels, no rewritten links. This matches the privacy promise of no trackers.

## The template
- **Simple by design:** a white page (Soft White), the logo, the message, and a footer under a hairline. No card, no tinted background, no charts. Colour only where it helps: the heading's italic phrase, links, and one orange button. 560px wide at most, fluid on phones.
- **Blocks** (each email uses the few it needs, in any order):
  1. **Heading:** Bricolage Grotesque 30px bold, with one italic teal phrase ("Almost *yours.*").
  2. **Text:** Manrope 16px, Dark Neutral. Names in bold; links teal and underlined. Small print in 14px grey.
  3. **Listing:** the name with the year, then one grey line (type · dates · place · cost) between two hairlines; optional "✓ Details confirmed by the organiser".
  4. **Details:** a bold title, then grey labels and values ("What you sent", "What changed", "Where they came from").
  5. **List:** numbered (1. 2. 3.) or ticked (✓).
  6. **Note:** the only box: Warm Sand, for a tip or an alternative wording.
  7. **Numbers:** 2–3 big figures in a row with a grey label under each (organiser numbers).
  8. **Button:** one orange pill per email at most.
  9. **Sign-off:** "Happy travels, Angie" in plain text.
- **Footer:** hairline, then 12px grey: why they got the email (it changes with the kind of email), Unsubscribe or Stop where needed, and "Vivafolia · {business_address} · Privacy".
- **Master file:** `emails/template.html` holds the whole design with every block in it; each email is that file with its own blocks in the content area. On the canvas: **"Email template"** (anatomy, phone and dark mode, where it works, colours, and all 14 emails).
- **Works in** Apple Mail (iPhone, iPad, Mac), Gmail (web and apps), Outlook (Windows desktop, Outlook.com, new Outlook, Mac, phones), Yahoo and AOL, and Samsung Mail. What differs:
  - **Fonts:** Bricolage Grotesque and Manrope load in Apple Mail; elsewhere they fall back to Helvetica or Arial, and Outlook on Windows is forced to Arial (otherwise it falls back to Times New Roman).
  - **Corners:** the note box is square in Outlook on Windows; the button stays a rounded pill there too, drawn in VML.
  - **Width:** fluid up to 560px; Outlook on Windows gets a fixed 560px wrapper table.
- **Dark mode:** the page turns #1B3A3E, text goes Soft White and pale grey-teal (#B9CFCD), and links and the italic phrase go light orange (#F3BA96). Applied in Apple Mail and iOS (`prefers-color-scheme`) and in Outlook.com and the Outlook apps (`data-ogsc` / `data-ogsb` rules, in their own `<style>` block). Gmail's apps recolour emails their own way, which can't be controlled, so every colour pair stays readable when they do.
- **Phones:** the side padding drops to 20px and the heading to 26px. The layout already fits without those rules, for clients that ignore them.
- **Email-safe build:** tables and inline styles only, every colour set both as a `bgcolor` attribute and in CSS, px line-heights with `mso-line-height-rule: exactly`, preview text hidden with `mso-hide: all`. Each email is about 8–15KB, well under Gmail's 102KB clipping limit.
- **Before launch:** send each email to real Gmail, Outlook.com, Yahoo and iCloud accounts and open them on a phone and in Outlook for Windows, or use a preview service such as Litmus or Email on Acid. Check images off, dark mode, the plain text and every link.
- **Images:** only the logo, `logo@2x.png` (259×68, shown at 130×34), and its white version `logo-white@2x.png`, which dark mode swaps in where the email app allows it (Apple Mail, iOS, Outlook.com). Both are in `assets/email/` in the zip and served from `https://vivafolia.com/email/`. They have alt text, and the emails read fully with images off.

## Placeholders
| Placeholder | Filled with |
|---|---|
| `{name}` | The sender's first name; if they didn't give one, "Hi there," |
| `{event}` | The event name as they typed it (suggestions) |
| `{listing}` | The listing name with the year, e.g. "Sapporo Snow Festival 2027" |
| `{link}` | The button's address (listing page, report link, claim form…) |
| `{due_date}` | 2 working days from the request, e.g. "Thursday 3 December" (Singapore working days) |
| `{month}`, `{page_views}`, `{clicks}` | Monthly report figures, the same numbers as the admin (METRICS.md) |
| `{stop_url}`, `{unsub_url}` | One-click links: stop monthly reports for that listing; leave the early-access list |
| `{country}`, `{domain}`, `{as_listed}`, `{feature}` | As named; used in the alternative wordings |
| `{business_address}` | Vivafolia's business address (still to decide, as in Terms) |

The reference number (#1042) is the submission id, the same one shown on the form's "Sent" screen.

## Rules
- **Form replies (1–5)** go out straight after the form is sent, and only to an email address the person typed in. Emails 1 and 2 are skipped when no email was given.
- **Inbox replies (6–11)** are saved replies: they open in the Inbox reply box filled in, Angie can edit them, and what's sent is stored with the message (ADMIN.md §7). In the built site they are sent in the same template, with no big heading and no listing card: the words Angie wrote, the sign-off, and the "in reply to a message you sent" footer.
- **The monthly report (12)** is designed but **not sent in v1** (ROADMAP #2). Until then, claimed organisers ask for their report and get a report link by reply. When it's built, it goes only to claimed listings, on the 1st, and "Stop monthly reports" turns it off in one click.
- **Early-access emails (5, and 13 when it is used)** go only to people who ticked "Email me about organiser tools". Every one has an Unsubscribe link, plus `List-Unsubscribe` and `List-Unsubscribe-Post` headers for one-click unsubscribe (good practice, and required by Gmail and Yahoo for bulk senders). Unsubscribing sets `submissions.unsubscribed_at`.
- **The note to an organiser (14)** is written and sent by Angie, one organiser at a time. Never send it in bulk: under Singapore's Spam Control Act, unsolicited commercial email sent in bulk must start its subject with "&lt;ADV&gt; " and carry an unsubscribe facility.
- **"2 working days"** and the business address follow the decisions still open for Terms. Change them in both places together.
- Sending setup (SPF, DKIM, DMARC, the email service) is in ADMIN.md, Stack.

## The emails

### 1. Suggestion received
- **When:** Right after someone suggests an event, only if they gave an email (it’s optional on that form).
- **Subject:** Thanks for suggesting {event}
- **Preview text:** I’ll check it against the official page within 2 working days.
- **Footer:** Reply to a form
- **Files:** `emails/suggest-received.html`, `emails/suggest-received.txt`

```text
Thanks, I’ve got it.

Hi {name},

Thanks for suggesting Riverside Lantern Walk. I check every listing against the official page before it goes up, so here’s what happens next.

What happens next
1. I check the official page, within 2 working days.
2. If it’s a fit, I write a short listing in my own words.
3. When it’s live, I’ll email you the link.

What you sent
Event: Riverside Lantern Walk
Official page: lanternwalk.example.com
Where: Chiang Mai, Thailand
When: March
Reference: #1042

If you organise it, you can claim it once it’s live to confirm the details and see how many travellers find it.

Happy travels,
Angie
```

### 2. Correction received
- **When:** Right after someone sends a correction, only if they gave an email.
- **Subject:** Thanks, I’ll check {listing}
- **Preview text:** I’ll compare it with the official page and reply within 2 working days.
- **Footer:** Reply to a form
- **Files:** `emails/correction-received.html`, `emails/correction-received.txt`

```text
Thanks for the fix.

Hi {name},

Thanks for letting me know about this listing. I’ll check what you sent against the official page and update it if something has changed.

Sapporo Snow Festival 2027
Winter festival · 4 – 11 Feb 2027 · Odori Park, Sapporo · Free

What you sent
What’s wrong: Times
You said: “The ice sculptures are lit until 10 pm, not 9 pm.”
Reference: #1043

I’ll email you when it’s done.

Happy travels,
Angie
```

### 3. Claim received
- **When:** Right after someone claims a listing.
- **Subject:** Your claim for {listing}
- **Preview text:** I’ll confirm you’re with the event, usually within 2 working days.
- **Footer:** Reply to a form
- **Files:** `emails/claim-received.html`, `emails/claim-received.txt`

```text
Almost yours.

Hi {name},

Thanks for claiming this listing. I just need to confirm you’re with the event, which usually takes up to 2 working days.

Sapporo Snow Festival 2027
Winter festival · 4 – 11 Feb 2027 · Odori Park, Sapporo · Free

Once it’s approved
✓ “Details confirmed by the organiser” shows on the listing.
✓ You can ask for your report any time: page views, clicks to your site and where travellers come from.
✓ Your messages go to the top of my inbox.

What you sent
Name: Yuki Tanaka
Role: Marketing
Email: yuki@snowfes.example.com
Reference: #1044

Quickest way to confirm: if you used a personal email, reply to this one from an address at snowfes.com.

Happy travels,
Angie
```

### 4. Removal request received
- **When:** Right after someone asks for a listing to be removed.
- **Subject:** Your request to remove {listing}
- **Preview text:** I’ll reply within 2 working days, by {due_date}.
- **Footer:** Reply to a form
- **Files:** `emails/removal-received.html`, `emails/removal-received.txt`

```text
I’ll take a look.

Hi {name},

I’ve got your request to remove this listing. I’ll reply within 2 working days, by Thursday 3 December.

Symphony in the Gardens
Concert · Sat 20 Feb 2027 · Botanic Gardens, Singapore · Free

What you sent
Reason: I organise it and don’t want it listed
Reference: #1045

If only a detail is wrong, a correction might be all it needs: just reply with what should change.

Happy travels,
Angie
```

### 5. Early access: you’re on the list
- **When:** Right after someone joins organiser early access (they ticked “Email me about organiser tools”).
- **Subject:** You’re on the list
- **Preview text:** I’ll email you when there’s something for organisers to try.
- **Footer:** Early-access list (with “Unsubscribe”)
- **Files:** `emails/early-access-welcome.html`, `emails/early-access-welcome.txt`

```text
You’re on the list.

Hi {name},

Thanks for your interest in what’s next for organisers. None of these tools are ready yet, and plans may change, but you’ll be among the first to try them.

You picked: Feature page, Sustainability

I’ll only email you about organiser tools, and not often. Got an idea, or something you’d love to see? Just reply.

See what’s in the works: https://vivafolia.com/list-your-event#works

Happy travels,
Angie
```

### 6. Suggestion is live
- **When:** From the Inbox, when a suggested event is published. Only if the sender gave an email.
- **Subject:** It’s live: {listing}
- **Preview text:** Thanks for the suggestion. Here’s the listing.
- **Footer:** Reply from the Inbox
- **Files:** `emails/suggestion-live.html`, `emails/suggestion-live.txt`

```text
It’s live.

Hi {name},

Thanks again for suggesting this. It’s now on Vivafolia, with a link straight to the official site.

Riverside Lantern Walk 2027
Lantern festival · 12 – 14 Mar 2027 · Riverside, Chiang Mai · Free

See the listing: {link}

Is it yours? Claim it to confirm the details and see how many travellers find it.

Happy travels,
Angie
```

### 7. Suggestion not added
- **When:** From the Inbox, when a suggestion can’t be listed. Pick one reason.
- **Subject:** About your suggestion: {event}
- **Preview text:** I couldn’t add it this time. Here’s why.
- **Footer:** Reply from the Inbox
- **Files:** `emails/suggestion-declined.html`, `emails/suggestion-declined.txt`

```text
Not this time, sorry.

Hi {name},

Thanks for suggesting Night Food Walk. I couldn’t add it this time, because I couldn’t find an official page for it, and I only list events I can check at the source.

Other reasons, pick one: it isn’t open to the public · {country} isn’t on Vivafolia yet, so I’ve kept your suggestion for when it is · it’s already listed as {listing}.

If something changes, like an official page going up, just reply and I’ll look again.

Happy travels,
Angie
```

### 8. Correction made
- **When:** From the Inbox, after a correction is checked. Two versions: updated, or checked and left as it is.
- **Subject:** Updated: {listing}
- **Preview text:** Thanks to you, the listing is right again.
- **Footer:** Reply from the Inbox
- **Files:** `emails/correction-done.html`, `emails/correction-done.txt`

```text
All fixed.

Hi {name},

Thanks for the correction. I checked it against the official page and updated the listing.

What changed
Times: Was 5 pm – 9 pm. Now 5 pm – 10 pm.
Checked: snowfes.com · 2 Dec 2026

Sapporo Snow Festival 2027
Winter festival · 4 – 11 Feb 2027 · Odori Park, Sapporo · Free

See the listing: {link}

If nothing changed, say instead: I checked the official page, and it still shows {as_listed}, so I’ve left the listing as it is. If you have a newer source, reply with the link and I’ll look again.

Happy travels,
Angie
```

### 9. Claim approved
- **When:** From the Inbox, when a claim is approved.
- **Subject:** {listing} is yours on Vivafolia
- **Preview text:** Your listing now shows “Details confirmed by the organiser”.
- **Footer:** Reply from the Inbox
- **Files:** `emails/claim-approved.html`, `emails/claim-approved.txt`

```text
It’s yours.

Hi {name},

You’re now confirmed as the organiser of this listing.

Sapporo Snow Festival 2027
Winter festival · 4 – 11 Feb 2027 · Odori Park, Sapporo · Free
✓ Details confirmed by the organiser

What changes
✓ The listing shows “Details confirmed by the organiser”.
✓ Ask for your report any time: just reply to this email.
✓ Your messages go to the top of my inbox.

See your report: {link}

You can’t edit the listing yourself yet. To change anything, just reply to this email.

Happy travels,
Angie
```

### 10. Claim: one more step
- **When:** From the Inbox (“Ask for proof”), when the claim can’t be confirmed from the email used.
- **Subject:** One more step for {listing}
- **Preview text:** I just need to confirm you’re with the event.
- **Footer:** Reply from the Inbox
- **Files:** `emails/claim-more-info.html`, `emails/claim-more-info.txt`

```text
Just one more step.

Hi {name},

Thanks for claiming this listing. I couldn’t confirm you’re with the event from the email you used, so could you do one of these?

Sapporo Snow Festival 2027
Winter festival · 4 – 11 Feb 2027 · Odori Park, Sapporo · Free

1. Reply from an email address at snowfes.com.
2. Or send a link to a page on the official site that names you or your team.
3. Or ask someone at the organiser to reply to confirm.

As soon as I can confirm it, I’ll approve the claim.

Happy travels,
Angie
```

### 11. Listing removed
- **When:** From the Inbox, after a removal request is done.
- **Subject:** Removed: {listing}
- **Preview text:** It’s off Vivafolia now.
- **Footer:** Reply from the Inbox
- **Files:** `emails/listing-removed.html`, `emails/listing-removed.txt`

```text
It’s been removed.

Hi {name},

As you asked, Symphony in the Gardens is no longer on Vivafolia. Its page has gone, and so have the links to it from other pages on the site.

Search engines can take a few weeks to drop old pages. If you change your mind, reply and I can put it back.

Happy travels,
Angie
```

### 12. Monthly organiser report
- **When:** Not sent in v1 (ROADMAP #2). When it’s built: on the 1st of every month, to claimed listings (Settings › Organiser reports). Numbers are for the month just ended.
- **Subject:** {listing}: your {month} on Vivafolia
- **Preview text:** {page_views} page views and {clicks} clicks to your site last month.
- **Footer:** Monthly report (with “Stop monthly reports”)
- **Files:** `emails/monthly-report.html`, `emails/monthly-report.txt`

```text
Your November, in numbers.

Hi {name},

Here’s how travellers found Sapporo Snow Festival on Vivafolia in November.

1,240 page views · 96 clicks to your site · 61% from abroad

Where they came from
Singapore: 39%
Australia: 18%
Hong Kong: 12%
Malaysia: 9%
United States: 6%

Planning ahead: Half looked 58 days or more before it starts
Searches that found it: “sapporo snow festival 2027 dates”, “sapporo february events”
Compared with: The most viewed of 14 Japan listings in November

See the full report: {link}

Something changed, like times or prices? Reply and I’ll update the listing first.

Happy travels,
Angie
```

### 13. Organiser news (template)
- **When:** By hand from Angie's own inbox, not built into the site, to the early-access list (subscribed only), when a planned tool is ready to try. Not used until there is an organiser tool to announce (after v1). Fill in the parts in braces.
- **Subject:** New for organisers: {feature}
- **Preview text:** You asked to hear about it first.
- **Footer:** Early-access list (with “Unsubscribe”)
- **Files:** `emails/organiser-news.html`, `emails/organiser-news.txt`

```text
Feature pages, now open.

Hi {name},

You asked to hear when feature pages were ready to try. They are.

{What it is in one or two sentences. What it costs, if anything. Who it’s for.}

Try it: {link}

Questions or ideas? Just reply.

Happy travels,
Angie
```

### 14. Note to an organiser
- **When:** By hand from Angie's own inbox, not built into the site, one organiser at a time, with their report link. Never sent in bulk.
- **Subject:** {listing} on Vivafolia
- **Preview text:** Travellers have been looking at it. Here’s what they did.
- **Footer:** Personal note
- **Files:** `emails/organiser-outreach.html`, `emails/organiser-outreach.txt`

```text
Travellers are looking at your festival.

Hi {name},

I’m Angie, and I run Vivafolia, a guide to festivals and events for travellers. I’ve listed your festival, with a link to your official site.

Sapporo Snow Festival 2027
Winter festival · 4 – 11 Feb 2027 · Odori Park, Sapporo · Free

310 page views in 30 days · 27 clicks to your site

See the full report: {link}

The report link works for 30 days. If it’s yours, you can claim the listing to confirm the details and ask for an updated report any time. If anything’s wrong, or you’d rather it wasn’t listed, just reply.

Happy travels,
Angie
```
