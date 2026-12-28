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

  test('Inbox, reports, email sender and Search Console show; a saved reply can be edited and put back', async ({
    page,
  }, info) => {
    const phone = info.project.name.startsWith('phone');
    const id = phone ? 'unchanged' : 'fixed'; // different replies, so the two runs never collide
    await page.goto('/admin/settings');
    await page.waitForFunction(() => !document.querySelector('astro-island[ssr]'));
    for (const h of [
      'Inbox and replies',
      'Organiser reports',
      'Email sender',
      'Google Search Console',
    ])
      await expect(page.getByRole('heading', { name: h, level: 2 })).toBeVisible();
    await expect(page.locator('[data-s="removal_reply_working_days"]')).toBeVisible();
    await expect(page.locator('[data-s="report_link_days"]')).toBeVisible();
    await expect(page.locator('[data-monthly]')).toBeDisabled();
    await expect(page.locator('[data-email-address]')).toHaveValue(/@/);
    await expect(page.locator('[data-dns]')).toContainText('SPF');
    await expect(page.locator('[data-connect]')).toBeDisabled();

    await expect(page.locator('[data-reply]').first()).toBeVisible();
    await page.locator(`[data-edit="${id}"]`).click();
    const body = page.locator('[data-reply-body]');
    const original = await body.inputValue();
    try {
      await body.fill(original + ' P.S. checked by the e2e test');
      await page.locator('[data-reply-save]').click();
      await expect(page.locator('[data-reply-saved]')).toBeVisible();
      await expect(page.locator(`[data-reply="${id}"]`, { hasText: 'edited' })).toHaveCount(1);
    } finally {
      await page.locator(`[data-edit="${id}"]`).click();
      await page.getByRole('button', { name: 'Back to the original' }).click();
      await expect(page.locator(`[data-reply="${id}"]`, { hasText: 'edited' })).toHaveCount(0);
    }
  });
});
