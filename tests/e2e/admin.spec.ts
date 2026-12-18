import { expect, test } from '@playwright/test';

// These run with ACCESS_DEV_EMAIL in .dev.vars (see .dev.vars.example), which makes the local admin treat you as
// signed in. The real checks (401, 403, wrong audience, expired) are unit tests in tests/unit/admin-access.test.ts.
test.describe('Admin shell (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('/api/admin/me says who is signed in, and is never cached or indexed', async ({
    request,
  }) => {
    const res = await request.get('/api/admin/me');
    expect(await res.json()).toEqual({ email: 'hello@vivafolia.com', role: 'owner' });
    expect(res.headers()['cache-control']).toBe('no-store');
    expect(res.headers()['x-robots-tag']).toBe('noindex');
  });

  test('/admin shows the shell with the signed-in email and a sign-out link', async ({ page }) => {
    const res = await page.goto('/admin');
    expect(res!.headers()['cache-control']).toBe('no-store');
    expect(res!.headers()['x-robots-tag']).toBe('noindex');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('hello@vivafolia.com');
    const side = page.getByRole('complementary');
    await expect(side).toContainText('owner');
    await expect(side.getByRole('link', { name: 'Sign out' })).toHaveAttribute(
      'href',
      '/cdn-cgi/access/logout',
    );
    await expect(
      page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Home' }),
    ).toHaveAttribute('aria-current', 'page');
  });

  test('the admin works on a tablet without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/admin');
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(wide).toBe(false);
  });

  test('the public site is untouched', async ({ page }) => {
    const res = await page.goto('/');
    expect(res!.headers()['x-robots-tag']).toBeUndefined();
    await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(0);
  });
});
