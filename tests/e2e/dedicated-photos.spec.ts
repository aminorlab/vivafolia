import { expect, test, type Page } from '@playwright/test';

// Photos on a dedicated page: upload in the editor, then see them on the public page. Needs the local sign-in.
test.describe('Dedicated page photos (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  /** A real PNG made in the browser, so the editor's own resize-and-convert step has something to work on. */
  const png = (page: Page, w: number, h: number) =>
    page.evaluate(
      ([w, h]) => {
        const c = document.createElement('canvas');
        c.width = w!;
        c.height = h!;
        const g = c.getContext('2d')!;
        g.fillStyle = '#d95d45';
        g.fillRect(0, 0, w!, h!);
        return c.toDataURL('image/png').split(',')[1]!;
      },
      [w, h] as const,
    );

  test('upload an About photo and gallery photos, publish, and see them on the page', async ({
    page,
    request,
  }, info) => {
    const id = info.project.name.startsWith('phone') ? 'sample-005' : 'sample-004';
    const api = `/api/admin/listings/${id}/dedicated`;
    await request.post(`/api/admin/listings/${id}/checked`, { data: {} });
    await request.post(api, { data: { action: 'create' } });
    await request.put(api, {
      data: {
        style: 'feature',
        seo_title: '',
        seo_description: '',
        reviewed: false,
        sections: [],
        images: [],
      },
    });

    await page.goto(`/admin/listings/${id}/dedicated`);
    await page.waitForFunction(() =>
      [...document.querySelectorAll('astro-island')].every((i) => !i.hasAttribute('ssr')),
    );
    const file = async (w: number, h: number) => ({
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from(await png(page, w, h), 'base64'),
    });

    // a Text block with a tall About photo
    await page.locator('[data-add="intro"]').click();
    const intro = page.locator('li[data-block="intro"]');
    await intro.locator('textarea').first().fill('Words about the place.');
    await intro.locator('[data-file]').setInputFiles(await file(900, 1200));
    await intro.locator('[data-alt]').fill('A tall red test picture');
    await intro.locator('[data-credit]').fill('Test');
    await expect(page.locator('[data-note]')).toHaveText('Saved');

    // a too-small picture is refused with a reason
    await page.locator('[data-add="gallery"]').click();
    const gallery = page.locator('li[data-block="gallery"]');
    await gallery.locator('[data-file]').setInputFiles(await file(400, 300));
    await expect(gallery.locator('[role="alert"]')).toContainText('at least 800 px wide');

    for (const n of [1, 2]) {
      await gallery
        .locator('[data-file]')
        .last()
        .setInputFiles(await file(1200, 800));
      await expect(gallery.locator('[data-photo]')).toHaveCount(n + 1);
      await gallery
        .locator('[data-alt]')
        .nth(n - 1)
        .fill(`Gallery photo ${n}`);
      await gallery
        .locator('[data-credit]')
        .nth(n - 1)
        .fill('Test');
    }
    await expect(page.locator('[data-note]')).toHaveText('Saved');
    await expect(page.locator('[data-card="photos"]')).toContainText('2 photos');

    await page.getByLabel('I’ve read the whole page').check();
    await expect(page.locator('[data-note]')).toHaveText('Saved');
    await page.locator('[data-action="publish"]').click();
    await expect(page.locator('[data-status]')).toHaveText('Published');

    try {
      const path = (await (await request.get(api)).json()).path as string;
      await page.goto(path);
      await expect(page.locator('.tall img')).toBeVisible();
      await expect(page.locator('[data-mosaic] img')).toHaveCount(2);
      await expect(page.locator('[data-thumbs] img')).toHaveCount(2);
      await page.locator('[data-thumbs] [data-open-photos]').click();
      await expect(page.locator('[data-lightbox]')).toBeVisible();
      await expect(page.locator('[data-lightbox] img')).toHaveCount(2);
      // the stored pictures really are served
      const src = await page.locator('.tall img').getAttribute('src');
      const res = await request.get(src!);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toBe('image/webp');
    } finally {
      await request.post(api, { data: { action: 'unpublish' } });
      await request.put(api, {
        data: {
          style: 'feature',
          seo_title: '',
          seo_description: '',
          reviewed: false,
          sections: [],
          images: [],
        },
      });
    }
  });

  test('a photo without alt text is refused by the API', async ({ request }, info) => {
    const id = info.project.name.startsWith('phone') ? 'sample-005' : 'sample-004';
    const api = `/api/admin/listings/${id}/dedicated`;
    await request.post(api, { data: { action: 'create' } });
    const res = await request.put(api, {
      data: {
        style: 'feature',
        seo_title: '',
        seo_description: '',
        reviewed: false,
        sections: [],
        images: [
          {
            r2_key: 'pages/x/0123456789ab.webp',
            w: 1200,
            h: 800,
            alt: '',
            credit: 'x',
            source: 'own',
            source_note: '',
            caption: '',
          },
        ],
      },
    });
    expect(res.status()).toBe(400);
    expect((await res.json()).error).toContain('alt text');
  });
});
