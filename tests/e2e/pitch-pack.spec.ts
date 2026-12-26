import { expect, test } from '@playwright/test';

// Against the local database with ACCESS_DEV_EMAIL set (see .dev.vars.example); skipped otherwise.
test.describe('Pitch pack (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('Insights leads to the pack, which shows the one page', async ({ page }) => {
    await page.goto('/admin/insights');
    await page.locator('[data-pitch]').click();
    await expect(page).toHaveURL(/\/admin\/pitch-pack/);
    await expect(page.getByRole('heading', { level: 1, name: 'Pitch pack' })).toBeVisible();
    const sheet = page.locator('[data-pitch]');
    await expect(sheet.getByRole('heading', { level: 1 })).toContainText(
      'Travellers use Vivafolia to plan their trip',
    );
    for (const k of ['first', 'abroad', 'lead', 'clicks'])
      await expect(page.locator(`[data-big="${k}"]`)).toBeVisible();
    await expect(page.locator('[data-coverage]')).toBeVisible();
    expect(await page.locator('main').innerText()).not.toMatch(/NaN|undefined|null/);
  });

  test('"Prepared for" and the destination appear on the page', async ({ page }) => {
    await page.goto('/admin/pitch-pack?form=1&preparedFor=Test+Board&country=jp&top=1');
    await expect(page.locator('.when')).toContainText('Prepared for Test Board');
    await expect(page.getByRole('heading', { level: 1 }).nth(1)).toContainText('trip to Japan');
  });

  test('Copy link makes a private page that anyone can open', async ({ page, request }) => {
    const res = await request.post('/api/admin/pitch-links', {
      data: { options: { country: null, preparedFor: 'E2E Board' } },
    });
    expect(res.status()).toBe(200);
    const { path, url } = await res.json();
    expect(url).toMatch(/\/p\/[A-Za-z0-9_-]{43}$/);
    const open = await page.goto(path);
    expect(open?.status()).toBe(200);
    expect(open!.headers()['x-robots-tag']).toContain('noindex');
    expect(open!.headers()['cache-control']).toContain('no-store');
    await expect(page.locator('.when')).toContainText('Prepared for E2E Board');
  });

  test('a wrong or invalid link is a 404 and the API needs sign-in options to be valid', async ({
    page,
    request,
  }) => {
    const res = await page.goto('/p/' + 'z'.repeat(43));
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'This link isn’t working' })).toBeVisible();
    const bad = await request.post('/api/admin/pitch-links', {
      data: { options: { range: '7' } },
    });
    expect(bad.status()).toBe(400);
  });
});
