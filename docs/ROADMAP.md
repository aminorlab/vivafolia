# Vivafolia: roadmap (future work)

Everything planned after v1, numbered so each item can be referred to ("roadmap #6"). v1 itself is described in `CONTEXT.md`. Nothing here is promised publicly: List your event shows some of these as "Planned", with no dates or prices.

Status:
- **Next:** planned for v1.5.
- **Decided:** agreed for v2 (1 Dec 2026), not yet designed in detail.
- **Later:** wanted, timing open.
- **Idea:** suggested, not decided.

## v1.5

### 1. Region, city and month pages · Next
- A page for each region, city and month, built from listing addresses, each with its own URL (e.g. `/japan/hokkaido/sapporo`).
- Same building blocks as the Country page. `v_places` already lists the cities and regions.
- Good for search: "festivals in Sapporo in February".

### 2. Monthly organiser report by email · Next
- Kept for later (decided 2 Dec 2026). Claimed listings get their report emailed on the 1st of each month, with a one-click "Stop monthly reports".
- Until then, claimed organisers ask for their report and get a report link by reply; the site promises only that ("ask for your report any time").
- Ready: the email design (EMAILS.md #12) and the switch in Admin › Settings › Organiser reports (shown off).

### 3. Small additions to the organiser report · Next
- Comparison with the previous edition at the same point (yearly festivals).
- Interest before dates are announced (page views while dates are "to be announced").
- These replace "Deeper reports", which was dropped from the wishlist because the existing report already covers it.

## v2: organiser tools (shown under "In the works" on List your event)

### 4. List it yourself · Decided
- Organisers add and update their own listings, with organiser accounts.
- Start with drafts that Angie approves before they go live; open it up once quality holds.
- Core rules still apply: short listing, one-line in plain words, a source checked in the last 60 days.
- Wishlist key: `self`.

### 5. Your own feature page · Decided
- A dedicated page (the existing Feature or Cinematic design) for the organiser's event, with their photos and tips.
- Where it fits, a way to book: the organiser's own booking link, or booking requests.
- Booking appears only on listings the organiser has claimed. Rule 4 (no "Book" on listings Vivafolia gathered itself) still applies.
- Solves the photo shortage: organisers supply photos with permission.
- Wishlist key: `page`.

### 6. Sustainability: declared practices · Decided
- Organisers list specific, checkable practices (refill stations, shuttle from the station, reusable cups).
- Always shown as "Declared by the organiser", never as a Vivafolia badge or an overall "green" label (Singapore's CCS guide on quality claims, Oct 2025, warns against repeating unverified green claims).
- Anyone can report a false declaration. It's removed if it doesn't hold up.
- Wishlist key: `green` (shared with #7).

### 7. Sustainability: independent assessment · Decided
- An outside vendor assesses an event's sustainability on request, for a fee paid by the organiser.
- Shown with the assessor's name, the edition it covers and a link to the result. It expires with that edition.
- Vivafolia never scores events itself, and payment never changes a result. Any referral fee from the vendor is disclosed.
- To do: pick a vendor; check existing schemes (A Greener Festival, ISO 20121 assessors) that work in the launch countries.

### 8. Traveller-ready details · Decided
- Facts travellers need: English info, card payment, step-free access, how to get there, a rain plan.
- Supplied by the organiser or gathered from official sources, shown as facts on the listing page.
- Wishlist key: `trip` (shared with #9).

### 9. Trip planning nearby · Decided
- What to do, eat and stay near the event, with walking times.
- "Stay" could earn money later through hotel referral links (always labelled).
- To do: decide where the data comes from (curated by hand, or a places service and its cost).

### 10. Organiser subscriptions · Decided
- Tiered plans that bundle #4–#9. Not shown publicly yet: no prices or tier names on the site.
- Paid visibility is allowed but must be clearly labelled as paid, and money never changes a listing's facts or gets another listing removed (CONTEXT core rule 1).

## Later

### 11. Tourism-board partnerships · Later
- Accounts that manage many listings, country spotlights, and pitch packs for one destination.
- Licensed data or an API, e.g. Singapore Tourism Board's.

### 12. Hosted Postgres · Later
- Move to a hosted Postgres through Hyperdrive only if D1 is outgrown. Same stack otherwise.

## Ideas, not decided

### 13. Featured spots · Idea
- A paid spot labelled "Featured", kept separate from the date-ordered list (one per country page or festival row, or in a monthly email).
- The most direct way to earn money from visibility. It follows the labelling rule in #10.

### 14. Live updates and saved events · Idea
- Travellers save an event; organisers post "Sold out", "New date" or "Weather change", and people who saved it get an email.
- Organisers see how many people saved their event.
- Needs a way for travellers to save events, which means handling personal data (Privacy update).

### 15. Calendar sync · Idea
- Dates come in automatically from the organiser's site or calendar feed, so there are fewer manual re-checks.
- Pairs with #4.

### 16. "Listed on Vivafolia" badge · Idea
- A small badge organisers can put on their own site, linking to their listing. Free growth, and links back to Vivafolia help search.

## Not planned
- Ticket sales handled by Vivafolia, and reviews or ratings: outside what Vivafolia is.
- Paid placement inside the date-ordered list: it would break the trust that makes labelled spots (#13) worth paying for.
