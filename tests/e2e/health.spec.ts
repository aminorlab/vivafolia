import { expect, test } from '@playwright/test';

test('/health lists live countries from D1 and shows the footer', async ({ page }) => {
  await page.goto('/health');
  await expect(page.getByRole('heading', { name: 'Health' })).toBeVisible();
  await expect(page.getByText('Singapore')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Footer' })).toBeVisible();
});
