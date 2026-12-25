import { expect, test, type APIRequestContext } from '@playwright/test';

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
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      /^Good (morning|afternoon|evening)$/,
    );
    const side = page.getByRole('navigation', { name: 'Admin' });
    await expect(side).toContainText('hello@vivafolia.com');
    await expect(side).toContainText('owner');
    await expect(side.getByRole('link', { name: 'Sign out' })).toHaveAttribute(
      'href',
      '/cdn-cgi/access/logout',
    );
    await expect(
      page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Dashboard' }),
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

test.describe('Admin listings table (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('lists listings with paging, and never caches or indexes the page', async ({ page }) => {
    const res = await page.goto('/admin/listings');
    expect(res!.headers()['cache-control']).toBe('no-store');
    await expect(page.getByRole('heading', { level: 1, name: 'Listings' })).toBeVisible();
    const rows = page.locator('tbody tr');
    expect(await rows.count()).toBeLessThanOrEqual(15);
    await expect(page.getByText(/Showing 1–\d+ of \d+/)).toBeVisible();
  });

  test('the Events sidebar item and the Events switch show the same events', async ({ page }) => {
    await page.goto('/admin/listings');
    const nav = page.getByRole('navigation', { name: 'Admin' });
    await nav.getByRole('link', { name: /^Events/ }).click();
    await expect(page).toHaveURL(/kind=event/);
    // As in the prototype, Listings stays the marked item; Festivals and Events are shortcuts under it.
    await expect(nav.getByRole('link', { name: /^Listings/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const tab = page.getByRole('tab', { name: /^Events/ });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    const n = ((await tab.textContent()) ?? '').match(/[0-9]+/)![0];
    await expect(page.getByText(`${n} listings · sorted by start date`)).toBeVisible();
  });

  test('picking a status or searching narrows the table, and Clear resets it', async ({ page }) => {
    await page.goto('/admin/listings');
    await page.getByLabel('Status').selectOption('published');
    await expect(page).toHaveURL(/status=published/);
    const states = await page.locator('tbody .status').allTextContents();
    expect(states.length).toBeGreaterThan(0);
    expect(new Set(states.map((s) => s.trim()))).toEqual(new Set(['Published']));
    await page.getByRole('searchbox', { name: 'Search' }).fill('zzzz-nothing');
    await page.getByRole('searchbox', { name: 'Search' }).press('Enter');
    await expect(page.getByText('No listings match these filters.')).toBeVisible();
    await page.getByRole('link', { name: 'Clear' }).click();
    await expect(page).toHaveURL(/\/admin\/listings$/);
  });

  test('works on a tablet without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/admin/listings');
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(wide).toBe(false);
  });
});

test.describe('Admin save API (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('a draft can be created, saved, refused at publish with the fields named, and deleted', async ({
    request,
  }) => {
    const created = await request.post('/api/admin/listings', {
      data: { kind: 'event', country_id: 'sg' },
    });
    expect(created.status()).toBe(201);
    const { id, updated_at } = await created.json();
    try {
      const saved = await request.put(`/api/admin/listings/${id}`, {
        data: { name: 'E2E test draft', if_updated_at: updated_at },
      });
      expect(saved.status()).toBe(200);

      const bad = await request.put(`/api/admin/listings/${id}`, {
        data: { official_url: 'http://not-secure.example' },
      });
      expect(bad.status()).toBe(422);
      expect((await bad.json()).errors.official_url).toMatch(/https/);

      const refused = await request.post(`/api/admin/listings/${id}/publish`, { data: {} });
      expect(refused.status()).toBe(422);
      const body = await refused.json();
      expect(body.error).toMatch(/^Publish · \d+ to fix$/);
      expect(Object.keys(body.errors)).toEqual(
        expect.arrayContaining(['category_id', 'one_line', 'official_url']),
      );

      const read = await request.get(`/api/admin/listings/${id}`);
      expect((await read.json()).listing.name).toBe('E2E test draft');
    } finally {
      const gone = await request.delete(`/api/admin/listings/${id}`);
      expect(gone.status()).toBe(200);
    }
    expect((await request.get(`/api/admin/listings/${id}`)).status()).toBe(404);
  });

  test('changes from another site or in another format are refused', async ({ request }) => {
    const cross = await request.post('/api/admin/listings', {
      data: { kind: 'event', country_id: 'sg' },
      headers: { origin: 'https://evil.example' },
    });
    expect(cross.status()).toBe(403);
    const form = await request.post('/api/admin/listings', { form: { kind: 'event' } });
    expect(form.status()).toBe(415);
  });
});

test.describe('Listing editor (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('a draft saves itself, shows what is left, and publishes when nothing is', async ({
    page,
    request,
  }) => {
    test.setTimeout(60_000);
    const name = `E2E Night ${Date.now()}`;
    const created = await request.post('/api/admin/listings', {
      data: { kind: 'festival', country_id: 'sg' },
    });
    let id: string = (await created.json()).id;
    try {
      await page.goto(`/admin/listings/${id}`);
      // The editor is a Vue island: wait until it has loaded before using it.
      await page.waitForSelector('astro-island:not([ssr])');
      const publish = page.getByRole('button', { name: /^Publish/ });
      await expect(publish).toBeDisabled();
      await expect(publish).toContainText(/Publish · \d+ to fix/);

      await page.getByLabel('Name', { exact: true }).fill(name);
      await page.getByLabel(/^Type/).fill('Lantern festival');
      await page.getByRole('button', { name: 'Lights' }).click();
      await page
        .getByLabel('One-line description')
        .fill('Thousands of paper lanterns released into the night sky.');
      await page.getByLabel('Start date').fill('2027-11-25');
      await page.getByLabel('Venue name').fill('Gardens by the Bay');
      await page.getByLabel('City / town').fill('Singapore');
      await page.getByLabel(/^Cost/).fill('Free');

      // A rule that is broken shows beside its field straight away.
      await page.getByLabel('Official page').fill('http://not-secure.example');
      await expect(page.getByText('The official link must start with https://')).toBeVisible();
      await page.getByLabel('Official page').fill('https://example.com/e2e-night');

      await page.getByRole('button', { name: '+ Add source' }).click();
      await page.getByLabel('Source 1 link').fill('https://example.com/e2e-night');

      await expect(publish).toHaveText('Publish listing');
      await expect(publish).toBeEnabled();

      // It saved itself without anyone pressing Save.
      await expect(
        page.getByRole('status').filter({ hasText: /saved automatically/ }),
      ).toBeVisible();
      const saved = await (await request.get(`/api/admin/listings/${id}`)).json();
      expect(saved.listing.name).toBe(name);
      expect(saved.listing.venue_name).toBe('Gardens by the Bay');
      expect(saved.checklist.every((c: { ok: boolean }) => c.ok)).toBe(true);

      await publish.click();
      await expect(page).toHaveURL(/\/admin\/listings\/e2e-night-\d+$/);
      id = new URL(page.url()).pathname.split('/').pop()!;
      await expect(page.locator('.status.published')).toHaveText('Published');
      await expect(page.getByRole('button', { name: 'Update listing' })).toBeDisabled();

      // Changing a published listing needs "Update listing".
      await page.getByLabel(/^Cost/).fill('S$25');
      await page.getByRole('button', { name: 'Update listing' }).click();
      await expect(page.getByRole('status').filter({ hasText: /Last saved/ })).toBeVisible();
      expect(
        (await (await request.get(`/api/admin/listings/${id}`)).json()).listing.cost_text,
      ).toBe('S$25');

      // Archive keeps it; the editor then offers to restore it.
      page.once('dialog', (d) => d.accept());
      await page.getByRole('button', { name: 'Archive' }).click();
      await expect(page.getByRole('button', { name: 'Restore as a draft' })).toBeVisible();
    } finally {
      // Leave the local database as it was: archive, restore as a draft, then delete the draft.
      await request.post(`/api/admin/listings/${id}/archive`, { data: {} });
      await request.post(`/api/admin/listings/${id}/restore`, { data: {} });
      await request.delete(`/api/admin/listings/${id}`);
    }
  });

  test('the Fix links take you to the field, and an unknown listing says so', async ({
    page,
    request,
  }) => {
    const created = await request.post('/api/admin/listings', {
      data: { kind: 'event', country_id: 'sg' },
    });
    const { id } = await created.json();
    try {
      await page.goto(`/admin/listings/${id}`);
      // The editor is a Vue island: wait until it has loaded before using it.
      await page.waitForSelector('astro-island:not([ssr])');
      const side = page.getByRole('complementary');
      await side
        .getByRole('listitem')
        .filter({ hasText: 'One-line description' })
        .getByRole('button', { name: 'Fix' })
        .click();
      await expect(page.getByLabel('One-line description')).toBeFocused();
      await expect(
        page.locator('.error', { hasText: 'Write at least 20 characters in your own words.' }),
      ).toBeVisible();
    } finally {
      await request.delete(`/api/admin/listings/${id}`);
    }
    const gone = await page.goto('/admin/listings/does-not-exist');
    expect(gone!.status()).toBe(404);
    await expect(page.getByText('Listing not found')).toBeVisible();
  });

  test('the editor works on a tablet without sideways scrolling', async ({ page, request }) => {
    const created = await request.post('/api/admin/listings', {
      data: { kind: 'festival', country_id: 'sg' },
    });
    const { id } = await created.json();
    try {
      await page.setViewportSize({ width: 768, height: 900 });
      await page.goto(`/admin/listings/${id}`);
      await page.waitForSelector('astro-island:not([ssr])');
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(wide).toBe(false);
    } finally {
      await request.delete(`/api/admin/listings/${id}`);
    }
  });
});

test.describe('New listing (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('step 1 starts a draft from the official page, and refuses the same page twice', async ({
    page,
    request,
  }) => {
    test.setTimeout(60_000);
    const url = `https://example.com/e2e-new-${Date.now()}`;
    let id = '';
    try {
      await page.goto('/admin/listings/new');
      await expect(page.getByRole('heading', { name: 'New listing' })).toBeVisible();
      await page
        .getByLabel(/official/i)
        .first()
        .fill('http://insecure.example');
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.getByText('The official page must start with https://')).toBeVisible();

      await page
        .getByLabel(/official/i)
        .first()
        .fill(url);
      await page.getByRole('button', { name: 'Event' }).click();
      await expect(page.getByRole('button', { name: 'Event' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await page.getByLabel('Country').selectOption('my');
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.waitForURL(/\/admin\/listings\/draft-.*new=1/);
      id = new URL(page.url()).pathname.split('/').pop()!;
      const made = await (await request.get(`/api/admin/listings/${id}`)).json();
      expect(made.listing.kind).toBe('event');
      expect(made.listing.country_id).toBe('my');
      await page.waitForSelector('astro-island:not([ssr])');
      await expect(page.getByText('1 · Official page')).toBeVisible();
      await expect(page.locator('.url', { hasText: url })).toBeVisible();

      const again = await request.post('/api/admin/listings/start', { data: { url } });
      expect(again.status()).toBe(409);
      expect((await again.json()).existing.id).toBe(id);
    } finally {
      if (id) await request.delete(`/api/admin/listings/${id}`);
    }
  });

  test('Start blank makes an empty draft', async ({ page, request }) => {
    await page.goto('/admin/listings/new');
    await page.getByRole('button', { name: /Start blank/ }).click();
    await page.waitForURL(/\/admin\/listings\/draft-/);
    const id = new URL(page.url()).pathname.split('/').pop()!;
    await request.delete(`/api/admin/listings/${id}`);
  });
});

test('the New listing page works on a tablet without sideways scrolling', async ({
  page,
  request,
}) => {
  const res = await request.get('/api/admin/me');
  test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto('/admin/listings/new');
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(
    false,
  );
});

test.describe('Re-check rules (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  /** A draft whose only source was last checked 40 days ago, so it needs a re-check. */
  async function staleDraft(request: APIRequestContext, name: string): Promise<string> {
    const created = await request.post('/api/admin/listings', {
      data: { kind: 'event', country_id: 'sg' },
    });
    const { id, updated_at } = await created.json();
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);
    const saved = await request.put(`/api/admin/listings/${id}`, {
      data: {
        name,
        sources: [
          { url: 'https://example.com/stale', note: null, last_checked: old, is_primary: true },
        ],
        if_updated_at: updated_at,
      },
    });
    expect(saved.status()).toBe(200);
    return id;
  }

  test('the editor shows the banner, and Checked today clears it', async ({ page, request }) => {
    const id = await staleDraft(request, `E2E Stale ${Date.now()}`);
    try {
      await page.goto(`/admin/listings/${id}`);
      await page.waitForSelector('astro-island:not([ssr])');
      const banner = page.getByRole('status').filter({ hasText: 'Needs re-check' });
      await expect(banner).toContainText('Needs re-check · source older than 30 days');
      await expect(banner.getByRole('link', { name: /Open source/ })).toHaveAttribute(
        'href',
        'https://example.com/stale',
      );
      await banner.getByRole('button', { name: 'Checked today' }).click();
      await expect(banner).toBeHidden();
      await page.reload();
      await page.waitForSelector('astro-island:not([ssr])');
      await expect(page.getByText('Needs re-check ·')).toHaveCount(0);
    } finally {
      await request.delete(`/api/admin/listings/${id}`);
    }
  });

  test('the table shows the reason, filters to re-checks, and Checked today drops the row', async ({
    page,
    request,
  }) => {
    const name = `E2E Stale ${Date.now()}`;
    const id = await staleDraft(request, name);
    try {
      await page.goto('/admin/listings?q=' + encodeURIComponent(name));
      await expect(page.getByRole('columnheader', { name: 'Freshness' })).toBeVisible();
      await expect(
        page
          .getByRole('navigation', { name: 'Admin' })
          .getByRole('link', { name: /need a re-check/ })
          .locator('.badge'),
      ).toBeVisible();

      await page.getByRole('link', { name: /^Needs re-check · \d+$/ }).click();
      await expect(page).toHaveURL(/due=1/);
      const row = page.locator('tbody tr', { hasText: name });
      await expect(row.getByText('Source older than 30 days')).toBeVisible();

      await row.getByRole('button', { name: 'Checked today' }).click();
      await expect(page.locator('tbody tr', { hasText: name })).toHaveCount(0);
    } finally {
      await request.delete(`/api/admin/listings/${id}`);
    }
  });
});

test.describe('Yearly series (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('calendar dates are added in Every year, saved, and shape what happens next', async ({
    page,
    request,
  }) => {
    const created = await request.post('/api/admin/listings', {
      data: { kind: 'festival', country_id: 'sg' },
    });
    const id: string = (await created.json()).id;
    try {
      await page.goto(`/admin/listings/${id}`);
      await page.waitForSelector('astro-island:not([ssr])');
      await page.getByLabel('Name', { exact: true }).fill('E2E Lunar Festival');
      await page.getByLabel('Start date').fill('2026-01-22');
      await page.getByLabel('Comes back every year').check();
      await page.getByRole('button', { name: 'Lunar or religious calendar' }).click();
      await expect(
        page.getByText('the 2027 edition is created as a draft: To be announced'),
      ).toBeVisible();

      await page.getByRole('button', { name: '+ Add a year' }).click();
      await page.getByLabel('Calendar row 1: starts').fill('2027-01-22');
      await page.getByLabel('Calendar row 1: source link').fill('https://example.com/dates');
      await expect(
        page.getByText('the 2027 edition is created as a draft: Expected · 22 January 2027'),
      ).toBeVisible();

      await expect
        .poll(async () => {
          const read = await (await request.get(`/api/admin/listings/${id}`)).json();
          return read.listing.series?.calendar;
        })
        .toEqual([
          {
            year: 2027,
            start_date: '2027-01-22',
            end_date: null,
            source_url: 'https://example.com/dates',
          },
        ]);

      // A year with a bad link says which field.
      await page.getByLabel('Calendar row 1: source link').fill('http://nope.example');
      await expect(
        page.getByText('The source link must start with https://').first(),
      ).toBeVisible();
    } finally {
      await request.delete(`/api/admin/listings/${id}`);
    }
  });
});

test.describe('Events during a festival (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('a festival lists its events, and "Add event during this festival" starts one with the festival filled in', async ({
    page,
    request,
  }) => {
    const name = `E2E Fest ${Date.now()}`;
    const created = await request.post('/api/admin/listings', {
      data: { kind: 'festival', country_id: 'sg' },
    });
    const { id, updated_at } = await created.json();
    let eventId = '';
    try {
      await request.put(`/api/admin/listings/${id}`, {
        data: {
          name,
          location_scope: 'area',
          venue_name: 'Orchard Road',
          locality: 'Singapore',
          if_updated_at: updated_at,
        },
      });
      await page.goto(`/admin/listings/${id}`);
      await page.waitForSelector('astro-island:not([ssr])');
      await expect(
        page.getByRole('heading', { name: 'Events during this festival · 0' }),
      ).toBeVisible();

      await page.getByRole('button', { name: '+ Add event during this festival' }).click();
      await page.waitForURL(/\/admin\/listings\/draft-[0-9a-f]+$/);
      eventId = page.url().split('/').pop()!;
      await page.waitForSelector('astro-island:not([ssr])');
      await expect(page.locator('#f-festival_id')).toHaveValue(id);
      await expect(page.getByLabel('Area name')).toHaveValue('Orchard Road');

      // The festival now lists it.
      await page.goto(`/admin/listings/${id}`);
      await page.waitForSelector('astro-island:not([ssr])');
      await expect(
        page.getByRole('heading', { name: 'Events during this festival · 1' }),
      ).toBeVisible();
      await expect(page.getByRole('link', { name: 'Untitled draft' })).toBeVisible();
    } finally {
      if (eventId) await request.delete(`/api/admin/listings/${eventId}`);
      await request.delete(`/api/admin/listings/${id}`);
    }
  });
});

test.describe('Pictures (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  /** A real PNG of the given size, drawn in the browser. */
  async function png(page: import('@playwright/test').Page, w: number, h: number) {
    const base64 = await page.evaluate(
      async ([width, height]) => {
        const c = document.createElement('canvas');
        c.width = width;
        c.height = height;
        const g = c.getContext('2d')!;
        g.fillStyle = '#D95D45';
        g.fillRect(0, 0, width, height);
        g.fillStyle = '#244B50';
        g.fillRect(0, 0, width / 2, height / 2);
        const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let s = '';
        for (const b of bytes) s += String.fromCharCode(b);
        return btoa(s);
      },
      [w, h],
    );
    return Buffer.from(base64, 'base64');
  }

  test('a photo is uploaded, needs a credit and alt text to save, and is served from /img', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const created = await request.post('/api/admin/listings', {
      data: { kind: 'event', country_id: 'sg' },
    });
    const { id } = await created.json();
    try {
      await page.goto(`/admin/listings/${id}`);
      await page.waitForSelector('astro-island:not([ssr])');
      await expect(page.getByText('Until then, the page shows the')).toBeVisible();

      // Too narrow: turned away, nothing is added.
      await page.getByTestId('picture-file').setInputFiles({
        name: 'small.png',
        mimeType: 'image/png',
        buffer: await png(page, 800, 500),
      });
      await expect(page.getByRole('alert')).toContainText('at least 1200 px wide');

      // A good one is resized, converted to WebP and stored.
      await page.getByTestId('picture-file').setInputFiles({
        name: 'lanterns.png',
        mimeType: 'image/png',
        buffer: await png(page, 3000, 1800),
      });
      await expect(page.locator('.pic-frame img')).toBeVisible();
      const src = (await page.locator('.pic-frame img').getAttribute('src'))!;
      expect(src).toMatch(/^\/img\/listings\/draft-[0-9a-f]+\/[0-9a-f]{12}\.webp$/);
      const served = await request.get(src);
      expect(served.status()).toBe(200);
      expect(served.headers()['content-type']).toBe('image/webp');
      expect(served.headers()['cache-control']).toContain('immutable');

      // Without a credit it can't be saved.
      await page.locator('[id="f-image.alt"]').fill('Lanterns over the river');
      await expect(page.getByText('Add a credit.')).toBeVisible();
      await page.waitForTimeout(1300);
      const stored = await (await request.get(`/api/admin/listings/${id}`)).json();
      expect(stored.listing?.image ?? stored.input?.image ?? null).toBeNull();

      await page.locator('[id="f-image.credit"]').fill('Photo: Angie');
      await expect(page.getByText(/Saved|saved/).first()).toBeVisible();
      await page.waitForTimeout(1300);

      // After a reload the photo is still there, with its focus point kept.
      const frame = page.getByTestId('picture-focus');
      const box = (await frame.boundingBox())!;
      await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.75);
      await page.waitForTimeout(1300);
      await page.reload();
      await page.waitForSelector('astro-island:not([ssr])');
      await expect(page.locator('.pic-frame img')).toBeVisible();
      await expect(page.locator('[id="f-image.credit"]')).toHaveValue('Photo: Angie');
      await expect(page.locator('.pic-frame img')).toHaveAttribute(
        'style',
        /object-position:s*25% 75%/,
      );

      // Removing it brings back the drawing, and is recorded.
      await page.getByRole('button', { name: 'Remove photo' }).click();
      await expect(page.getByText('Until then, the page shows the')).toBeVisible();
      await page.waitForTimeout(1300);
      await page.reload();
      await page.waitForSelector('astro-island:not([ssr])');
      await expect(page.getByText('Until then, the page shows the')).toBeVisible();
    } finally {
      await request.delete(`/api/admin/listings/${id}`);
    }
  });
});

test.describe('Countries list (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('tabs, region chips, search and paging work, and the sidebar lists Countries', async ({
    page,
  }) => {
    await page.goto('/admin/countries');
    await expect(page.getByRole('heading', { name: 'Countries', level: 1 })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Countries' }),
    ).toHaveAttribute('aria-current', 'page');

    // Opens on Live.
    await expect(page.getByRole('tab', { name: /^Live/ })).toHaveAttribute('aria-selected', 'true');

    // Hidden has the other countries, 15 to a page.
    await page.getByRole('tab', { name: /^Hidden/ }).click();
    await expect(page.getByText(/^Showing 1–15 of \d+/)).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(15);
    await page.getByRole('link', { name: 'Next ›' }).click();
    await expect(page.getByText(/^Showing 16–30 of/)).toBeVisible();

    // A region chip narrows the list; search narrows it further.
    await page.getByRole('link', { name: /^Southeast Asia · \d+/ }).click();
    await expect(page.locator('tbody tr').first()).toContainText('Southeast Asia');
    await page.getByLabel('Search countries').fill('indonesia');
    await page.getByLabel('Search countries').press('Enter');
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody tr')).toContainText('Indonesia');
    await expect(page.locator('tbody tr')).toContainText('more zones');

    // Not on a phone-width sideways scroll at tablet size.
    await page.setViewportSize({ width: 768, height: 900 });
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(wide).toBe(false);
  });
});

test.describe('Country details (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  test('opens from the list; a photo needs a credit; the Live switch needs the checklist', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.goto('/admin/countries?tab=hidden&q=afghan');
    await page.getByRole('link', { name: 'Afghanistan' }).first().click();
    await page.waitForURL(/\/admin\/countries\/af$/);
    await page.waitForSelector('astro-island:not([ssr])');
    await expect(page.getByRole('heading', { name: 'Afghanistan', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ready to be live' })).toBeVisible();

    // The intro saves, and counts characters.
    await page.locator('#f-intro').fill('High passes and old trade routes.');
    await expect(page.getByText('33 / 160')).toBeVisible();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toContainText('Saved');

    // A photo without a credit can't be saved.
    const base64 = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      c.width = 2000;
      c.height = 1200;
      const g = c.getContext('2d')!;
      g.fillStyle = '#286C70';
      g.fillRect(0, 0, 2000, 1200);
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (const b of bytes) s += String.fromCharCode(b);
      return btoa(s);
    });
    await page.getByTestId('country-photo-file').setInputFiles({
      name: 'af.png',
      mimeType: 'image/png',
      buffer: Buffer.from(base64, 'base64'),
    });
    await expect(page.locator('[id="f-image.credit"]')).toBeVisible();
    await expect(page.getByText('Add a credit.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
    await page.locator('[id="f-image.credit"]').fill('Photo: Angie');
    await page.locator('[id="f-image.alt"]').fill('Mountains at dawn');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toContainText('Saved');

    // Still there after a reload.
    await page.reload();
    await page.waitForSelector('astro-island:not([ssr])');
    await expect(page.locator('[id="f-image.credit"]')).toHaveValue('Photo: Angie');
    await expect(page.locator('#f-intro')).toHaveValue('High passes and old trade routes.');

    // Not ready: no listings yet, so going live is refused and says why.
    await page.getByRole('switch', { name: 'Afghanistan live' }).click();
    await expect(page.getByRole('status')).toContainText('Not ready to go live yet');
    await expect(page.getByRole('switch', { name: 'Afghanistan live' })).toHaveAttribute(
      'aria-checked',
      'false',
    );

    // Put it back as it was.
    await page.getByRole('button', { name: 'Use leaf fallback' }).click();
    await page.locator('#f-intro').fill('');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('status')).toContainText('Saved');
    expect((await request.get('/api/admin/me')).status()).toBe(200);
  });

  test('the page has no sideways scroll at tablet size', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/admin/countries/sg');
    await page.waitForSelector('astro-island:not([ssr])');
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(wide).toBe(false);
  });
});

test.describe('Import CSV (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  const header =
    'kind,name,type_label,category,during_festival,one_line,country,location,venue_name,street,city,region,postal_code,date_status,start_date,end_date,usual_month,times,cost,official_url,organiser,source_url,last_checked,yearly';
  const row = (name: string, start: string) =>
    `event,${name},Market,food,,Stalls and snacks along the river every weekend night.,sg,address,Riverside,,Singapore,,,confirmed,${start},,,18:00-23:00,Free,https://example.com/x,,https://example.com/x,2026-12-10,no`;

  test('check the file, see an error, import the good row as a draft, and the sidebar lists Import CSV', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.goto('/admin/import');
    await page.waitForSelector('astro-island:not([ssr])');
    await expect(page.getByRole('heading', { level: 1, name: 'Import CSV' })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Import CSV' }),
    ).toHaveAttribute('aria-current', 'page');
    // The side panel serves both files.
    for (const [name, rows] of [
      ['template', 1],
      ['example', 8],
    ] as const) {
      const res = await request.get(`/api/admin/import/files/${name}`);
      expect(res.headers()['content-disposition']).toContain('.csv');
      expect((await res.text()).trim().split(/\r?\n/)).toHaveLength(rows);
    }

    // A file with a column we don't use is turned away, and says which.
    await page.locator('#csv-file').setInputFiles({
      name: 'odd.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(header + ',extra\n'),
    });
    await expect(page.getByRole('alert')).toContainText('“extra”');

    // A good row and a row with an impossible date.
    const csv = [
      header,
      row('Zz Import Market', '2027-03-05'),
      row('Zz Bad Date', '2027-02-31'),
    ].join('\n');
    await page.locator('#csv-file').setInputFiles({
      name: 'batch.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('﻿' + csv),
    });
    await expect(page.getByText('batch.csv')).toBeVisible();
    await expect(page.getByText('2 rows · 24 columns')).toBeVisible();
    await expect(page.getByRole('button', { name: /Errors/ })).toContainText('1');
    await expect(page.getByRole('button', { name: /Ready/ })).toContainText('1');
    await expect(page.getByText('isn’t a real date')).toBeVisible();
    await page.getByRole('button', { name: /Errors/ }).click();
    await expect(page.getByRole('row')).toHaveCount(2); // the header and the one row with an error
    await expect(page.getByRole('link', { name: 'Download errors as CSV' })).toBeVisible();
    await page.getByRole('button', { name: /All rows/ }).click();

    await expect(page.getByRole('heading', { name: 'Import 1 listing as drafts' })).toBeVisible();
    await page.getByRole('button', { name: 'Import 1 draft' }).click();
    await expect(page.getByRole('status')).toContainText('1 draft added');

    // It is a draft in Listings; remove it so the next run starts clean.
    await page.goto('/admin/listings?status=draft&q=Zz+Import+Market');
    const link = page.getByRole('link', { name: 'Zz Import Market' }).first();
    await expect(link).toBeVisible();
    const id = (await link.getAttribute('href'))!.split('/').pop()!;
    expect((await request.delete(`/api/admin/listings/${id}`)).status()).toBe(200);
  });

  test('the page has no sideways scroll at tablet size', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await page.goto('/admin/import');
    await page.waitForSelector('astro-island:not([ssr])');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);
  });
});
