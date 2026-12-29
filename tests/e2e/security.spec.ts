import { expect, test } from '@playwright/test';

test.describe('security', () => {
  test('public pages and the API carry the security headers', async ({ request }) => {
    for (const path of ['/', '/singapore', '/about', '/api/listings', '/robots.txt']) {
      const res = await request.get(path);
      const h = res.headers();
      expect(h['x-content-type-options'], path).toBe('nosniff');
      expect(h['x-frame-options'], path).toBe('DENY');
      expect(h['referrer-policy'], path).toBe('strict-origin-when-cross-origin');
      expect(h['permissions-policy'], path).toContain('camera=()');
    }
  });

  test('a 404 carries them too', async ({ request }) => {
    const res = await request.get('/not-a-real-page');
    expect(res.status()).toBe(404);
    expect(res.headers()['x-frame-options']).toBe('DENY');
  });

  test('admin addresses written with percent-codes are still locked and never cached', async ({
    request,
  }) => {
    for (const path of ['/admin', '/%61dmin', '/api/%61dmin/me']) {
      const res = await request.get(path);
      expect(res.headers()['cache-control'], path).toBe('no-store');
      expect(res.headers()['x-robots-tag'], path).toBe('noindex');
    }
  });

  test('another site cannot make a change in the admin', async ({ request }) => {
    const res = await request.post('/api/admin/pitch-links', {
      data: {},
      headers: { origin: 'https://evil.example', 'content-type': 'application/json' },
    });
    expect([401, 403]).toContain(res.status());
  });
});
