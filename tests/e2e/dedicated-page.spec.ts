import { expect, test } from '@playwright/test';

// Publishing replaces the automatic page at the same address; unpublishing brings it back.
// Needs the local sign-in (to write the page); the public page itself needs none.
test.describe('Dedicated page on the public site (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  for (const style of ['feature', 'cinematic'] as const) {
    test(`${style}: replaces the automatic page at the same address, then gives it back`, async ({
      page,
      request,
    }, info) => {
      // one listing per project and style, so parallel runs never write over each other
      const id = info.project.name.startsWith('phone') ? 'sample-003' : 'sample-002';
      const api = `/api/admin/listings/${id}/dedicated`;
      await request.post(`/api/admin/listings/${id}/checked`, { data: {} });
      await request.post(api, { data: { action: 'create' } });
      const saved = await request.put(api, {
        data: {
          style,
          seo_title: 'E2E dedicated title',
          seo_description: 'E2E dedicated description.',
          reviewed: true,
          sections: [
            {
              kind: 'stats',
              title: '',
              visible: true,
              body: {
                items: [
                  { value: '2M+', label: 'visitors a year' },
                  { value: '8', label: 'days' },
                  { value: 'Free', label: 'entry' },
                ],
                source_url: 'https://example.com/numbers',
              },
            },
            {
              kind: 'intro',
              title: 'About it',
              visible: true,
              body: { paragraphs: ['A paragraph written for the e2e test.'] },
            },
            {
              kind: 'places',
              title: '',
              visible: true,
              body: {
                items: [
                  {
                    name: 'Main stage',
                    where: 'Orchard Road',
                    what: 'Where the music is.',
                    best: 'Evening',
                    tagline: 'Music all night.',
                    getting_there: 'Orchard MRT, 2 minutes.',
                    hours: null,
                    map_url: null,
                  },
                ],
              },
            },
            {
              kind: 'plan',
              title: '',
              visible: true,
              body: { items: [{ lead: 'Go early.', text: 'Fewer crowds.' }] },
            },
            {
              kind: 'faq',
              title: '',
              visible: true,
              body: { include_auto: true, items: [{ q: 'Is it busy?', a: 'Yes, after dark.' }] },
            },
            {
              kind: 'plan',
              title: 'Hidden tips',
              visible: false,
              body: { items: [{ lead: 'SECRET', text: 'not shown' }] },
            },
          ],
        },
      });
      expect(saved.status()).toBe(200);
      const info1 = await (await request.get(api)).json();
      const path = info1.path as string;

      // automatic page first
      const before = await page.goto(path);
      expect(before?.status()).toBe(200);
      await expect(page.locator('[data-dedicated]')).toHaveCount(0);

      const published = await request.post(api, { data: { action: 'publish' } });
      expect(published.status()).toBe(200);
      try {
        const res = await page.goto(path);
        expect(res?.status()).toBe(200);
        const root = page.locator('[data-dedicated]');
        await expect(root).toHaveAttribute('data-style', style);
        await expect(page).toHaveTitle('E2E dedicated title');
        await expect(page.locator('meta[name="description"]')).toHaveAttribute(
          'content',
          'E2E dedicated description.',
        );
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        // Cinematic folds the written Tips and Questions into "Plan the trip" and "Questions? Answers."
        const kinds =
          style === 'cinematic'
            ? ['stats', 'intro', 'places', 'plan', 'answers', 'organisers']
            : ['stats', 'intro', 'places', 'plan', 'faq', 'answers', 'organisers'];
        for (const k of kinds)
          await expect(page.locator(`[data-block="${k}"]`).first()).toBeVisible();
        if (style === 'cinematic') {
          await expect(page.getByText('Music all night.')).toBeVisible();
          await expect(page.getByText('Orchard MRT, 2 minutes.')).toBeVisible();
          await expect(page.getByText('Go early.')).toBeVisible();
          await expect(page.getByText('Is it busy?')).toBeVisible();
        }
        await expect(page.getByText('2M+')).toBeVisible();
        await expect(page.getByText('About it', { exact: true })).toBeVisible();
        await expect(page.getByText('Main stage')).toBeVisible();
        expect(await page.content()).not.toContain('SECRET');
        // the official link keeps its click counter, and the facts are still there
        await expect(page.locator('a[data-official]').first()).toBeVisible();
        await expect(page.getByText('Official site ↗').first()).toBeVisible();
        // Add to calendar gives an all-day .ics with the listing's name and dates; Share is there too
        await expect(page.locator('[data-share]')).toBeVisible();
        const [download] = await Promise.all([
          page.waitForEvent('download'),
          page.locator('[data-calendar]').click(),
        ]);
        expect(download.suggestedFilename()).toBe('vivafolia-event.ics');
        const path2 = await download.path();
        const ics = (await import('node:fs')).readFileSync(path2!, 'utf8');
        expect(ics).toContain('BEGIN:VEVENT');
        expect(ics).toMatch(/DTSTART;VALUE=DATE:[0-9]{8}/);
        expect(ics).toMatch(/DTEND;VALUE=DATE:[0-9]{8}/);
        expect(ics).toContain('SUMMARY:');
      } finally {
        await request.post(api, { data: { action: 'unpublish' } });
      }
      await page.goto(path);
      await expect(page.locator('[data-dedicated]')).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      // empty it again so the next run starts clean
      await request.put(api, {
        data: {
          style: 'feature',
          seo_title: '',
          seo_description: '',
          reviewed: false,
          sections: [],
        },
      });
    });
  }
});
