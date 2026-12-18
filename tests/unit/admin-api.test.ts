import { describe, expect, it } from 'vitest';
import { unsafeRequest } from '../../src/lib/admin/api';

const req = (method: string, headers: Record<string, string> = {}) =>
  new Request('https://staging.vivafolia.com/api/admin/listings', { method, headers });

describe('unsafeRequest', () => {
  it('lets reads through', () => {
    expect(unsafeRequest(req('GET'))).toBeNull();
    expect(unsafeRequest(req('GET', { origin: 'https://evil.example' }))).toBeNull();
  });

  it('lets JSON from our own pages through', () => {
    const headers = { origin: 'https://staging.vivafolia.com', 'content-type': 'application/json' };
    expect(unsafeRequest(req('POST', headers))).toBeNull();
    expect(
      unsafeRequest(req('PUT', { 'content-type': 'application/json; charset=utf-8' })),
    ).toBeNull();
  });

  it('refuses changes that come from another site', () => {
    const problem = unsafeRequest(
      req('POST', { origin: 'https://evil.example', 'content-type': 'application/json' }),
    );
    expect(problem?.status).toBe(403);
    expect(unsafeRequest(req('DELETE', { origin: 'https://evil.example' }))?.status).toBe(403);
  });

  it('refuses a plain form post, which cross-site forms can send', () => {
    expect(
      unsafeRequest(req('POST', { 'content-type': 'application/x-www-form-urlencoded' }))?.status,
    ).toBe(415);
    expect(unsafeRequest(req('POST'))?.status).toBe(415);
  });

  it('needs no body type for a delete', () => {
    expect(unsafeRequest(req('DELETE'))).toBeNull();
  });
});
