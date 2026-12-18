import { expect, test } from '@playwright/test';

// These run with ACCESS_DEV_EMAIL in .dev.vars (see .dev.vars.example), which makes the local admin treat you as
// signed in. The real checks (401, 403, wrong audience, expired) are unit tests in tests/unit/admin-access.test.ts.
test.describe('Admin shell (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('/api/admin/me says who is signed in, and is never cached or indexed', async ({
    request,
  }) => {
    const res = await request.get('/api/admin/me');
    expect(await res.json()).toEqual({ email: 'hello@vivafolia.com', role: 'owner' });
    expect(res.headers()['cache-control']).toBe('no-store');
    expect(res.headers()['x-robots-tag']).toBe('noindex');
  });

  test('/admin shows the shell with the signed-in email and a sign-out link', async ({ page }) => {
    const res = await page.goto('/admin');
    expect(res!.headers()['cache-control']).toBe('no-store');
    expect(res!.headers()['x-robots-tag']).toBe('noindex');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('hello@vivafolia.com');
    const side = page.getByRole('navigation', { name: 'Admin' });
    await expect(side).toContainText('owner');
    await expect(side.getByRole('link', { name: 'Sign out' })).toHaveAttribute(
      'href',
      '/cdn-cgi/access/logout',
    );
    await expect(
      page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Dashboard' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  test('the admin works on a tablet without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/admin');
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(wide).toBe(false);
  });

  test('the public site is untouched', async ({ page }) => {
    const res = await page.goto('/');
    expect(res!.headers()['x-robots-tag']).toBeUndefined();
    await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(0);
  });
});

test.describe('Admin listings table (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('lists listings with paging, and never caches or indexes the page', async ({ page }) => {
    const res = await page.goto('/admin/listings');
    expect(res!.headers()['cache-control']).toBe('no-store');
    await expect(page.getByRole('heading', { level: 1, name: 'Listings' })).toBeVisible();
    const rows = page.locator('tbody tr');
    expect(await rows.count()).toBeLessThanOrEqual(15);
    await expect(page.getByText(/Showing 1–\d+ of \d+/)).toBeVisible();
  });

  test('the Events sidebar item and the Events switch show the same events', async ({ page }) => {
    await page.goto('/admin/listings');
    const nav = page.getByRole('navigation', { name: 'Admin' });
    await nav.getByRole('link', { name: /^Events/ }).click();
    await expect(page).toHaveURL(/kind=event/);
    await expect(nav.getByRole('link', { name: /^Events/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const tab = page.getByRole('tab', { name: /^Events/ });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    const n = ((await tab.textContent()) ?? '').match(/[0-9]+/)![0];
    await expect(page.getByText(`${n} listings · sorted by start date`)).toBeVisible();
  });

  test('picking a status or searching narrows the table, and Clear resets it', async ({ page }) => {
    await page.goto('/admin/listings');
    await page.getByLabel('Status').selectOption('published');
    await expect(page).toHaveURL(/status=published/);
    const states = await page.locator('tbody .status').allTextContents();
    expect(states.length).toBeGreaterThan(0);
    expect(new Set(states.map((s) => s.trim()))).toEqual(new Set(['Published']));
    await page.getByRole('searchbox', { name: 'Search' }).fill('zzzz-nothing');
    await page.getByRole('searchbox', { name: 'Search' }).press('Enter');
    await expect(page.getByText('No listings match these filters.')).toBeVisible();
    await page.getByRole('link', { name: 'Clear' }).click();
    await expect(page).toHaveURL(/\/admin\/listings$/);
  });

  test('works on a tablet without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/admin/listings');
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(wide).toBe(false);
  });
});
