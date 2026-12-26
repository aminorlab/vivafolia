import { expect, test } from '@playwright/test';

// Against the local database with ACCESS_DEV_EMAIL set (see .dev.vars.example); skipped otherwise.
// Desktop and phone each use their own sample listing so the two runs don't write over each other.
test.describe('Dedicated page editor (local sign-in)', () => {
  test.beforeEach(async ({ request }, info) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
    // start every run from an empty draft page, so the test can be run again and again
    const id = info.project.name.startsWith('phone')
      ? 'sample-001'
      : 'great-christmas-eve-street-party';
    await request.post(`/api/admin/listings/${id}/dedicated`, { data: { action: 'create' } });
    await request.put(`/api/admin/listings/${id}/dedicated`, {
      data: { style: 'feature', seo_title: '', seo_description: '', reviewed: false, sections: [] },
    });
  });

  test('make one, write a block, tick "read", publish, then go back to the automatic page', async ({
    page,
    request,
  }, info) => {
    const id = info.project.name.startsWith('phone')
      ? 'sample-001'
      : 'great-christmas-eve-street-party';
    await request.post(`/api/admin/listings/${id}/checked`, { data: {} }); // a source checked today

    await page.goto(`/admin/listings/${id}`);
    await page.waitForFunction(() =>
      [...document.querySelectorAll('astro-island')].every((i) => !i.hasAttribute('ssr')),
    );
    await expect(page.locator('[data-card="page"] [data-page-kind]')).toHaveText('Automatic page');
    await page.locator('[data-dedicated]').click();
    await expect(page).toHaveURL(new RegExp(`/admin/listings/${id}/dedicated$`));
    await page.waitForFunction(() =>
      [...document.querySelectorAll('astro-island')].every((i) => !i.hasAttribute('ssr')),
    );

    // write a Text block
    await page.locator('[data-add="intro"]').click();
    await page
      .locator('[data-block="intro"] textarea')
      .first()
      .fill('Written for the e2e test, in my own words.');
    await expect(page.locator('[data-note]')).toHaveText('Saved');

    // not ready until the whole page has been read
    await expect(page.locator('[data-action="publish"]')).toBeDisabled();
    await page.getByLabel('I’ve read the whole page').check();
    await expect(page.locator('[data-note]')).toHaveText('Saved');
    await expect(page.locator('[data-card="checklist"] li.ok')).toHaveCount(4);
    await expect(page.locator('[data-action="publish"]')).toBeEnabled();

    // search text, with the preview following
    await page.locator('input[name="seo_title"]').fill('A test title');
    await expect(page.locator('[data-serp] .t')).toHaveText('A test title');
    await expect(page.locator('[data-note]')).toHaveText('Saved');
    // changing the page means reading it again
    await expect(page.getByLabel('I’ve read the whole page')).not.toBeChecked();
    await page.getByLabel('I’ve read the whole page').check();
    await expect(page.locator('[data-note]')).toHaveText('Saved');

    await page.locator('[data-action="publish"]').click();
    await expect(page.locator('[data-status]')).toHaveText('Published');
    await page.locator('[data-action="unpublish"]').click();
    await expect(page.locator('[data-status]')).toHaveText('Draft');

    // it all survived a reload
    await page.reload();
    await expect(page.locator('[data-block="intro"]')).toHaveCount(1);
    await expect(page.locator('input[name="seo_title"]')).toHaveValue('A test title');
  });

  test('blocks reorder and hide, and the API refuses a page that is not valid', async ({
    page,
    request,
  }, info) => {
    const id = info.project.name.startsWith('phone')
      ? 'sample-001'
      : 'great-christmas-eve-street-party';
    await request.post(`/api/admin/listings/${id}/dedicated`, { data: { action: 'create' } });
    const bad = await request.put(`/api/admin/listings/${id}/dedicated`, {
      data: {
        style: 'feature',
        seo_title: 'x'.repeat(61),
        seo_description: '',
        reviewed: false,
        sections: [],
      },
    });
    expect(bad.status()).toBe(400);

    await page.goto(`/admin/listings/${id}/dedicated`);
    await page.waitForFunction(() =>
      [...document.querySelectorAll('astro-island')].every((i) => !i.hasAttribute('ssr')),
    );
    for (const k of ['stats', 'plan']) await page.locator(`[data-add="${k}"]`).click();
    const order = () =>
      page
        .locator('li[data-block]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-block')));
    const before = await order();
    const last = before.length - 1;
    await page.locator('li[data-block]').nth(last).getByRole('button', { name: 'Move up' }).click();
    const after = await order();
    expect(after[last - 1]).toBe(before[last]);
    await page
      .locator('li[data-block]')
      .nth(last)
      .getByLabel(/Shown|Hidden/)
      .uncheck();
    await expect(page.locator('li[data-block].hidden')).toHaveCount(1);
    await expect(page.locator('[data-note]')).toHaveText('Saved');
  });
});
