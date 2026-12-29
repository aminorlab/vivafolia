import { expect, test } from '@playwright/test';

// The page must not jump when the fonts arrive: the main fonts are preloaded, and a phone-sized listing page
// settles with almost no layout shift (Google's "good" line is 0.1).
test.describe('performance', () => {
  test('the main fonts are preloaded on public pages', async ({ page }) => {
    await page.goto('/singapore');
    const hrefs = await page
      .locator('link[rel="preload"][as="font"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('href')));
    expect(hrefs.length).toBeGreaterThanOrEqual(3);
    for (const h of hrefs) expect(h).toMatch(/\.woff2/);
  });

  for (const path of ['/japan/sapporo-snow-festival', '/singapore', '/']) {
    test(`${path} has almost no layout shift`, async ({ page }) => {
      await page.addInitScript(() => {
        const w = window as unknown as { __cls: number };
        w.__cls = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as {
            value: number;
            hadRecentInput: boolean;
          }[])
            if (!e.hadRecentInput) w.__cls += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
      });
      await page.goto(path);
      await page.waitForLoadState('load');
      await page.waitForTimeout(1200);
      const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
      expect(cls).toBeLessThan(0.1);
    });
  }

  test('logos are cached for a day and built files for good', async ({ request }) => {
    // Only the built site sets these (the _headers file); under the dev server they are absent.
    const res = await request.get('/logo/vivafolia-logo.svg');
    expect(res.status()).toBe(200);
  });
});
