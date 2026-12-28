import { expect, test } from '@playwright/test';

// Against the local database with ACCESS_DEV_EMAIL set (see .dev.vars.example); skipped otherwise.
test.describe('Audit log (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('a listing edit shows up with its changes, Undo puts it back, and the CSV downloads', async ({
    page,
    request,
  }, info) => {
    const id = info.project.name.startsWith('phone') ? 'sample-007' : 'sample-006';
    const api = `/api/admin/listings/${id}`;
    const before = await (await request.get(api)).json();
    const cost = before.input?.cost_text ?? before.cost_text ?? '';
    const marker = `E2E cost ${Date.now()}`;
    const put = await request.put(api, { data: { cost_text: marker } });
    expect(put.status()).toBe(200);

    await page.goto(`/admin/audit-log?q=${id}&period=7`);
    await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
    const row = page.locator('tr[data-entry]').first();
    await expect(row).toContainText('Updated');
    await row.getByText('Show changes').click();
    await expect(row).toContainText(marker);

    // the type chips keep the search
    await page.getByLabel('Type').getByRole('link', { name: 'Countries' }).click();
    await expect(page.locator('[data-empty]')).toBeVisible();
    await page.goBack();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-csv]').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^vivafolia-audit-log-.*\.csv$/);

    await page.locator('tr[data-entry]').first().getByText('Show changes').click();
    await page.getByRole('button', { name: 'Undo this change' }).first().click();
    await expect(page.locator('tr[data-entry]').first()).toContainText('Undid a change');
    const after = await (await request.get(api)).json();
    expect(after.input?.cost_text ?? after.cost_text ?? '').toBe(cost);
  });
});
