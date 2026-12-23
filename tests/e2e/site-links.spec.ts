import { expect, test } from '@playwright/test';

// Every link in the header and the footer, on every kind of public page (BRIEF §9, S6): each one goes where the
// boards say, and each page it goes to exists. /contact is built in Sprint 7; until then it is the one link that
// is allowed to show the friendly 404. Delete it from PENDING when that sprint lands.
const PENDING = ['/contact'];

const HEADER = [
  ['Categories', '/#categories'],
  ['About', '/about'],
  ['For organisers', '/list-your-event'],
  ['Suggest an event', '/contact?type=suggest'],
] as const;
const FOOTER = [
  ['About', '/about'],
  ['List your event', '/list-your-event'],
  ['Contact', '/contact'],
  ['Privacy', '/privacy'],
  ['Terms', '/terms'],
] as const;

const PAGES = ['/', '/singapore', '/about', '/privacy', '/terms', '/list-your-event', '/taiwan'];

test.describe('header and footer links', () => {
  for (const path of PAGES) {
    test(`${path}: every link is wired, and the pages they go to exist`, async ({
      page,
      request,
    }) => {
      await page.goto(path);
      const hrefs = (nav: string, name: string) =>
        page
          .locator(`${nav} a`)
          .evaluateAll(
            (as, n) =>
              as
                .filter((a) => (a.textContent ?? '').trim() === n)
                .map((a) => a.getAttribute('href')),
            name,
          );
      for (const [name, href] of HEADER) {
        // The header lists each link twice: in the bar, and in the phone Menu.
        const found = await hrefs('header nav', name);
        expect(found.length, `header: ${name}`).toBeGreaterThan(0);
        for (const h of found) expect(h, `header: ${name}`).toBe(href);
      }
      for (const [name, href] of FOOTER) {
        expect(await hrefs('footer nav', name), `footer: ${name}`).toEqual([href]);
      }
      await expect(page.locator('header a.logo')).toHaveAttribute('href', '/');

      const targets = new Set(
        [...HEADER, ...FOOTER].map(([, h]) => h.split('#')[0]!.split('?')[0]!),
      );
      for (const t of targets) {
        const status = (await request.get(t || '/')).status();
        if (PENDING.includes(t)) continue;
        expect(status, t).toBe(200);
      }
    });
  }

  test('the Categories link opens the home page with the categories panel', async ({ page }) => {
    await page.goto('/about');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator('header nav .links a', { hasText: 'Categories' }).click();
    await expect(page).toHaveURL(/\/#categories$/);
    await page.waitForSelector('astro-island:not([ssr])');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('on a phone, the Menu holds the same links', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/about');
    await page
      .getByRole('button', { name: 'Menu' })
      .or(page.locator('summary[aria-label="Menu"]'))
      .click();
    for (const [name, href] of HEADER) {
      await expect(
        page.locator('.menu-panel').getByRole('link', { name, exact: true }),
      ).toHaveAttribute('href', href);
    }
  });
});

test.describe('less motion', () => {
  test('the page glides only when the visitor has not asked for less motion', async ({ page }) => {
    const glide = () =>
      page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/about');
    expect(await glide()).toBe('smooth');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await glide()).toBe('auto');
  });

  test('every animation and transition is over at once on every kind of page', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const path of ['/', '/singapore', '/list-your-event', '/taiwan']) {
      await page.goto(path);
      const slow = await page.evaluate(() =>
        [...document.querySelectorAll('*')]
          .filter((e) => {
            const s = getComputedStyle(e);
            const secs = (v: string) => Math.max(...v.split(',').map((x) => parseFloat(x) || 0));
            return secs(s.animationDuration) > 0.001 || secs(s.transitionDuration) > 0.001;
          })
          .map((e) => e.tagName + '.' + e.className)
          .slice(0, 5),
      );
      expect(slow, path).toEqual([]);
    }
  });
});
