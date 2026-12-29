// Makes the picture a shared link shows when the page has no photo of its own: public/og/default.png (1200 x 630).
// Run it again only if the logo or the tagline changes:  node scripts/make-og-image.mjs
import { chromium } from '@playwright/test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const font = (pkg, file) =>
  pathToFileURL(resolve(`node_modules/@fontsource/${pkg}/files/${file}`)).href;
const logo = readFileSync('public/logo/vivafolia-logo.svg', 'utf8');
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: 'Bricolage Grotesque'; font-weight: 700; src: url('${font('bricolage-grotesque', 'bricolage-grotesque-latin-700-normal.woff2')}'); }
@font-face { font-family: 'Manrope'; font-weight: 500; src: url('${font('manrope', 'manrope-latin-500-normal.woff2')}'); }
html, body { margin: 0; }
body { width: 1200px; height: 630px; background: #f8ebdd; position: relative; overflow: hidden; font-family: 'Manrope', sans-serif; color: #244b50; }
.logo { position: absolute; left: 80px; top: 78px; width: 300px; }
.logo svg { width: 100%; height: auto; display: block; }
h1 { position: absolute; left: 80px; top: 210px; margin: 0; width: 760px; font-family: 'Bricolage Grotesque', sans-serif; font-weight: 700; font-size: 84px; line-height: 1.04; letter-spacing: -0.03em; }
p { position: absolute; left: 80px; bottom: 76px; margin: 0; font-size: 30px; font-weight: 500; color: #286c70; }
.dot { position: absolute; border-radius: 50%; }
.a { width: 420px; height: 420px; right: -90px; top: -70px; background: #d95d45; }
.b { width: 260px; height: 260px; right: 150px; bottom: -80px; background: #286c70; }
.c { width: 150px; height: 150px; right: 40px; bottom: 120px; background: #e98243; }
</style></head><body>
<div class="dot a"></div><div class="dot b"></div><div class="dot c"></div>
<div class="logo">${logo}</div>
<h1>Festivals &amp; events wherever you’re travelling</h1>
<p>Dates, places, maps and official links</p>
</body></html>`;
const dir = mkdtempSync(join(tmpdir(), 'vf-og-'));
const file = join(dir, 'og.html');
writeFileSync(file, html);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(pathToFileURL(file).href);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({
  path: 'public/og/default.png',
  clip: { x: 0, y: 0, width: 1200, height: 630 },
});
await browser.close();
console.log('written public/og/default.png');
