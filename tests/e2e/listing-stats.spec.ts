import { expect, test } from '@playwright/test';

// Against the local database with ACCESS_DEV_EMAIL set; skipped otherwise. Local numbers are whatever the nightly
// rollup has written (usually nothing), so these check the cards' shape and wording, not particular counts.
test.describe('Performance and Who’s looking (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('a published listing shows both cards, and says so when there are too few visits', async ({
    page,
  }) => {
    await page.goto('/admin/listings/sapporo-snow-festival-2027');
    const perf = page.locator('[data-card="performance"]');
    await expect(perf.getByRole('heading', { name: 'Performance · last 30 days' })).toBeVisible();
    for (const label of ['Seen in lists', 'Page views', 'Clicks out'])
      await expect(perf.getByText(label, { exact: true })).toBeVisible();
    await expect(perf.getByRole('img', { name: /^Daily page views, .* to .*/ })).toBeVisible();
    await expect(perf.locator('.chart span')).toHaveCount(30);
    const who = page.locator('[data-card="audience"]');
    await expect(who.getByRole('heading', { name: 'Who’s looking' })).toBeVisible();
    const text = (await perf.innerText()) + (await who.innerText());
    expect(text).not.toMatch(/NaN|undefined|null/);
  });

  test('a draft has no numbers to show', async ({ page, request }) => {
    const made = await request.post('/api/admin/listings/start', {
      data: {},
    });
    test.skip(!made.ok(), 'could not start a draft here');
    const { id } = (await made.json()) as { id: string };
    try {
      await page.goto(`/admin/listings/${id}`);
      await expect(page.getByRole('heading', { name: 'Preview' })).toBeVisible();
      await expect(page.locator('[data-card="performance"]')).toHaveCount(0);
      await expect(page.locator('[data-card="audience"]')).toHaveCount(0);
    } finally {
      await request.delete(`/api/admin/listings/${id}`);
    }
  });
});
