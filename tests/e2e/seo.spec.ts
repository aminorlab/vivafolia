import { expect, test } from '@playwright/test';

// Against the local database loaded with seed/sample_data.sql.
async function jsonLd(page: import('@playwright/test').Page) {
  const scripts = await page.locator('script[type="application/ld+json"]').allTextContents();
  return scripts.map((s) => JSON.parse(s));
}

test.describe('search metadata', () => {
  test('a confirmed listing has a title, description, canonical and Event data', async ({
    page,
  }) => {
    await page.goto('/japan/sapporo-snow-festival');
    await expect(page).toHaveTitle('Sapporo Snow Festival 2027: dates, times & map · Vivafolia');
    const description = await page.locator('meta[name="description"]').getAttribute('content');
    expect(description).toContain('Sapporo Snow Festival 2027 runs 4–11 February 2027');
    expect(description!.length).toBeLessThanOrEqual(160);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://vivafolia.com/japan/sapporo-snow-festival',
    );
    const data = await jsonLd(page);
    expect(data.map((d) => d['@type'])).toEqual(['Festival', 'BreadcrumbList', 'FAQPage']);
    expect(data[0]).toMatchObject({
      '@type': 'Festival',
      startDate: '2027-02-04',
      endDate: '2027-02-11',
    });
    // The questions in the markup are the Quick answers people can read on the page.
    for (const q of data[2].mainEntity as { name: string }[])
      await expect(page.getByRole('heading', { name: q.name })).toBeVisible();
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
      'content',
      'Sapporo Snow Festival 2027: dates, times & map · Vivafolia',
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      'content',
      'summary_large_image',
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      'content',
      /^https:\/\/vivafolia\.com\/(img\/|og\/default\.png)/,
    );
  });

  test('expected and unannounced dates get NO Event data but keep a canonical', async ({
    page,
  }) => {
    for (const path of ['/singapore/chingay-parade', '/thailand/chiang-mai-flower-festival']) {
      await page.goto(path);
      const types = (await jsonLd(page)).map((d) => d['@type']);
      expect(types, path).not.toContain('Festival');
      expect(types, path).not.toContain('Event');
      await expect(page.locator('link[rel="canonical"]'), path).toHaveAttribute(
        'href',
        `https://vivafolia.com${path}`,
      );
    }
  });

  test('the title is honest when there are no dates', async ({ page }) => {
    await page.goto('/singapore/chingay-parade');
    await expect(page).toHaveTitle(/Chingay Parade 2027: usual dates/);
  });
});
