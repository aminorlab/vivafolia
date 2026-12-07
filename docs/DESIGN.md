# Vivafolia: design guide (brief)

Warm, sunlit and calm: soft white paper, deep teal ink, orange and terracotta accents. It should feel like a well-kept travel notebook, not a ticketing app.

The palette is the **Bloom · Sunset voyage** theme from the original design system (`vf-styles.css`, `.theme-bloom.bloom-sunset`). Use only these tokens, or mixes of them. All values live as CSS variables in `css/styles.css`, under the same token names as the original.

## Colour
| Token | Name | Hex | Use |
|---|---|---|---|
| `--background` | Soft White | #FFFEFC | page and card background |
| `--foreground` | Dark Neutral | #383238 | headings, dark buttons, text on orange |
| `--primary` | Festival Orange | #E98243 | logo, "On now" tags, Official site on dark (with Dark Neutral text) |
| `--secondary` | Muted Teal | #286C70 | primary button ("See 7 listings ↓"), links, focus ring |
| `--muted` | Warm Sand | #F8EBDD | chips, inputs, soft sections, footer |
| `--muted-foreground` / `--inverse` | Deep Teal | #244B50 | body copy, secondary text, dark panels (festival cards) |
| `--accent` | Terracotta | #D95D45 | selected chips, selected festival card, fills |
| `--border` / `--input` | Terracotta at 24% / 32% | rgba(217,93,69,.24) / .32 | hairlines, outlines |

Mixes of the tokens (no other colours):
| Token | Hex | Use |
|---|---|---|
| `--accent-text` | #B95442 | terracotta text on light backgrounds (festival type, text links), for 4.5:1 contrast |
| `--accent-tint` / `--accent-ink` | #FAE8E2 / #A95041 | "During [festival]" tag |
| `--secondary-tint` | #E5ECEB | info notices |
| `--secondary-light` | #D4E1E0 | text and drawings on Deep Teal |
| `--primary-light` | #F3BA96 | small highlights on Deep Teal |

Festival types use terracotta text and event types use Deep Teal. That's the only colour difference between them; neither should look more important.

## Type
- **Display:** Bricolage Grotesque. Hero 40–78px bold, tight tracking (-0.035em), with one italic teal word ("*moment*"). Section titles 28px regular. Listing names 26px.
- **Body/UI:** Manrope 400–700. Body 16px, small text 12–14px.
- **Labels:** 12–13px, bold, uppercase, letter-spacing 0.12–0.16em (e.g. "WHEN ARE YOU TRAVELLING?", "WINTER FESTIVAL").

## Logo
The wordmark "Vivafolia" in Bricolage Grotesque 800 (outlined, so no font is needed to show it) with two orange sparks above the "a". The artwork is about 3.8:1 (viewBox 396.3 × 104.2). Files in `public/logo/`:
- `vivafolia-logo.svg`: Deep Teal wordmark (#244B50) + orange sparks (#D68651), for light backgrounds. PNGs at 400, 800 and 1600px wide.
- `vivafolia-logo-white.svg`: white wordmark + orange sparks, for dark backgrounds (Deep Teal, #1B3A3E). Same PNG sizes.
- **Favicon:** the two sparks alone: `favicon.svg`, `favicon.ico` (16, 32, 48), `favicon-16/32/192/512.png`, and `apple-touch-icon.png` (sparks on Soft White).
- **Sizes:** site header 32px tall, admin sidebar 29px, footer 26px, emails 34px (`public/email/logo@2x.png`, 259 × 68 shown at 130 × 34, plus `logo-white@2x.png` for dark mode). Set the height and let the width follow (`width: auto`); never hard-code a width. Never stretch it, recolour it, or add the old leaves.
- The leaf motif stays only as the photo fallback on country tiles.

## Shape and depth
- Pills (999px) for buttons, chips, tabs and tags. Cards 24px, the finder 30px, date tiles 22px.
- Shadows from the theme only: `--shadow-card` (`0 1px 0` + `0 18px 40px -24px`, Dark Neutral) for cards, `--shadow-soft` (`0 40px 80px -40px`) for panels.
- Photo overlays use the theme's `--gradient-veil` (transparent → Deep Teal at 85%).
- 1px borders in `--border`. Avoid heavy outlines and left-border accent cards.

## Layout
- Max width 1240px, 24px side padding. Generous vertical rhythm (52–72px between sections).
- Everything wraps for phones. Listing rows keep the date tile beside the name; the Official site button moves under the text.

## Key components
- **Sentence search** (landing page): H1 in display type (40–74px, bold, -0.03em) reading "Show me *everything*, *anywhere*, *coming up next*." The changeable words are Terracotta with a dashed underline and a small ▼; the open one gets a Terracotta-tint background, a solid underline and ▲. The last word and the full stop never split across lines. Under it: "Tap the underlined words to change them…" and an outlined teal **Use my location** pill (shown only while no location is shared). Each word opens a white panel (24px corners) below the sentence with a label and Done: categories as chips, where (Anywhere, Use my location, search, Popular), when (month chips with counts; empty months dashed). With a shared location, a line above it says "Showing Japan, where you are now. Show anywhere instead".
- **Destination row** (landing page, only while the place is "anywhere"): label "OR START WITH A DESTINATION", then region names in small Deep Teal text, each followed by white outlined pills (pin, country name, count). One line that scrolls sideways; it never wraps.
- **Month groups** (landing and Country page): heading in display type 22px semibold with a small count beside it, then the listing rows. Under the list on the landing page: a dark "Show 20 more" pill and "Showing 30 of 100".
- **Festival row cap:** at most 10 festival cards, then a dashed "See all N festivals" card.
- **Site header:** logo, destination picker, links (Categories, About, For organisers) and an outlined "Suggest an event". On phones (760px and below) the links and button move into a **Menu** (round outlined button with three lines, a `<details>` element so it works without JavaScript) that opens a white panel with the links and a dark "Suggest an event" pill; the picker sits beside the logo, or under it when the place name is long.
- **Destination picker:** pin + current place + chevron in a Warm Sand pill; opens a white panel with search, "All destinations", countries grouped by region with counts.
- **Suggestions:** icon square (pin = city, map = region, globe = country), name, "City · Hokkaido, Japan", count.
- **Listing row:** 84px **date tile** in its category colour, with the category drawing faint behind the date (35% opacity), then type label, name, optional "During…" tag, one-line description, facts (when · where with a teal "Map ↗" link · cost), and on the right an outlined "Official site ↗" with "From source · checked date".
- **Festival cards:** Deep Teal, 280px wide, in a horizontal scroll row; Terracotta when selected.
- **Country tiles:** photo (or coloured fallback with the white leaf motif) with a dark bottom gradient, name in display type, "x festivals · y events", "Next: …".

## Listing pages
Every listing has its own page at its permanent address. The listing row's name links to it. Samples on the canvas: "Listing page (automatic)" and "Dedicated page", both for Sapporo Snow Festival 2027.

**Automatic page** (made from the listing data; nothing to design per listing):
- Breadcrumb (country › region › city › name), tags (kind · type, category with its drawing, "Every year · early February"), the name **with the year**, the one-line description, and "✓ Dates confirmed · From {source} · checked {date}" (or the expected / not-announced wording).
- **Picture** beside the title, with "Photo: {credit}" under it. No picture: the category drawing in its colour.
- **Key facts card:** When, Times (local, with the time zone named), Where with Map ↗, Cost, Organiser (if set), and a big orange **Official site ↗** with "Dates and prices can change. Check the official site before you plan around it." On phones it sits right under the title.
- **Quick answers:** 3–4 short questions answered from the data (when, where, is it free, what time). Unknowns are said plainly ("haven't been announced yet").
- **Every year** (series only): "Usually …", and a table of past and upcoming dates.
- **Events during this festival** (festivals with linked events), then **Also on in {region} in {month}** (2–3 listing rows) and "Everything in {country} in {month} ›".
- "Is this yours, or is something out of date?" with Suggest a correction · Claim this listing.

**Dedicated page** (same address; a photo-led feature for selected festivals and events, written to make travellers want to go and organisers want to be listed). Sample: "Dedicated page", Sapporo Snow Festival 2027.
- **Hero:** full-bleed photo (about 700px tall) under a Deep Teal veil. On it: breadcrumb, tags, the name in display type up to 104px with the year in italic light orange (`--primary-light`), one line, and **Official site ↗** (orange), **Add to calendar** (.ics from the listing's dates and local times) and **Share**. On the right, a glass **"Starts in N days"** card (counted in the venue's time zone; "On now" during it, hidden after) and 3 photo thumbnails with "See all N photos". The credit is in the corner.
- **Key facts card** overlapping the hero's bottom edge (When, Times, Where + Map, Cost, Organiser), then the source line with "Suggest a correction".
- **At a glance:** 3–5 big numbers in display type, alternating Terracotta and Muted Teal, with a source line.
- **About:** text beside a tall photo (32px corners).
- **Places:** a zig-zag of large photo rows (about 440px tall, alternating sides), each with a big "01" number in light orange, the drawing badge, what's there, a "Best: …" tag, hours and Map ↗.
- **Festival week:** a day strip (with public holidays marked) and bars for this listing and other listings in the region that overlap, each linking to its page. It's followed by one line on the overlap.
- **Photos:** a 4-column mosaic (one 2×2 photo + four), 2 columns on phones, with captions and credits on the photos and "See all N photos" (lightbox).
- **Good to know:** numbered tip cards on a full-width Deep Teal band.
- **Quick answers** next to a Warm Sand **Every year** card, then **Also on in {region}**: cards with each listing's photo (or drawing).
- **For organisers:** a Warm Sand panel, "Is this your festival?", with Claim this listing / List another event, a line inviting photos with permission, and three cards: Listed by date (festivals and events side by side, soonest first), Keep it right, See who's coming (organiser report, any time). A dedicated page doesn't change the listing's place in lists.
- Every photo spot shows its suggested shot until filled, and falls back to the category drawing on the live site.

**Dedicated page, Cinematic style** (`style = 'cinematic'`; same blocks, launch-page look). Sample: "Dedicated page — Cinematic".
- **Sticky section bar** under the site header: the name, links to Overview · Sites · Highlights · Plan · Questions (hidden on phones), and an orange **Official site ↗** pill. Deep Teal-black (#1B3A3E) with blur.
- **Hero:** centred on #1B3A3E: the name as a small orange line, then a huge two-line headline (up to 136px, tight tracking) whose last word uses an orange-to-terracotta gradient ("Built from *snow.*"), a short line, Official site ↗, and text links "Add to calendar ›", "Share ›". Under it a wide photo (16:9, max 680px tall).
- **Statement:** one big paragraph (up to 60px) with a gradient phrase and footnote markers.
- **Numbers:** 4 giant figures (up to 112px), alternating gradient and Muted Teal.
- **Which site is for you?** (Places block): a three-column comparison with photo, drawing badge, name, one-line tagline, Map ›, then rows (Best for, What you'll see, Where, Getting there, Hours), on Warm Sand.
- **Highlights.** (Photos block): a horizontal snap carousel of tall 340×540 photo cards with a short caption over the top, and arrow buttons.
- **A full-bleed photo statement** for a mood ("The night shift."), from a Text + photo block.
- **Plan the trip.** (Tips block, plus the countdown and Festival week): a bento grid with a large countdown tile, a two-festival day strip, and tiles for Free, the public holiday, opening hours and where to stay. It becomes one column on phones.
- **Questions? Answers.** as an accordion, then **For organisers** on dark ("Your festival. Their trip."), **Also in Hokkaido**, and a **footnotes** strip: numbered sources, checked date, organiser, not affiliated, Suggest a correction.
- Same palette and fonts; Bricolage Grotesque at weight 600 with -0.035em tracking for display.
- Voice: the site's voice, factual and in our own words. Every fact comes from a listed source.

## Country page
One per live country at `/{country slug}`, made from the data (only the intro and photo are written, in Countries). Sample: "Country page — Singapore".
- **Hero:** breadcrumb (All destinations › Singapore), eyebrow with the region, an H1 "Festivals & events in" + the country name in display type up to 104px, the intro (160 characters max), then counts (festivals · events · on now) and "Next to start" with a link. Beside it, the country's tile photo with its credit (leaf fallback when there's none).
- **On now** (only when something is running today, in the country's time zone): a Deep Teal band with a card per listing: drawing tile, type, name, "Until {date}", place, cost, an orange "N days left" tag and Official site ↗.
- **When are you going?** A 12-month strip starting with the current month, each month showing its year and how many listings are on (overlap rule, so a Nov–Jan light-up counts in each). Months with nothing show "–" outlined. Pick one to narrow the list; pick again to clear. Under it, "Into" category chips with counts, only for categories the country has. 12 columns on desktop, 6 on phones.
- **Listings:** count, a line describing the filters (or "Soonest first. Dates not announced go last."), Clear, and the All / Festivals / Events switch. Unfiltered, listings are grouped by month under the month they start (listings already running sit in the current month), each heading saying how many are on now, starting, and on during the month. With a month picked, one group with everything on that month. Same listing rows as the landing page.
- **Empty:** "Nothing listed in March 2027 yet" (or "No lights listings…"), that it doesn't mean nothing's on, Suggest an event ›, and See everything in {country}.
- **Every year in {country}:** a bordered card listing the country's yearly series with the drawing, "Usually …" (from `series.usually_text`) and the next dates or "Not announced yet". For travellers planning a year out, and good for search.
- **More places on Vivafolia:** the other live countries' tiles, then the "Gathered by a traveller" panel and the footer.
- Search: title "Festivals & events in {country}: dates, places & official links", a description from the counts, and an ItemList of the listing pages.

## Public forms
One page, `/contact`, with five choices as tabs: **Suggest an event · Fix a listing · Claim a listing · Remove a listing · Organiser early access** (5 across on desktop, 3 on tablets, 2 on phones). Listing pages link straight to the right one with the listing set. Sample: "Public forms" (switch the choice; press Send with empty fields to see the errors; Preview props show any form in the empty, errors or sent state).
- **Layout:** H1 "What would you like to do?", four choice cards (2×2 on phones), then the form card with "What happens next" (3 numbered steps for that choice) and a short signed note from Angie beside it, which go below on phones.
- **Form card:** a title and one line per choice; for fix, claim and remove, an "About this listing" strip (date tile, name, dates, place, "Not this one?").
  - **Suggest:** name, official page link (https; hint: the organiser's own page, not a blog or ticket site), country pills (the six launch countries + Somewhere else, which asks which), city or area, when roughly, "Is it your event?" (Yes shows a note about claiming once it's live), anything else, then About you (name and email, both optional).
  - **Fix:** "What's wrong?" multi-select pills (Dates, Times, Place, Cost, Official link, Cancelled or postponed, Something else), what it should say, where to check it (optional link), About you (optional).
  - **Claim:** three cards on what claiming gives (the "Details confirmed by the organiser" label, their report any time, fixes first), a line that claiming is free and is usually checked within 2 working days, name, role, work email (hint: an address at the official site's domain is quickest), anything to add, and a required "I work for this event or can speak for it" checkbox.
  - **Organiser early access:** a dark note ("None of these are ready yet, and plans may change…"), "What would you use?" multi-select pills (the four planned tools + Something else), email (required), name and event or organisation (optional), "Anything you'd love to see?", and a required tick: "Email me about organiser tools… I can unsubscribe any time." The privacy line under Send changes to "Only used to email you about organiser tools. Never shared." Sent: "You're on the list."
  - **Remove:** a note that a fix is quicker if a detail is just wrong, reason as radio cards (I organise it and don't want it listed / It has ended for good / It isn't open to the public / Something else), tell me more (required for Something else), and an email (required: "I'll reply here within 2 working days").
- **Optional fields** say "Optional"; required ones don't. The Turnstile check sits above the Send button, with a one-line privacy note.
- **Errors** appear only after Send: a summary box at the top ("2 things to fix before sending") linking to each field, red borders and a message under each field (`aria-invalid`, `aria-describedby`). They update as you type.
- **Sent:** a check mark, a short thank-you in Angie's voice saying what happens next and when, a reference number, a link back to where they came from, and "Suggest another".

## List your event
Sample: "List your event". A launch-page look for the whole page, in Angie's voice, with no promises about price, accounts or dates. Big type (Bricolage Grotesque 700, up to 112px, -0.045em), the orange-to-terracotta gradient on key words, and gentle motion that stops under `prefers-reduced-motion`. On phones every section becomes one column.
1. **Hero** on #1B3A3E with soft orange and teal glows: a glass "For organisers" pill, H1 "Your event. *Their next trip.*" (second line in the gradient), one line, Suggest your event (orange) and Claim a listing (outlined). Beside it, three real listing cards stacked at slight angles and drifting, with floating chips: "Details confirmed by the organiser", "Sustainability efforts · in the works", "Official site ↗". On phones the cards become a plain list and the chips are hidden.
2. **Ticker:** a slow, endless scroll of real listing names with their countries in Warm Sand.
3. **"Three steps. *That's it.*"** Three cards, each with a moving picture on top: the official link typing itself, three facts ticking off, and the listing sliding in with a "Live" tag.
4. **"Wherever they look, *there it is.*"** A bento grid:
   - the sentence search ("Show me *lights* in *Japan*, *in February*.") with a listing row;
   - the Country page's month strip;
   - its own page (dark teal, the name with the year, a floating Official site ↗);
   - a full-width "Built to be found" tile with a search-result preview.
5. **"In the *works.*"** (the wishlist): the dark band with a glass "Planned for organisers" pill, the four animated "Planned" cards, "I'd use this" toggles, and Get early access → (see the cards in the wishlist notes below).
6. **"See who's *coming.*"** on Warm Sand: the claim pitch with a dark Claim your listing, beside a sample organiser report card (three numbers and a bar chart, clearly marked "Sample" and "Made-up numbers").
7. **"Ready when you are."** A big orange-to-terracotta card with the leaf, Suggest your event (dark) and hello@vivafolia.com.

**Wishlist cards ("In the works.")**
- Four glass cards in a 2×2 grid, each with a small animated preview, a "PLANNED" outline tag, a title and one line:
  - **List it yourself:** a mini "New listing" form typing "Lantern Walk".
  - **Your own feature page:** a mini dedicated page (name with the year, photo thumbnails, "Your photos · your tips") with a pulsing orange "Book ↗".
  - **Show your sustainability efforts:** "Declared by the organiser" chips (Refill stations, Shuttle from the station, Reusable cups) beside an "Independently assessed" ring.
  - **Help them plan the trip:** traveller-ready chips (English info, Cards accepted, Step-free), then "Nearby" rows sliding in: DO, EAT, STAY with walking minutes.
- **I'd use this** turns orange as **Count me in**. The bar under the grid sums up the picks, says "Not available yet, and plans may change", and has Get early access →.

## Privacy and Terms
- Breadcrumb, H1, one-line intro, "Last updated". Two columns: a sticky "On this page" list (240px) and the text (up to 720px); on phones the list sits above the text.
- A pale teal **"The short version"** box with ticks first, then sections with 24px headings, then a Warm Sand "Questions?" box.
- On the boards only, a terracotta-tint note says it's a draft, and the wording that needs a decision is highlighted.

## 404 and Coming soon
- **404:** eyebrow "Page not found · 404", H1 "This one's *not here.*", a line on why, See what's on / Report a broken link, three date tiles spelling 4·0·4 (PAGE NOT FOUND), then the country tiles.
- **Coming soon:** a Deep Teal gradient hero with the leaf, an orange "Coming soon" pill, H1 "{Country} is on its way.", one line, Suggest an event in {country} (orange) and See everything that's live; then "Know a festival in {country}?" and "Travelling sooner?" with nearby live country tiles.

## Launching soon (before launch)
One static page at `/` until launch, centred on a Soft White canvas with a Warm Sand glow rising from the bottom edge (radial gradient). Top to bottom: the logo (200px wide); a pill "Launching early 2027" (Warm Sand, 12px uppercase, Deep Teal); the heading "Coming *soon*." (Bricolage Grotesque 700, up to 78px, Dark Neutral, with "soon" in italic Muted Teal); the pitch "Festivals and events wherever you’re travelling, soonest first, each with a link to the official site." (Manrope, up to 19px); "Starting with Singapore, Malaysia, Thailand, South Korea, Japan and Taiwan." (15px); a row of the 8 category drawings as 60px rounded tiles (52px on phones), each in its category colour, tilted a few degrees and staggered up and down (decorative, `aria-hidden`); and a footer "Organisers and tourism boards: hello@vivafolia.com" (a `mailto:` link, Muted Teal, underlined) with "© 2026 Vivafolia" under it. The tile drawings are the same SVGs as the categories. Fonts are self-hosted. Static, no JavaScript. Sample: "Launching soon" on the canvas.

## Footer
Warm Sand. Top row: the logo and the tagline, then links (About, List your event, Contact, Privacy, Terms). Under a hairline: "Not affiliated with any organiser listed. Dates and prices can change: check the official site." and "© 2026 Vivafolia".

## Emails
One simple template for every email: a white page, the logo, the message, one orange button at most, and a grey footer. Blocks, dark mode, how it works in Outlook, Gmail and Yahoo, and every email's wording are in `EMAILS.md`. Canvas: "Email template" and "Emails".

## Categories (drawings)
8 simple flat drawings using only the palette above, one per category:
- **lights** (Deep Teal, string lights): light-ups, lantern and light festivals, light trails
- **street** (Terracotta, bunting): street parties, parades, night markets as events
- **heritage** (Warm Sand, temple): religious, traditional and New Year festivals
- **cultural** (Muted Teal, drum): arts, film, cultural shows, art fairs
- **music** (Festival Orange, notes): concerts, music festivals
- **fire** (dark teal, flames): fireworks, fire festivals, bonfires
- **food** (light orange #F3BA96, bowl): food festivals, tours, workshops
- **seasonal** (pale teal #D4E1E0, blossom, snowflake, leaf): Christmas fairs, snow, flower and harvest festivals

Light backgrounds (heritage, food, seasonal) use Deep Teal ink on the date tile; the rest use white. A new category needs a new drawing, background and ink colour in `data.js`. Keep them geometric, 2–3 colours, no outlines.

## Imagery
Only use photos you have rights to: your own, a free licence (with its link), or written permission (e.g. from the organiser or a tourism board). Never copy organiser photos from their site or social media. Every photo has alt text and a visible credit ("Photo: …"). Listing pages without a photo show the category drawing; country tiles use the coloured leaf fallback. No stock filler.

## Voice
Plain, warm and honest. Short sentences. Say what's uncertain ("Expected · to be confirmed"). Talk to "you"; where Angie speaks (About, forms, List your event, emails) it's "I", never "we". No hype, no emoji.

## Accessibility
Real buttons and links; `aria-pressed` on toggles, `aria-expanded` on the sentence words, labelled inputs, visible focus ring (Festival Orange). Text contrast 4.5:1 minimum. Respect `prefers-reduced-motion`.
