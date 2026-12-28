import { expect, test } from '@playwright/test';

// Against the local database with ACCESS_DEV_EMAIL set (an owner); skipped otherwise.
test.describe('Settings (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/settings');
    test.skip(res.status() !== 200, 'Needs ACCESS_DEV_EMAIL set to an owner in .dev.vars');
  });

  test('change a number, see it in the Audit log, then put it back; invite and remove someone', async ({
    page,
    request,
  }, info) => {
    const phone = info.project.name.startsWith('phone');
    // desktop and phone change different numbers, so the two runs never write over each other
    const key = phone ? 'recheck_soon_every' : 'publish_source_max_days';
    await page.goto('/admin/settings');
    await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    for (const h of ['Team', 'Categories', 'Re-check rules', 'Publishing'])
      await expect(page.getByRole('heading', { name: h, level: 2 })).toBeVisible();
    await expect(page.locator('[data-category]')).toHaveCount(8);

    const input = page.locator(`[data-s="${key}"]`);
    const original = await input.inputValue();
    const changed = String(Number(original) === 11 ? 12 : 11);
    await expect(page.locator('[data-save]')).toBeDisabled();
    await input.fill(changed);
    await page.locator('[data-save]').click();
    await expect(page.locator('[data-saved]')).toBeVisible();
    try {
      await page.reload();
      await expect(page.locator(`[data-s="${key}"]`)).toHaveValue(changed);

      await page.goto('/admin/audit-log?type=settings&period=7');
      await expect(
        page
          .locator('tr[data-entry]', { hasText: phone ? 'Re-check rules' : 'Publishing' })
          .first(),
      ).toBeVisible();

      // a number out of range is refused with a message
      const bad = await request.put('/api/admin/settings', {
        data: { values: { recheck_source_days: 0 } },
      });
      expect(bad.status()).toBe(422);

      // team: invite, see, remove
      const email = `e2e-${phone ? 'phone' : 'desktop'}-${Date.now()}@example.com`;
      await page.goto('/admin/settings');
      await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
      await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
      await page.locator('[data-invite-email]').fill(email);
      await page.locator('[data-invite]').click();
      const row = page.locator('[data-member]', { hasText: email });
      await expect(row).toBeVisible();
      page.once('dialog', (d) => d.accept());
      await row.getByRole('button', { name: 'Remove' }).click();
      await expect(row).toHaveCount(0);
    } finally {
      const r = await request.put('/api/admin/settings', {
        data: { values: { [key]: Number(original) } },
      });
      expect(r.status()).toBe(200);
    }
  });
});
