import { describe, expect, it } from 'vitest';
import { handlesOwnPrelaunch, isAdminPath } from '../../src/lib/prelaunch';

describe('isAdminPath (stays reachable while PRELAUNCH is true)', () => {
  it('lets the admin and its API through', () => {
    for (const p of ['/admin', '/admin/listings', '/api/admin', '/api/admin/listings']) {
      expect(isAdminPath(p)).toBe(true);
    }
  });

  it('does not let lookalikes through', () => {
    for (const p of ['/', '/japan', '/administrator', '/api/adminx', '/api/listings']) {
      expect(isAdminPath(p)).toBe(false);
    }
  });
});

describe('handlesOwnPrelaunch', () => {
  it('is only robots.txt, sitemap.xml and stored pictures under /img/', () => {
    expect(handlesOwnPrelaunch('/robots.txt')).toBe(true);
    expect(handlesOwnPrelaunch('/sitemap.xml')).toBe(true);
    expect(handlesOwnPrelaunch('/sitemap.xml/x')).toBe(false);
    expect(handlesOwnPrelaunch('/img/listings/draft-1/abc.webp')).toBe(true);
    expect(handlesOwnPrelaunch('/image')).toBe(false);
    expect(handlesOwnPrelaunch('/japan')).toBe(false);
  });
});
