import { expect, test } from '@playwright/test';

// The round "Back to top" button fades in only on a page longer than two screens, and only after scrolling
// down a screen. It is hidden from sight and the keyboard until then.
test.describe('back to top', () => {
  test('appears on a long page after scrolling, and takes you to the top', async ({ page }) => {
    await page.goto('/singapore');
    const button = page.getByRole('button', { name: 'Back to top' });
    await expect(button).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, window.innerHeight * 1.5));
    await expect(button).toHaveClass(/show/);
    await button.click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(button).toBeHidden();
  });

  test('never appears on a page that is shorter than two screens', async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 4000 });
    await page.goto('/privacy');
    await page.evaluate(() => window.scrollTo(0, 5000));
    await page.waitForTimeout(400);
    await expect(page.getByRole('button', { name: 'Back to top' })).toBeHidden();
  });
});
