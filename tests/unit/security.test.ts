import { describe, expect, it } from 'vitest';
import { unsafeRequest } from '../../src/lib/admin/api';
import { isAdminPath } from '../../src/lib/prelaunch';
import {
  CONTENT_SECURITY_POLICY,
  securityHeaders,
  withSecurityHeaders,
} from '../../src/lib/security-headers';

describe('the admin gate', () => {
  it('treats every spelling of an admin address as admin', () => {
    for (const p of [
      '/admin',
      '/admin/',
      '/admin/listings',
      '/api/admin/me',
      '/%61dmin',
      '/%61dmin/listings',
      '/api/%61dmin/me',
      '/%2561dmin',
      '//admin',
      '/api//admin/me',
      '/Admin',
      '/ADMIN/listings',
      '/api/ADMIN/me',
      '/admin%5Clistings'.replace('%5C', '/'),
    ])
      expect(isAdminPath(p), p).toBe(true);
  });

  it('leaves public addresses alone', () => {
    for (const p of ['/', '/singapore', '/administrators', '/api/listings', '/adminx', '/about'])
      expect(isAdminPath(p), p).toBe(false);
  });

  it('copes with broken percent-codes', () => {
    expect(isAdminPath('/%E0%A4%A')).toBe(false);
    expect(isAdminPath('/admin/%E0%A4%A')).toBe(true);
  });

  it('covers every page and endpoint under admin', () => {
    const files = Object.keys(
      import.meta.glob('../../src/pages/{admin,api/admin}/**/*.{astro,ts}', { eager: false }),
    );
    expect(files.length).toBeGreaterThan(30);
    for (const f of files) {
      const route = f
        .replace('../../src/pages', '')
        .replace(/\.(astro|ts)$/, '')
        .replace(/\/index$/, '');
      expect(isAdminPath(route), route).toBe(true);
    }
  });

  it('keeps the list of open (no sign-in) endpoints short and known', () => {
    const files = Object.keys(import.meta.glob('../../src/pages/api/*.ts', { eager: false }))
      .map((f) => f.replace('../../src/pages/api/', '').replace(/\.ts$/, ''))
      .sort();
    // Adding a public endpoint means reviewing its input checks, then adding it here.
    expect(files).toEqual([
      'countries',
      'destinations',
      'e',
      'listing-search',
      'listings',
      'locate',
      'places',
      'submissions',
    ]);
  });
});

describe('request checks', () => {
  const post = (headers: Record<string, string>) =>
    new Request('https://vivafolia.com/api/x', { method: 'POST', headers, body: '{}' });

  it('turns away another site and non-JSON, and anything over a megabyte', () => {
    expect(unsafeRequest(post({ 'content-type': 'application/json' }))).toBeNull();
    expect(
      unsafeRequest(post({ 'content-type': 'application/json', origin: 'https://evil.example' }))
        ?.status,
    ).toBe(403);
    expect(unsafeRequest(post({ 'content-type': 'text/plain' }))?.status).toBe(415);
    expect(
      unsafeRequest(post({ 'content-type': 'application/json', 'content-length': '2000000' }))
        ?.status,
    ).toBe(413);
    // A picture upload may be larger.
    expect(
      unsafeRequest(post({ 'content-type': 'image/webp', 'content-length': '5000000' })),
    ).toBeNull();
  });
});

describe('security headers', () => {
  it('always send the basics, and the policy and HSTS when asked', () => {
    const plain = securityHeaders({ secure: false, csp: false });
    expect(plain['X-Content-Type-Options']).toBe('nosniff');
    expect(plain['X-Frame-Options']).toBe('DENY');
    expect(plain['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    // "Use my location" needs the browser's location lookup; camera and microphone stay off.
    expect(plain['Permissions-Policy']).toContain('geolocation=(self)');
    expect(plain['Permissions-Policy']).toContain('camera=()');
    expect(plain['Strict-Transport-Security']).toBeUndefined();
    expect(plain['Content-Security-Policy']).toBeUndefined();
    const full = securityHeaders({ secure: true, csp: true });
    expect(full['Strict-Transport-Security']).toContain('max-age=31536000');
    expect(full['Content-Security-Policy']).toBe(CONTENT_SECURITY_POLICY);
  });

  it('the policy lets in only this site and the spam check', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'");
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/https:(?!\/\/challenges)/);
    expect(CONTENT_SECURITY_POLICY).not.toContain('*');
  });

  it('are added even to a response whose headers cannot be changed', () => {
    const redirect = Response.redirect('https://vivafolia.com/x', 302);
    const out = withSecurityHeaders(redirect, { secure: true, csp: true });
    expect(out.status).toBe(302);
    expect(out.headers.get('X-Frame-Options')).toBe('DENY');
    expect(out.headers.get('Location')).toBe('https://vivafolia.com/x');
  });
});
