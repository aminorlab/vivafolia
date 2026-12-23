import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// The Inbox (local sign-in as in admin.spec.ts). Messages are made the way visitors make them, through the public
// API, with Cloudflare's always-pass test token; each run uses its own words so it finds only its own messages.
test.describe('Inbox (local sign-in)', () => {
  test.beforeEach(async ({ request }) => {
    const res = await request.get('/api/admin/me');
    test.skip(res.status() !== 200, 'ACCESS_DEV_EMAIL is not set in .dev.vars');
  });

  const token = 'XXXX.DUMMY.TOKEN.XXXX';
  const send = async (request: APIRequestContext, body: object) => {
    const res = await request.post('/api/submissions', { data: { ...body, token } });
    expect(res.status()).toBe(201);
    return ((await res.json()) as { id: number }).id;
  };
  const open = async (page: Page, query = '') => {
    await page.goto(`/admin/inbox${query}`);
    await page.waitForSelector('astro-island:not([ssr])');
  };
  const find = async (page: Page, words: string) => {
    await page.getByRole('searchbox', { name: 'Search messages' }).fill(words);
    await expect(page.getByRole('list', { name: 'Messages' }).locator('li')).toHaveCount(1);
  };
  const unique = () => `Zebra${Date.now()}${Math.floor(Math.random() * 1000)}`;

  test('is in the sidebar, with the four tabs and counts', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeVisible();
    const link = page
      .getByRole('navigation', { name: 'Admin' })
      .getByRole('link', { name: /Inbox/ });
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('tab')).toHaveText([
      /^New \d+$/,
      /^In progress \d+$/,
      /^Done \d+$/,
      /^Rejected \d+$/,
    ]);
  });

  test('a correction: read it, see what is listed now, add a note, mark it done', async ({
    page,
    request,
  }) => {
    const word = unique();
    await send(request, {
      type: 'correct',
      listing_id: 'sapporo-snow-festival-2027',
      name: 'Ji-woo',
      email: 'jiwoo@example.com',
      message: `${word}: it ends on the 12th, not the 11th`,
      details: { wrong: ['Dates'] },
    });
    await open(page);
    await find(page, word);
    await page.getByRole('list', { name: 'Messages' }).getByRole('button').click();
    const pane = page.locator('.right');
    await expect(pane.getByRole('heading', { level: 1 })).toHaveText(
      /Sapporo Snow Festival: Dates/,
    );
    await expect(pane).toContainText('Ji-woo · jiwoo@example.com');
    await expect(pane.locator('blockquote')).toContainText('it ends on the 12th');
    await expect(pane.getByRole('columnheader')).toHaveText(['Field', 'Listed now', 'They say']);
    await expect(
      pane.getByRole('link', { name: 'Open listing to make the change' }),
    ).toHaveAttribute('href', /^\/admin\/listings\//);
    await expect(
      pane.getByRole('link', { name: 'Sapporo Snow Festival', exact: true }),
    ).toBeVisible();

    const note = pane.getByPlaceholder('e.g. Checked with the official Instagram');
    await note.fill('Checked with the official page');
    await note.blur();
    await expect(pane.getByRole('status')).toHaveText('Note saved.');
    await expect(pane.locator('.timeline')).toContainText('Note saved');

    await pane.getByRole('button', { name: 'Mark done' }).click();
    await expect(page.getByRole('tab', { name: /^Done/ })).toHaveAttribute('aria-selected', 'true');
    await expect(pane.locator('.status')).toContainText('Done ·');
    await expect(pane.locator('.timeline')).toContainText('Marked done');
    await pane.getByRole('button', { name: 'Reopen' }).click();
    await expect(pane.getByRole('button', { name: 'Mark done' })).toBeVisible();
  });

  test('saved replies fill the box; with email not switched on, nothing is claimed as sent', async ({
    page,
    request,
  }) => {
    const word = unique();
    await send(request, {
      type: 'correct',
      listing_id: 'sapporo-snow-festival-2027',
      name: 'Mika Tanaka',
      email: 'mika@example.com',
      message: `${word} the hours changed`,
      details: { wrong: ['Times'] },
    });
    await open(page);
    await find(page, word);
    await page.getByRole('list', { name: 'Messages' }).getByRole('button').click();
    const pane = page.locator('.right');
    await expect(pane).toContainText(word);
    await expect(pane.getByText('Reply to Mika')).toBeVisible();
    await pane
      .getByRole('group', { name: 'Saved replies' })
      .getByRole('button', { name: 'Thanks, fixed' })
      .click();
    await expect(pane.getByRole('textbox', { name: 'Reply' })).toHaveValue(/^Hi Mika,/);
    await expect(pane.getByLabel('Subject')).toHaveValue('Updated: Sapporo Snow Festival');
    await pane.getByRole('button', { name: 'Send reply' }).click();
    await expect(pane.getByRole('alert')).toContainText('Email sending isn’t switched on yet');
    await expect(pane.getByRole('textbox', { name: 'Reply' })).toHaveValue(/^Hi Mika,/);
    await expect(pane.getByRole('list', { name: 'Replies sent' })).toHaveCount(0);
  });

  test('a suggestion shows its checks, and a draft can be made from it', async ({
    page,
    request,
  }) => {
    const word = unique();
    const id = await send(request, {
      type: 'suggest',
      message: `${word} Lantern Walk`,
      url: `https://${word.toLowerCase()}.example/lantern`,
      details: {
        country: 'sg',
        country_other: '',
        city: 'Singapore',
        when: 'every March',
        is_organiser: null,
      },
    });
    await open(page, `?id=${id}`);
    const pane = page.locator('.right');
    await expect(pane.getByRole('heading', { level: 1 })).toHaveText(`${word} Lantern Walk`);
    await expect(pane).toContainText('Public link included');
    await expect(pane).toContainText('In a live country: Singapore');
    await pane.getByRole('button', { name: 'Create draft from this' }).click();
    await page.waitForURL(/\/admin\/listings\/draft-/);
    const draftId = page.url().split('/').pop()!;
    await open(page, `?id=${id}`);
    await expect(
      page.locator('.right').getByRole('link', { name: 'Open the draft' }),
    ).toHaveAttribute('href', `/admin/listings/${draftId}`);
    await expect(page.locator('.right .timeline')).toContainText('Draft created');
    const gone = await request.delete(`/api/admin/listings/${draftId}`);
    expect(gone.status()).toBe(200);
  });

  test('a claim shows the checks; a removal shows when the reply is due', async ({
    page,
    request,
  }) => {
    const word = unique();
    const claim = await send(request, {
      type: 'claim',
      listing_id: 'sapporo-snow-festival-2027',
      name: `${word} Aiko`,
      email: 'aiko@gmail.example',
      message: '',
      details: { role: 'Marketing', confirmed_authority: true },
    });
    await open(page, `?id=${claim}`);
    const pane = page.locator('.right');
    await expect(pane.locator('.checks li')).toHaveCount(3);
    await expect(pane).toContainText('Email isn’t at the official site');
    await expect(pane.getByRole('button', { name: 'Approve claim' })).toBeEnabled();
    await pane.locator('.actions').getByRole('button', { name: 'Ask for proof' }).click();
    await expect(pane.getByRole('textbox', { name: 'Reply' })).toHaveValue(
      /One more step|Thanks for claiming this listing/,
    );

    const removal = await send(request, {
      type: 'remove',
      listing_id: 'sapporo-snow-festival-2027',
      name: `${word} Pim`,
      email: 'pim@example.com',
      message: '',
      details: { reason: 'ended' },
    });
    await open(page, `?id=${removal}`);
    await expect(pane).toContainText(/Reply (due|overdue: was due) \w{3} \d/);
    await expect(pane).toContainText('It has ended for good');
    await expect(pane.getByRole('button', { name: 'Archive listing' })).toBeVisible();
  });

  test('early access: a tally and a CSV of people who agreed to be emailed', async ({
    page,
    request,
  }) => {
    const word = unique().toLowerCase();
    await send(request, {
      type: 'early',
      name: 'Early Bird',
      email: `${word}@example.com`,
      message: 'Photos please',
      details: { features: ['Feature page'], organisation: '', opt_in: true },
    });
    await open(page);
    await expect(page.locator('.tally')).toContainText('Feature page');
    const res = await request.get('/api/admin/inbox/early.csv');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/csv');
    expect(res.headers()['content-disposition']).toContain('vivafolia-early-access-');
    const csv = await res.text();
    expect(csv.split(/\r?\n/)[0]).toBe('email,name,organisation,would_use,idea,joined');
    expect(csv).toContain(`${word}@example.com`);
    await open(page);
    // Sign-ups arrive already done, so they don't fill the New tab.
    await page.getByRole('tab', { name: /^Done/ }).click();
    await find(page, word);
    await page.getByRole('list', { name: 'Messages' }).getByRole('button').click();
    await expect(page.locator('.right')).toContainText('No action needed.');
  });

  test('works on a tablet without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 900 });
    await open(page);
    const wide = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    );
    expect(wide).toBe(false);
  });
});
