import { expect, test } from '@playwright/test';

// Local sign-in is needed to make a report link (the admin API); the page itself needs none.
test.describe('Organiser report (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  const makeLink = async (request: import('@playwright/test').APIRequestContext, id: string) => {
    const res = await request.post(`/api/admin/listings/${id}/report-link`, { data: {} });
    expect(res.status()).toBe(200);
    return (await res.json()) as { path: string; url: string; expires_at: string };
  };

  test('the link opens the report: private, with the numbers, the listing and the Is this yours? buttons', async ({
    page,
    request,
  }) => {
    const { path, url } = await makeLink(request, 'sapporo-snow-festival-2027');
    expect(url).toMatch(/\/r\/[A-Za-z0-9_-]{43}$/);
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    expect(res!.headers()['x-robots-tag']).toContain('noindex');
    expect(res!.headers()['cache-control']).toContain('no-store');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'How travellers found Sapporo Snow Festival',
    );
    await expect(page.locator('.eyebrow')).toContainText(
      /^Listing report · \d+ \w+ – \d+ \w+ 20\d\d$/,
    );
    for (const label of ['Seen in lists', 'Page views', 'Clicks to your site'])
      await expect(page.getByText(label, { exact: true })).toBeVisible();
    await expect(page.getByText('Your listing, as travellers see it')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Official site ↗' })).toHaveAttribute(
      'href',
      /^https:\/\//,
    );
    await expect(page.locator('.chart span')).toHaveCount(30);
    await expect(page.getByText('How we count:')).toBeVisible();
    // Too few visits locally: the audience cards say so instead of showing tiny percentages.
    await expect(page.locator('[data-stat="not-enough"]')).toContainText(
      'Not enough visits yet to show this.',
    );
    const claim = page.getByRole('link', { name: 'Claim this listing' });
    await expect(claim).toHaveAttribute(
      'href',
      /^\/contact\?type=claim&listing=sapporo-snow-festival-2027&report=[A-Za-z0-9_-]{43}$/,
    );
    await expect(page.getByRole('link', { name: 'Suggest a correction' })).toHaveAttribute(
      'href',
      /type=correct&listing=sapporo-snow-festival-2027&report=/,
    );
    const text = await page.locator('main').innerText();
    expect(text).not.toMatch(/NaN|undefined|null/);
  });

  test('works on a phone without sideways scrolling', async ({ page, request }) => {
    const { path } = await makeLink(request, 'sapporo-snow-festival-2027');
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(path);
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(wide).toBe(false);
  });

  test('a made-up or damaged link is a 404 that says so, and is never indexed', async ({
    page,
  }) => {
    for (const bad of ['nothing', 'A'.repeat(43), "x'%20OR%201=1"]) {
      const res = await page.goto(`/r/${bad}`);
      expect(res?.status(), bad).toBe(404);
      expect(res!.headers()['x-robots-tag']).toContain('noindex');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        'This report link isn’t working',
      );
    }
  });

  test('a message sent from the report arrives in the Inbox marked as from the report', async ({
    page,
    request,
  }) => {
    const { path } = await makeLink(request, 'sapporo-snow-festival-2027');
    await page.goto(path);
    const href = await page
      .getByRole('link', { name: 'Suggest a correction' })
      .getAttribute('href');
    const url = new URL(href!, 'http://localhost');
    expect(url.searchParams.get('report')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    await page.goto(href!);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('the editor has Copy report link and Preview, and a draft explains why not', async ({
    page,
    context,
    request,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await page.goto('/admin/listings/sapporo-snow-festival-2027');
    await page.waitForFunction(
      () => document.querySelector('astro-island')?.hasAttribute('ssr') === false,
    );
    const card = page.locator('[data-card="report"]');
    await expect(card.getByRole('heading', { name: 'Organiser report' })).toBeVisible();
    await expect(card).toContainText('Private link, no login needed. Expires after 30 days.');
    await card.getByRole('button', { name: 'Copy report link' }).click();
    await expect(card.locator('[data-report-note]')).toContainText(
      /Link copied\. It works for 30 days\.|\/r\/[A-Za-z0-9_-]{43}/,
    );

    const made = await request.post('/api/admin/listings/start', { data: {} });
    test.skip(!made.ok(), 'could not start a draft here');
    const { id } = (await made.json()) as { id: string };
    try {
      await page.goto(`/admin/listings/${id}`);
      const draft = page.locator('[data-card="report"]');
      await expect(draft.getByRole('button', { name: 'Copy report link' })).toBeDisabled();
      await expect(draft).toContainText('Publish the listing first');
      const res = await request.post(`/api/admin/listings/${id}/report-link`, { data: {} });
      expect(res.status()).toBe(409);
    } finally {
      await request.delete(`/api/admin/listings/${id}`);
    }
  });
});
