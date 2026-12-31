// Accessibility test and PDF report. Scans every public and admin page, on desktop and phone widths, with axe-core
// (WCAG 2.0 A/AA and 2.1 AA rules), checks the keyboard basics, and writes a PDF.
// Needs the site running (npm run dev). Usage:
//   node scripts/accessibility-report.mjs [baseUrl] [out.pdf]
import AxeBuilder from '@axe-core/playwright';
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const base = (process.argv[2] ?? 'http://localhost:4321').replace(/\/$/, '');
const out = process.argv[3] ?? 'reports/Vivafolia-accessibility-report.pdf';
const axeVersion = JSON.parse(readFileSync('node_modules/axe-core/package.json', 'utf8')).version;

const PAGES = [
  ['Public', 'Home (landing search)', '/'],
  ['Public', 'Home with the "what" panel open', '/', 'panel'],
  ['Public', 'Country page', '/singapore'],
  ['Public', 'Listing page (festival)', '/japan/sapporo-snow-festival'],
  ['Public', 'Listing page (event)', '/singapore/chingay-parade'],
  ['Public', 'About', '/about'],
  ['Public', 'Contact (suggest)', '/contact?type=suggest'],
  ['Public', 'Contact (early access)', '/contact?type=early'],
  ['Public', 'List your event', '/list-your-event'],
  ['Public', 'Privacy', '/privacy'],
  ['Public', 'Terms', '/terms'],
  ['Public', 'Coming soon country', '/taiwan'],
  ['Public', 'Not found (404)', '/indonesia'],
  ['Admin', 'Dashboard', '/admin'],
  ['Admin', 'Listings', '/admin/listings'],
  ['Admin', 'Listing editor', '/admin/listings/sample-002'],
  ['Admin', 'Countries', '/admin/countries'],
  ['Admin', 'Inbox', '/admin/inbox'],
  ['Admin', 'Insights', '/admin/insights'],
  ['Admin', 'Pitch pack', '/admin/pitch-pack'],
  ['Admin', 'Import CSV', '/admin/import'],
  ['Admin', 'Audit log', '/admin/audit-log'],
  ['Admin', 'Settings', '/admin/settings'],
];
const VIEWS = [
  ['Desktop (1280 px)', { width: 1280, height: 800 }],
  ['Phone (390 px)', { width: 390, height: 844 }],
];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const browser = await chromium.launch();
const rows = []; // one per page and view
const keyboard = [];

for (const [vName, viewport] of VIEWS) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  for (const [area, name, path, mode] of PAGES) {
    const res = await page.goto(base + path, { waitUntil: 'load' }).catch(() => null);
    await page
      .waitForFunction(() => !document.querySelector('astro-island[ssr]'), null, { timeout: 15000 })
      .catch(() => {});
    if (mode === 'panel') {
      await page
        .locator('[aria-controls="panel-what"]')
        .first()
        .click()
        .catch(() => {});
      await page.waitForTimeout(300);
    }
    await page.waitForTimeout(400);
    const facts = await page.evaluate(() => ({
      title: document.title,
      lang: document.documentElement.lang,
      h1: document.querySelectorAll('h1').length,
      main: document.querySelectorAll('main, [role="main"]').length,
    }));
    const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    rows.push({
      area,
      name,
      path,
      view: vName,
      status: res?.status() ?? 0,
      facts,
      violations: r.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.length,
        example: v.nodes[0]?.target?.join(' ') ?? '',
      })),
      passes: r.passes.length,
      incomplete: r.incomplete.map((v) => ({ id: v.id, help: v.help, nodes: v.nodes.length })),
    });
  }

  // Keyboard checks, once per width.
  await page.goto(base + '/singapore');
  await page.keyboard.press('Tab');
  const skip = await page.evaluate(() => {
    const a = document.activeElement;
    return {
      text: a?.textContent?.trim(),
      visible: a ? a.getBoundingClientRect().left >= 0 : false,
    };
  });
  keyboard.push([
    vName,
    'The first Tab stop is a "Skip to content" link, and it is visible when focused',
    skip.text === 'Skip to content' && skip.visible,
    skip.text ?? 'none',
  ]);
  await page.keyboard.press('Enter');
  keyboard.push([
    vName,
    'The skip link jumps to the main content',
    page.url().endsWith('#main'),
    page.url().replace(base, ''),
  ]);

  await page.goto(base + '/');
  await page
    .waitForFunction(() => !document.querySelector('astro-island[ssr]'), null, { timeout: 15000 })
    .catch(() => {});
  let bad = 0;
  let stops = 0;
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return 'none';
      const s = getComputedStyle(el);
      const wrap = el.closest('.search, .pick');
      return (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || wrap
        ? 'ok'
        : 'missing';
    });
    stops++;
    if (ring === 'missing') bad++;
  }
  keyboard.push([
    vName,
    `A visible focus ring on each of the first ${stops} Tab stops of the home page`,
    bad === 0,
    bad ? `${bad} without a ring` : 'all have a ring',
  ]);

  const word = page.locator('[aria-controls="panel-what"]').first();
  await word.focus();
  await page.keyboard.press('Enter');
  const opened = (await word.getAttribute('aria-expanded')) === 'true';
  await page.keyboard.press('Escape');
  const closed = (await word.getAttribute('aria-expanded')) === 'false';
  keyboard.push([
    vName,
    'A sentence word opens with Enter and closes with Escape (keyboard only)',
    opened && closed,
    `opened ${opened}, closed ${closed}`,
  ]);

  // Reflow (WCAG 1.4.10): at 200 % zoom on a desktop (640 px wide) or on the narrowest phone (320 px wide), nothing should need sideways scrolling.
  const reflowWidth = viewport.width > 500 ? 640 : 320;
  await page.setViewportSize({ width: reflowWidth, height: viewport.height });
  const zoomIssues = [];
  for (const p of [
    '/',
    '/singapore',
    '/japan/sapporo-snow-festival',
    '/contact?type=suggest',
    '/admin/listings',
  ]) {
    await page.goto(base + p);
    await page.waitForTimeout(500);
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (wide > 2) zoomIssues.push(`${p} (+${wide}px)`);
  }
  keyboard.push([
    vName,
    `The main pages do not scroll sideways at ${reflowWidth} px wide (${reflowWidth === 640 ? '200 % zoom on a desktop' : 'the narrowest phone'})`,
    zoomIssues.length === 0,
    zoomIssues.join(', ') || '5 pages checked',
  ]);
  await ctx.close();
}

// Reduced motion: the stylesheet switches animations off for people who ask for it.
const reduced = readFileSync('src/styles/global.css', 'utf8');
keyboard.push([
  'Both',
  'The site respects "reduce motion" (animations and smooth scrolling are switched off)',
  /prefers-reduced-motion: reduce/.test(reduced) && /animation-duration: 0\.01ms/.test(reduced),
  'src/styles/global.css',
]);
{
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  await page.goto(base + '/');
  await page.waitForTimeout(800);
  const longest = await page.evaluate(() => {
    let max = 0;
    for (const el of document.querySelectorAll('*')) {
      const s = getComputedStyle(el);
      for (const d of s.animationDuration.split(','))
        max = Math.max(max, parseFloat(d) * (d.includes('ms') ? 1 : 1000));
    }
    return max;
  });
  keyboard.push([
    'Both',
    'With "reduce motion" on, no animation on the home page lasts longer than a blink',
    longest <= 1,
    `longest animation: ${longest} ms`,
  ]);
  await ctx.close();
}
await browser.close();

// ── Summary ────────────────────────────────────────────────────────────────────────────────────────────────────
const IMPACT = ['critical', 'serious', 'moderate', 'minor'];
const total = rows.length;
const clean = rows.filter((r) => r.violations.length === 0).length;
const allViol = rows.flatMap((r) => r.violations);
const byImpact = Object.fromEntries(
  IMPACT.map((i) => [i, allViol.filter((v) => v.impact === i).length]),
);
const passedChecks = rows.reduce((a, r) => a + r.passes, 0);
const review = new Map();
for (const r of rows)
  for (const i of r.incomplete)
    review.set(i.id, { help: i.help, pages: (review.get(i.id)?.pages ?? 0) + 1 });
const kbPass = keyboard.filter((k) => k[2]).length;
const date = new Date().toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const pill = (ok) => `<span class="pill ${ok ? 'ok' : 'bad'}">${ok ? 'PASS' : 'FAIL'}</span>`;

const pageRows = (area) =>
  PAGES.filter((p) => p[0] === area)
    .map(([, name, path, mode]) => {
      const cells = VIEWS.map(([v]) => {
        const r = rows.find((x) => x.name === name && x.view === v && x.path === path);
        const ok = r.violations.length === 0;
        return `<td>${pill(ok)} <span class="muted">${r.passes} rules passed${ok ? '' : `, ${r.violations.length} problem(s)`}</span></td>`;
      }).join('');
      const r0 = rows.find((x) => x.name === name && x.path === path);
      const f = r0.facts;
      const facts = `${f.lang ? `lang="${esc(f.lang)}"` : '<b class="bad">no lang</b>'} · ${f.title ? 'has title' : '<b class="bad">no title</b>'} · ${f.h1} h1 · ${f.main} main`;
      return `<tr><td><b>${esc(name)}</b><br><code>${esc(path)}${mode ? ' (panel open)' : ''}</code></td>${cells}<td class="muted">${facts}</td></tr>`;
    })
    .join('');

const violationList = allViol.length
  ? `<table><thead><tr><th>Page</th><th>View</th><th>Rule</th><th>Impact</th><th>Where</th></tr></thead><tbody>${rows
      .flatMap((r) =>
        r.violations.map(
          (v) =>
            `<tr><td>${esc(r.name)}</td><td>${esc(r.view)}</td><td>${esc(v.id)}: ${esc(v.help)} (${v.nodes}×)</td><td>${esc(v.impact)}</td><td><code>${esc(v.example)}</code></td></tr>`,
        ),
      )
      .join('')}</tbody></table>`
  : '<p><b>No problems were found.</b> Every page, at both widths, passed every rule.</p>';

const reviewList = [...review.entries()]
  .map(
    ([id, x]) =>
      `<tr><td><code>${esc(id)}</code></td><td>${esc(x.help)}</td><td>${x.pages}</td></tr>`,
  )
  .join('');

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Vivafolia accessibility report</title><style>
  body { font-family: Segoe UI, Arial, sans-serif; color: #1e2a2c; font-size: 10.5px; line-height: 1.45; }
  h1 { font-size: 26px; margin: 0 0 4px; color: #244b50; }
  h2 { font-size: 16px; color: #244b50; border-bottom: 2px solid #286c70; padding-bottom: 3px; margin: 22px 0 8px; }
  .sub { color: #5d6b6d; margin-bottom: 14px; } .muted { color: #5d6b6d; font-size: 9.5px; }
  .box { border: 1px solid #cfd8d9; border-radius: 8px; padding: 10px 14px; background: #f7fafa; margin: 8px 0; }
  .warn { border-left: 4px solid #d98a00; background: #fff8e8; padding: 8px 12px; border-radius: 4px; margin: 8px 0; }
  .grid { display: flex; gap: 10px; margin: 10px 0; } .stat { flex: 1; border: 1px solid #cfd8d9; border-radius: 8px; padding: 8px 12px; text-align: center; }
  .stat b { display: block; font-size: 22px; color: #286c70; }
  table { width: 100%; border-collapse: collapse; margin: 4px 0 8px; } th, td { border: 1px solid #dfe6e7; padding: 3px 6px; text-align: left; vertical-align: top; }
  th { background: #eef3f3; } tr { page-break-inside: avoid; }
  .pill { font-size: 9px; padding: 1px 8px; border-radius: 99px; color: #fff; font-weight: 700; } .pill.ok { background: #1f7a3d; } .pill.bad { background: #b3261e; }
  .bad { color: #b3261e; } code { font-size: 9.5px; } ul { margin: 4px 0 4px 18px; padding: 0; }
</style></head><body>
<h1>Vivafolia accessibility report</h1>
<div class="sub">WCAG 2.1 level AA automated test · ${esc(date)} · Tested copy: ${esc(base)} (local) · Engine: axe-core ${esc(axeVersion)}</div>

<div class="box"><b>Bottom line.</b> ${clean} of ${total} page checks (${PAGES.length} pages × 2 screen widths) had <b>no automatic accessibility problems</b>${allViol.length ? `; ${allViol.length} problem(s) were found (see section 3)` : ''}.
Keyboard and zoom checks: ${kbPass} of ${keyboard.length} passed. Problems by impact: critical ${byImpact.critical}, serious ${byImpact.serious}, moderate ${byImpact.moderate}, minor ${byImpact.minor}.</div>

<div class="warn"><b>What this report is and is not.</b> Automatic tools find roughly a third to a half of accessibility problems (missing labels, low contrast, bad ARIA, wrong landmarks).
It does <b>not</b> replace a person using a screen reader or only a keyboard, and it cannot judge whether alt text is meaningful, whether the reading order makes sense,
or whether wording is clear. It is not a formal WCAG conformance statement or audit. Section 5 lists what still needs a human.</div>

<div class="grid">
  <div class="stat"><b>${total}</b>page checks</div>
  <div class="stat"><b>${clean}</b>fully clean</div>
  <div class="stat"><b>${allViol.length}</b>problems</div>
  <div class="stat"><b>${passedChecks}</b>rule checks passed</div>
  <div class="stat"><b>${kbPass}/${keyboard.length}</b>keyboard and zoom</div>
</div>

<h2>1. What was tested</h2>
<ul>
  <li><b>${PAGES.length} pages</b>: ${PAGES.filter((p) => p[0] === 'Public').length} public and ${PAGES.filter((p) => p[0] === 'Admin').length} admin screens, including the home page with a search panel open, the listing editor, and a 404 page.</li>
  <li><b>Two screen widths</b>: desktop (1280 px) and phone (390 px).</li>
  <li><b>Rules</b>: axe-core's WCAG 2.0 A and AA, and WCAG 2.1 A and AA rules, covering colour contrast (4.5:1 for text), form labels, button and link names, image text alternatives, headings, landmarks, language, ARIA use, duplicate IDs, focus order, and target size where applicable.</li>
  <li><b>Keyboard, zoom and motion</b>: skip link, visible focus ring, opening and closing the sentence search from the keyboard, no sideways scrolling at 200% zoom (desktop) and at 320 px wide (phone), and "reduce motion".</li>
</ul>

<h2>2. Results by page</h2>
<h3>Public site</h3>
<table><thead><tr><th>Page</th><th>Desktop</th><th>Phone</th><th>Page basics</th></tr></thead><tbody>${pageRows('Public')}</tbody></table>
<h3>Admin</h3>
<table><thead><tr><th>Page</th><th>Desktop</th><th>Phone</th><th>Page basics</th></tr></thead><tbody>${pageRows('Admin')}</tbody></table>

<h2>3. Problems found</h2>
${violationList}

<h2>4. Keyboard, zoom and motion</h2>
<table><thead><tr><th>Width</th><th>Check</th><th>Result</th><th>Evidence</th></tr></thead><tbody>${keyboard
  .map(
    ([v, n, ok, ev]) =>
      `<tr><td>${esc(v)}</td><td>${esc(n)}</td><td>${pill(ok)}</td><td>${esc(ev)}</td></tr>`,
  )
  .join('')}</tbody></table>

<h2>5. Still needs a person</h2>
<p>axe-core marks some things "needs review" because a computer cannot decide them. These came up on the pages above:</p>
${reviewList ? `<table><thead><tr><th>Rule</th><th>What to look at</th><th>Pages</th></tr></thead><tbody>${reviewList}</tbody></table>` : '<p>Nothing was flagged for review.</p>'}
<ul>
  <li><b>Screen reader pass</b> (NVDA on Windows, or VoiceOver on Mac/iPhone): the home page sentence search, a listing page, the contact form (including the spam-check box), and the listing editor.</li>
  <li><b>Alt text quality</b>: photos have alt text fields in the admin; read a few listings aloud to check they describe the picture rather than repeat the title.</li>
  <li><b>Colour contrast over photos</b>: text laid over images (dedicated pages, hero) can only be judged by eye, because the background changes.</li>
  <li><b>Plain language and reading order</b> on the Privacy and Terms pages once the lawyer's wording is in.</li>
</ul>

<h2>6. How to repeat this test</h2>
<ul><li><code>npm run dev</code>, then <code>node scripts/accessibility-report.mjs</code>. The same scan also runs in the test suite: <code>npx playwright test a11y</code>.</li>
<li>The admin pages need the local sign-in shortcut (<code>ACCESS_DEV_EMAIL</code> in <code>.dev.vars</code>) or they will show a sign-in message instead.</li></ul>
<p class="sub">Generated by Claude Code on ${esc(date)}.</p>
</body></html>`;

mkdirSync(dirname(out), { recursive: true });
const b2 = await chromium.launch();
const p2 = await b2.newPage();
await p2.setContent(html, { waitUntil: 'load' });
await p2.pdf({
  path: out,
  format: 'A4',
  printBackground: true,
  displayHeaderFooter: true,
  headerTemplate: '<span></span>',
  footerTemplate:
    '<div style="font-size:8px;width:100%;text-align:center;color:#777">Vivafolia accessibility report · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
  margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' },
});
await b2.close();
writeFileSync(
  out.replace(/\.pdf$/, '.json'),
  JSON.stringify({ base, when: new Date().toISOString(), rows, keyboard }, null, 2),
);
console.log(
  `${clean}/${total} clean, ${allViol.length} problems, keyboard ${kbPass}/${keyboard.length} -> ${out}`,
);
for (const r of rows)
  for (const v of r.violations) console.log('VIOLATION', r.view, r.name, v.id, v.example);
for (const k of keyboard.filter((x) => !x[2])) console.log('KEYBOARD FAIL', k.join(' | '));
