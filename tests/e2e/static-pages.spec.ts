import { expect, test } from '@playwright/test';

// About, Privacy and Terms are built ahead of time (BRIEF §4), so they need no database.
test.describe('About', () => {
  test("is in Angie's voice, with the six places and the ways to get in touch", async ({
    page,
  }) => {
    const res = await page.goto('/about');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: "Hi, I'm Angie." })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2 })).toHaveText([
      'How I put it together',
      "Where I've started",
      'Is one of these yours?',
    ]);
    for (const name of ['Singapore', 'Malaysia', 'Thailand', 'Japan', 'South Korea', 'Taiwan']) {
      await expect(page.getByRole('link', { name, exact: true }).last()).toBeVisible();
    }
    await expect(page.getByText('I reply within 2 working days.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'hello@vivafolia.com' })).toHaveAttribute(
      'href',
      'mailto:hello@vivafolia.com',
    );
    await expect(page.getByRole('link', { name: 'Privacy Policy ›' })).toHaveAttribute(
      'href',
      '/privacy',
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://vivafolia.com/about',
    );
    // Her photo is src/assets/angie.webp.
    await expect(page.getByRole('img', { name: 'Angie', exact: true })).toBeVisible();
  });
});

for (const [path, h1, crumb, sections] of [
  ['/privacy', 'Privacy Policy', 'Privacy Policy', 10],
  ['/terms', 'Terms of use', 'Terms', 9],
] as const) {
  test.describe(h1, () => {
    test('has one contents entry per section and the date', async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(crumb);
      await expect(page.getByText('Last updated 30 December 2026')).toBeVisible();
      const toc = page.getByRole('navigation', { name: 'On this page' }).getByRole('link');
      await expect(toc).toHaveCount(sections);
      // Every contents link goes to a real section.
      for (const href of await toc.evaluateAll((as) => as.map((a) => a.getAttribute('href')!))) {
        await expect(page.locator(`article section${href}`)).toHaveCount(1);
      }
      await expect(page.getByRole('link', { name: 'hello@vivafolia.com' }).last()).toBeVisible();
    });

    // Everything is confirmed, so there is no draft note, no highlighted wording and no "short version" box.
    test('has no draft note and no highlighted wording', async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('note')).toHaveCount(0);
      await expect(page.getByText('Draft for review')).toHaveCount(0);
      await expect(page.getByText('The short version')).toHaveCount(0);
      await expect(page.locator('article .tbc')).toHaveCount(0);
    });

    test('has no sideways scroll on a phone, and the contents list sits above the text', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 800 });
      await page.goto(path);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
        ),
      ).toBe(false);
      const toc = await page.getByRole('navigation', { name: 'On this page' }).boundingBox();
      const article = await page.locator('article').boundingBox();
      expect(toc!.y).toBeLessThan(article!.y);
    });
  });
}

test('the footer links go to pages that exist', async ({ page }) => {
  await page.goto('/privacy');
  for (const [name, href] of [
    ['About', '/about'],
    ['Privacy', '/privacy'],
    ['Terms', '/terms'],
  ] as const) {
    const link = page.getByRole('navigation', { name: 'Footer' }).getByRole('link', { name });
    await expect(link).toHaveAttribute('href', href);
    expect((await page.request.get(href)).status()).toBe(200);
  }
});
