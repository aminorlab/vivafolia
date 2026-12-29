// The security headers every response carries (SPRINTS.md, S12). They tell the browser what a page may load, so a
// mistake or a hostile snippet cannot pull in scripts, frames or forms from somewhere else.

/**
 * What a page may load. Pages use small inline scripts and styles (Vue islands, structured data), so those are allowed;
 * everything else must come from this site, plus Cloudflare's spam check (Turnstile) on the contact forms.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self' https://challenges.cloudflare.com",
  'frame-src https://challenges.cloudflare.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** The headers to add. `secure` is true when the page was reached over https; `csp` is off for the local dev server. */
export function securityHeaders(opts: { secure: boolean; csp: boolean }): Record<string, string> {
  const h: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
  if (opts.secure) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  if (opts.csp) h['Content-Security-Policy'] = CONTENT_SECURITY_POLICY;
  return h;
}

/** The response with the security headers on it (a copy, when the original's headers can't be changed). */
export function withSecurityHeaders(
  response: Response,
  opts: { secure: boolean; csp: boolean },
): Response {
  const headers = securityHeaders(opts);
  try {
    for (const [k, v] of Object.entries(headers)) response.headers.set(k, v);
    return response;
  } catch {
    const copy = new Response(response.body, response);
    for (const [k, v] of Object.entries(headers)) copy.headers.set(k, v);
    return copy;
  }
}
