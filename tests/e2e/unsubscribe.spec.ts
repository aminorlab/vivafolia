import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';

// The same signing as src/lib/email/unsubscribe.ts, with the local secret from .dev.vars.example.
const SECRET = 'local-only-not-a-secret';
const token = (id: number) =>
  `${id}.${createHmac('sha256', SECRET).update(`unsubscribe:${id}`).digest('hex').slice(0, 32)}`;

test.describe('Unsubscribe', () => {
  test('a link that was not made by the site says so, and nothing changes', async ({ page }) => {
    const res = await page.goto('/unsubscribe?t=12.00000000000000000000000000000000');
    expect(res!.status()).toBe(400);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('doesn’t work');
    await expect(page.getByRole('button', { name: 'Unsubscribe' })).toHaveCount(0);
  });

  test('opening the link only asks; the button leaves the list', async ({ page, request }) => {
    const word = `unsub${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const sent = await request.post('/api/submissions', {
      headers: { 'CF-Connecting-IP': '203.0.113.7' },
      data: {
        type: 'early',
        name: 'Unsub Test',
        email: `${word}@example.com`,
        message: '',
        details: { features: ['Feature page'], organisation: '', opt_in: true },
        token: 'XXXX.DUMMY.TOKEN.XXXX',
      },
    });
    expect(await sent.text()).toContain('id');
    expect(sent.status()).toBe(201);
    const { id } = (await sent.json()) as { id: number };

    await page.goto(`/unsubscribe?t=${token(id)}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('early-access list');
    await page.getByRole('button', { name: 'Unsubscribe' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('off the list');

    // Mail providers' one-click Unsubscribe is a POST to the same address.
    const again = await request.post(`/unsubscribe?t=${token(id)}`, {
      form: { 'List-Unsubscribe': 'One-Click' },
    });
    expect(again.status()).toBe(200);
  });
});
