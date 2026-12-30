import { expect, test, type Page } from '@playwright/test';

// /contact: five forms, checked in the browser and again by the Worker, behind Cloudflare's own always-pass Turnstile
// test keys (.dev.vars.example). The island is ready when Vue has taken over the page.
const open = async (page: Page, query = '') => {
  await page.goto(`/contact${query}`);
  await page.waitForSelector('astro-island:not([ssr])');
};
const send = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** The test widget passes on its own; Send needs its token. */
const passSpamCheck = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(
          () =>
            !!document.querySelector('[name="cf-turnstile-response"]')?.getAttribute('value') ||
            !!(
              document.querySelector(
                'input[name="cf-turnstile-response"]',
              ) as HTMLInputElement | null
            )?.value,
        ),
      { timeout: 20000 },
    )
    .toBe(true);

test.describe('/contact', () => {
  test('the header and footer links open it, and it has five choices', async ({ page }) => {
    const res = await page.goto('/contact?type=suggest');
    expect(res?.status()).toBe(200);
    await page.waitForSelector('astro-island:not([ssr])');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('What would you like to do?');
    const tabs = page.getByRole('tab');
    await expect(tabs).toHaveText([
      /Suggest an event/,
      /Fix a listing/,
      /Claim a listing/,
      /Remove a listing/,
      /Organiser early access/,
    ]);
    await expect(page.getByRole('tab', { name: /Suggest an event/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect((await page.request.get('/contact')).status()).toBe(200);
  });

  test('the address chooses the form; an unknown choice falls back to Suggest', async ({
    page,
  }) => {
    for (const [type, title] of [
      ['early', 'Get early access'],
      ['remove', 'Remove a listing'],
      ['claim', 'Claim this listing'],
      ['correct', 'Fix a listing'],
      ['nonsense', 'Suggest an event'],
    ]) {
      await open(page, `?type=${type}`);
      await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
    }
  });

  test('switching the choice swaps the form and "What happens next"', async ({ page }) => {
    await open(page, '?type=suggest');
    await expect(page.getByText('I check the official page')).toBeVisible();
    await page.getByRole('tab', { name: /Remove a listing/ }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Remove a listing' })).toBeVisible();
    await expect(page.getByText('I read your request and check the listing.')).toBeVisible();
    await expect(page).toHaveURL(/type=remove/);
  });

  test('errors appear only after Send, link to the fields, and follow what is typed', async ({
    page,
  }) => {
    await open(page, '?type=suggest');
    await expect(page.locator('#summary')).toHaveCount(0);
    await send(page, 'Send suggestion').click();
    const summary = page.locator('#summary');
    await expect(summary).toContainText('3 things to fix before sending');
    await expect(summary).toContainText('Add the name of the festival or event');
    await expect(page.locator('#f-name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#e-name')).toHaveText('Add the name of the festival or event');
    await summary.getByRole('link', { name: 'Add a link to its official page' }).click();
    await expect(page.locator('#f-url')).toBeFocused();

    await page.locator('#f-name').fill('Hsinchu Lantern Festival');
    await expect(summary).toContainText('2 things to fix before sending');
    await page.locator('#f-url').fill('http://not-secure.example');
    await expect(page.locator('#e-url')).toHaveText('Use the full link, starting with https://');
    await page.locator('#f-url').fill('https://example.tw/lantern');
    await page.getByRole('radio', { name: 'Taiwan' }).click();
    await expect(summary).toHaveCount(0);
  });

  test('"Somewhere else" asks which country, and "Yes, I organise it" shows the claim note', async ({
    page,
  }) => {
    await open(page, '?type=suggest');
    await expect(page.locator('#f-countryOther')).toHaveCount(0);
    await page.getByRole('radio', { name: 'Somewhere else' }).click();
    await expect(page.locator('#f-countryOther')).toBeVisible();
    await page.getByRole('radio', { name: 'Yes, I organise it' }).click();
    await expect(page.getByText("Once it's live, you can claim it")).toBeVisible();
  });

  test('List your event and the country pages pre-fill what they know', async ({ page }) => {
    await open(page, '?type=early&want=self,page,nonsense');
    await expect(page.getByRole('checkbox', { name: 'List it yourself' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByRole('checkbox', { name: 'Feature page' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByRole('checkbox', { name: 'Sustainability' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await open(page, '?type=suggest&country=south-korea&own=yes');
    await expect(page.getByRole('radio', { name: 'South Korea' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByRole('radio', { name: 'Yes, I organise it' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('a fix, claim or removal from a listing page names that listing', async ({ page }) => {
    await open(page, '?type=correct&listing=sapporo-snow-festival-2027');
    const strip = page.locator('.strip');
    await expect(strip).toContainText('About this listing');
    await expect(strip).toContainText('Sapporo Snow Festival');
    await expect(strip).toContainText('Sapporo');
    await open(page, '?type=claim&listing=sapporo-snow-festival-2027');
    await expect(page.getByText('An address with domain ').first()).toBeVisible();
    await expect(page.getByText(/Claim it for free/)).toBeVisible();
  });

  test('with no listing named, the visitor finds it by name; "Not this one?" starts again', async ({
    page,
  }) => {
    await open(page, '?type=remove&listing=no-such-listing');
    await expect(page.locator('.strip')).toHaveCount(0);
    await send(page, 'Send request').click();
    await expect(page.locator('#summary')).toContainText('Pick the listing this is about');
    await page.locator('#f-listing').fill('snow');
    const first = page.locator('.results button').first();
    await expect(first).toContainText('Snow');
    await first.click();
    await expect(page.locator('.strip')).toContainText('About this listing');
    await expect(page).toHaveURL(/listing=/);
    await page.getByRole('button', { name: 'Not this one?' }).click();
    await expect(page.locator('.strip')).toHaveCount(0);
    await expect(page.locator('#f-listing')).toBeFocused();
  });

  test('a suggestion goes through and comes back with a reference number', async ({ page }) => {
    await open(page, '?type=suggest');
    await page.locator('#f-name').fill('Hsinchu Lantern Festival');
    await page.locator('#f-url').fill('https://example.tw/lantern');
    await page.getByRole('radio', { name: 'Taiwan' }).click();
    await page.locator('#f-pname').fill('Test Traveller');
    await passSpamCheck(page);
    await send(page, 'Send suggestion').click();
    const done = page.locator('#sent');
    await expect(done).toContainText("Thanks! I'll take a look.");
    await expect(done).toContainText(/Reference #\d+ · keep it if you write again/);
    await expect(done.getByRole('link', { name: 'Back to the home page' })).toHaveAttribute(
      'href',
      '/',
    );
    await done.getByRole('button', { name: 'Suggest another' }).click();
    await expect(page.locator('#f-name')).toHaveValue('');
  });

  test('a removal request from a listing goes through, with a link back to it', async ({
    page,
  }) => {
    await open(page, '?type=remove&listing=sapporo-snow-festival-2027');
    await page.getByRole('radio', { name: /cancelled or ended for good/ }).click();
    await page.locator('#f-email').fill('organiser@example.com');
    await passSpamCheck(page);
    await send(page, 'Send request').click();
    const done = page.locator('#sent');
    await expect(done).toContainText('Request received.');
    await expect(done.getByRole('link', { name: 'Back to Sapporo Snow Festival' })).toBeVisible();
  });

  test('early access needs the permission tick, then confirms', async ({ page }) => {
    await open(page, '?type=early&want=self');
    await page.locator('#f-email').fill('organiser@example.com');
    await send(page, 'Join the early list').click();
    await expect(page.locator('#summary')).toContainText('Tick this so I can email you');
    await page.getByRole('checkbox', { name: /Email me about organiser tools/ }).click();
    await passSpamCheck(page);
    await send(page, 'Join the early list').click();
    await expect(page.locator('#sent')).toContainText("You're on the list.");
    await expect(page.locator('#sent .back')).toHaveAttribute('href', '/list-your-event');
  });
});

test.describe('POST /api/submissions', () => {
  const good = {
    type: 'early',
    email: 'a@example.com',
    message: '',
    details: { features: ['Feature page'], organisation: '', opt_in: true },
    token: 'XXXX.DUMMY.TOKEN.XXXX',
  };

  test('saves a good message and answers with its id', async ({ request }) => {
    const res = await request.post('/api/submissions', { data: good });
    expect(res.status()).toBe(201);
    expect(((await res.json()) as { id: number }).id).toBeGreaterThan(0);
    expect(res.headers()['cache-control']).toBe('no-store');
  });

  test('refuses answers the form would never send, a missing token and other kinds of request', async ({
    request,
  }) => {
    const bad = await request.post('/api/submissions', {
      data: { ...good, details: { features: [] } },
    });
    expect(bad.status()).toBe(422);
    expect(((await bad.json()) as { error: string }).error).toMatch(/details/);
    expect(
      (await request.post('/api/submissions', { data: { ...good, token: '' } })).status(),
    ).toBe(422);
    expect(
      (
        await request.post('/api/submissions', {
          data: 'not json',
          headers: { 'Content-Type': 'text/plain' },
        })
      ).status(),
    ).toBe(415);
    expect(
      (
        await request.post('/api/submissions', {
          data: good,
          headers: { Origin: 'https://evil.example' },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await request.post('/api/submissions', {
          data: {
            ...good,
            type: 'claim',
            details: { role: 'x', confirmed_authority: true },
            name: 'A',
            listing_id: 'no-such-listing',
          },
        })
      ).status(),
    ).toBe(422);
  });

  test('listing search wants two letters and shows only public listings', async ({ request }) => {
    expect(
      ((await (await request.get('/api/listing-search?q=s')).json()) as { listings: unknown[] })
        .listings,
    ).toEqual([]);
    const body = (await (await request.get('/api/listing-search?q=snow')).json()) as {
      listings: { id: string }[];
    };
    expect(body.listings.map((l) => l.id)).toContain('sapporo-snow-festival-2027');
  });

  test('too many messages from one address in a short time get a "try again later"', async ({
    request,
  }) => {
    // Cloudflare adds this header in real life; here a made-up address stands in for one visitor.
    const headers = { 'CF-Connecting-IP': `203.0.113.${Math.floor(Math.random() * 250)}` };
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      statuses.push(
        (await request.post('/api/submissions', { data: { type: 'nope' }, headers })).status(),
      );
    }
    expect(statuses).toEqual([422, 422, 422, 422, 422, 429]);
  });
});
