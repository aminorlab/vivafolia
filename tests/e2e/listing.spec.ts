import { expect, test } from '@playwright/test';

// Against the local database loaded with seed/sample_data.sql.
test.describe('listing page', () => {
  test('a yearly festival shows its facts, quick answers and Every year', async ({ page }) => {
    const res = await page.goto('/japan/sapporo-snow-festival');
    expect(res?.status()).toBe(200);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Sapporo Snow Festival 2027' }),
    ).toBeVisible();
    await expect(page.getByText('✓ Dates confirmed')).toBeVisible();
    await expect(page.getByText(/From sapporo\.travel · checked 27 Nov 2026/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Quick answers' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Every year' })).toBeVisible();
    const official = page.getByRole('link', { name: 'Official site ↗' });
    await expect(official).toHaveAttribute('href', /^https:\/\//);
    await expect(page.getByRole('link', { name: 'Map ↗' })).toHaveAttribute(
      'href',
      /google\.com\/maps\/search/,
    );
    await expect(page.getByRole('link', { name: 'Suggest a correction' })).toBeVisible();
  });

  test('an edition address redirects to the permanent series address', async ({ page }) => {
    await page.goto('/japan/sapporo-snow-festival-2027');
    expect(new URL(page.url()).pathname).toBe('/japan/sapporo-snow-festival');
  });

  test('a country-wide listing has no map link and says so', async ({ page }) => {
    await page.goto('/singapore/chingay-parade');
    await expect(page.getByText('Across Singapore').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Map ↗' })).toHaveCount(0);
    await expect(page.getByText('Dates not announced yet').first()).toBeVisible();
  });

  test('times are local and say "next day" after midnight', async ({ page }) => {
    await page.goto('/singapore/great-christmas-eve-street-party');
    await expect(page.getByText('8 pm – 12:15 am (next day)').first()).toBeVisible();
    await expect(page.getByText('Shown in Singapore time (UTC+8)')).toBeVisible();
  });

  test('an event shows the festival it is during', async ({ page }) => {
    await page.goto('/singapore/great-christmas-eve-street-party');
    await expect(
      page.getByRole('link', { name: /During Christmas on A Great Street 2026/ }),
    ).toBeVisible();
  });

  test('a festival lists the events during it', async ({ page }) => {
    await page.goto('/singapore/singapore-art-week');
    await expect(page.getByRole('heading', { name: 'Events during this festival' })).toBeVisible();
    await expect(page.getByRole('link', { name: /ART SG/ })).toBeVisible();
  });

  test('typos, other countries and hidden countries are real 404s', async ({ request }) => {
    for (const path of [
      '/singapore/no-such-listing',
      '/japan/great-christmas-eve-street-party',
      '/taiwan/anything',
      '/nowhere/x',
    ]) {
      expect((await request.get(path)).status(), path).toBe(404);
    }
  });
});
