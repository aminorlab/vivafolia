import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  INDEXNOW_ENDPOINT,
  isLiveSite,
  pingForCountry,
  pingForListing,
  pingIndexNow,
} from '../../src/lib/admin/indexnow';
import { addListing, resetData } from './fixtures';

const LIVE = 'https://vivafolia.com';
const config = { key: 'abc123', prelaunch: 'false' };

function recorder(status = 200) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetcher = (async (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response('', { status });
  }) as unknown as typeof fetch;
  return { calls, fetcher };
}

beforeEach(resetData);

describe('IndexNow', () => {
  it('only the real site counts as live', () => {
    expect(isLiveSite('https://vivafolia.com')).toBe(true);
    expect(isLiveSite('https://www.vivafolia.com')).toBe(true);
    expect(isLiveSite('https://staging.vivafolia.com')).toBe(false);
    expect(isLiveSite('http://localhost:4321')).toBe(false);
  });

  it('sends the pages with the key and where to find it', async () => {
    const { calls, fetcher } = recorder();
    expect(await pingIndexNow(config, LIVE, ['/japan/x', '/japan', '/japan'], fetcher)).toBe(
      'sent',
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(INDEXNOW_ENDPOINT);
    expect(calls[0]!.body).toEqual({
      host: 'vivafolia.com',
      key: 'abc123',
      keyLocation: 'https://vivafolia.com/indexnow.txt',
      urlList: ['https://vivafolia.com/japan/x', 'https://vivafolia.com/japan'],
    });
  });

  it('does nothing without a key, before launch, or off the live site', async () => {
    const { calls, fetcher } = recorder();
    expect(await pingIndexNow({ prelaunch: 'false' }, LIVE, ['/a'], fetcher)).toBe('skipped');
    expect(await pingIndexNow({ key: 'k', prelaunch: 'true' }, LIVE, ['/a'], fetcher)).toBe(
      'skipped',
    );
    expect(await pingIndexNow(config, 'https://staging.vivafolia.com', ['/a'], fetcher)).toBe(
      'skipped',
    );
    expect(await pingIndexNow(config, LIVE, [], fetcher)).toBe('skipped');
    expect(calls).toHaveLength(0);
  });

  it('accepts 202, and reports a refusal or an outage without throwing', async () => {
    expect(await pingIndexNow(config, LIVE, ['/a'], recorder(202).fetcher)).toBe('sent');
    expect(await pingIndexNow(config, LIVE, ['/a'], recorder(403).fetcher)).toBe('failed');
    const down = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await pingIndexNow(config, LIVE, ['/a'], down)).toBe('failed');
  });

  it('a published listing sends its page and its country page; a draft sends nothing', async () => {
    await addListing({ id: 'sample-001', status: 'draft' });
    const { calls, fetcher } = recorder();
    expect(await pingForListing(env.DB, config, LIVE, 'sample-001', fetcher)).toBe('skipped');
    await env.DB.prepare("UPDATE listings SET status = 'published' WHERE id = 'sample-001'").run();
    expect(await pingForListing(env.DB, config, LIVE, 'sample-001', fetcher)).toBe('sent');
    const urls = calls[0]!.body.urlList as string[];
    expect(urls).toHaveLength(2);
    expect(urls[0]).toMatch(/^https:\/\/vivafolia\.com\/[a-z-]+\/.+/);
    expect(urls[1]).toMatch(/^https:\/\/vivafolia\.com\/[a-z-]+$/);
    expect(await pingForListing(env.DB, config, LIVE, 'nope', fetcher)).toBe('skipped');
  });

  it('a country sends its page and the landing page', async () => {
    const slug = (await env.DB.prepare('SELECT id, slug FROM countries LIMIT 1').first<{
      id: string;
      slug: string;
    }>())!;
    const { calls, fetcher } = recorder();
    expect(await pingForCountry(env.DB, config, LIVE, slug.id, fetcher)).toBe('sent');
    expect(calls[0]!.body.urlList).toEqual([
      `https://vivafolia.com/${slug.slug}`,
      'https://vivafolia.com/',
    ]);
  });
});

describe('the key file', () => {
  it('is served as text only when a key is set', async () => {
    const { GET } = await import('../../src/pages/indexnow.txt');
    const res = await (GET as () => Response | Promise<Response>)();
    expect(res.status).toBe(env.INDEXNOW_KEY ? 200 : 404);
  });
});
