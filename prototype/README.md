# Vivafolia v1: project files

Everything needed to start building Vivafolia v1.

- **Start with `BRIEF.md`**: the starter brief for the AI coding tool (stack, project layout, rules, how we work).
- **`docs/`**: CONTEXT, DESIGN, ADMIN, DATABASE, METRICS, EMAILS, ROADMAP and SPRINTS (the week-by-week plan).
- **`migrations/`**: D1 schema (`0001_initial.sql`) and every country, hidden (`0002_countries.sql`).
- **`seed/`**: sample data for local development and staging (never production).
- **`import/`**: the CSV import template and a 7-row example.
- **`emails/`**: the email template and the 14 emails (`.html` + `.txt`).
- **`assets/`**: `logo/` (logo, white logo, favicons), `email/` (the email logo PNGs) and `img/` (sample photos).
- **`scripts/`**: `build_countries.py`, which regenerates `0002_countries.sql`.
- **Prototype** (reference only; Sprint 0 moves it into `prototype/`): `landing.html` (final landing page), `singapore.html`, `japan/` (listing pages), `contact.html`, `list-your-event.html`, `about.html`, `privacy.html`, `terms.html`, `404.html`, `taiwan.html`, `report.html` (organiser report), `launching-soon.html` (the plain "Coming soon" page vivafolia.com shows before launch) and **`admin/`** (all 16 admin screens; start at `admin/index.html`), with `css/`, `js/` and `assets/img/`. `index.html` and `js/app.js` are the retired design A; ignore them.

To preview the prototype: `npx serve .` and open `landing.html`, `admin/index.html` or `launching-soon.html`. The pages use sample data; clicks and tabs work, but nothing is saved.

Before launch: every sample listing was gathered from public sources on 27 Nov 2026 and must be re-checked, and the placeholder photos replaced with licensed ones.
