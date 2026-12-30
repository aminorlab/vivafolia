import { expect, test } from '@playwright/test';

// List your event is built ahead of time (BRIEF §4): no database, one small script for the "I'd use this" picks.
test.describe('List your event', () => {
  test('has every section, in order, and the right buttons', async ({ page }) => {
    const res = await page.goto('/list-your-event');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Your event.');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Their next trip.');
    await expect(page.getByRole('heading', { level: 2 })).toContainText([
      'Three steps.',
      'Wherever they look',
      'In the works.',
      "See who's coming.",
      'Ready when you are.',
    ]);
    await expect(page.getByRole('link', { name: 'Suggest your event' }).first()).toHaveAttribute(
      'href',
      '/contact?type=suggest&own=yes',
    );
    await expect(page.getByRole('link', { name: 'Claim a listing' })).toHaveAttribute(
      'href',
      '/contact?type=claim',
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://vivafolia.com/list-your-event',
    );
    // The header marks the page it is on, and /list-your-event#works is where the early-access emails point.
    await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]').first()).toHaveText(
      'For organisers',
    );
    await expect(page.locator('#works')).toHaveCount(1);
  });

  test('"I\'d use this" picks are counted, shown, and carried into early access', async ({
    page,
  }) => {
    await page.goto('/list-your-event');
    const early = page.getByRole('link', { name: /Get early access/ });
    await expect(early).toHaveAttribute('href', '/contact?type=early');
    await expect(page.getByText("Pick what you'd use, then get early access.")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Count me in' })).toHaveCount(0);

    await page.locator('button[data-want="self"]:visible').click();
    await expect(page.getByText('You picked List it yourself.')).toBeVisible();
    await expect(early).toHaveAttribute('href', '/contact?type=early&want=self');

    await page.locator('button[data-want="green"]:visible').click();
    await expect(page.getByText('2 picked: List it yourself, Sustainability.')).toBeVisible();
    await expect(early).toHaveAttribute('href', '/contact?type=early&want=self,green');
    await expect(page.getByRole('button', { name: 'Count me in' })).toHaveCount(2);

    // Tapping again takes it back.
    await page.locator('button[data-want="self"]:visible').click();
    await expect(early).toHaveAttribute('href', '/contact?type=early&want=green');
  });

  test('the moving pictures stop when the visitor asks for less motion', async ({ page }) => {
    const animated = () =>
      page.evaluate(
        () =>
          [...document.querySelectorAll('.lye *')].filter(
            (e) => getComputedStyle(e).animationName !== 'none',
          ).length,
      );
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/list-your-event');
    expect(await animated()).toBeGreaterThan(10);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await animated()).toBe(0);
  });

  test('is one column with no sideways scroll on a phone, and hides the floating chips', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/list-your-event');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);
    await expect(page.getByText('Details confirmed by the organiser')).toBeHidden();
    const cards = page.locator('.vf-steps > *');
    const first = await cards.nth(0).boundingBox();
    const second = await cards.nth(1).boundingBox();
    expect(second!.y).toBeGreaterThan(first!.y);
  });
});
