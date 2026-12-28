import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Automatic accessibility scan (colour contrast, labels, names, landmarks, ARIA) of the
// public pages and, when ACCESS_DEV_EMAIL is set, the admin screens.
const PUBLIC = [
  '/',
  '/singapore',
  '/japan/sapporo-snow-festival',
  '/singapore/chingay-parade',
  '/about',
  '/contact',
  '/list-your-event',
  '/privacy',
  '/terms',
  '/taiwan',
  '/indonesia',
];
const ADMIN = [
  '/admin',
  '/admin/listings',
  '/admin/countries',
  '/admin/inbox',
  '/admin/insights',
  '/admin/pitch-pack',
  '/admin/import',
  '/admin/audit-log',
  '/admin/settings',
];

async function scan(page: import('@playwright/test').Page) {
  await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  return r.violations.map((v) => `${v.id}: ${v.nodes.length}x ${v.nodes[0].target.join(' ')}`);
}

test.describe('accessibility scan', () => {
  for (const path of PUBLIC) {
    test(`public ${path}`, async ({ page }) => {
      await page.goto(path);
      expect(await scan(page)).toEqual([]);
    });
  }
  for (const path of ADMIN) {
    test(`admin ${path}`, async ({ page, request }) => {
      const me = await request.get('/api/admin/me');
      test.skip(me.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
      await page.goto(path);
      expect(await scan(page)).toEqual([]);
    });
  }
});

test.describe('keyboard', () => {
  test('the skip link is the first stop and jumps to the main content', async ({ page }) => {
    await page.goto('/singapore');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);
  });

  test('a sentence word opens and closes from the keyboard', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
    const word = page.locator('[aria-controls="panel-what"]');
    await word.focus();
    await page.keyboard.press('Enter');
    await expect(word).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(word).toHaveAttribute('aria-expanded', 'false');
  });

  test('every focused control on the home page shows a visible ring', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return 'none';
        const s = getComputedStyle(el);
        const wrap = el.closest('.search, .pick');
        return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0
          ? 'ok'
          : wrap
            ? 'ok'
            : `${el.tagName}.${el.className}`;
      });
      expect(ring).toBe('ok');
    }
  });
});
