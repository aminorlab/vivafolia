import { env } from 'cloudflare:workers';
import { defineMiddleware } from 'astro:middleware';
import { authenticate } from './lib/admin/access';
import { unsafeRequest } from './lib/admin/api';
import { handlesOwnPrelaunch, isAdminPath } from './lib/prelaunch';
import { withSecurityHeaders } from './lib/security-headers';

// Astro idea: middleware runs before every on-demand page. `rewrite` serves a different page
// at the same address, so visitors still see the URL they asked for.
export const onRequest = defineMiddleware(async (context, next) => {
  const response = await route(context, next);
  return withSecurityHeaders(response, {
    secure: context.url.protocol === 'https:',
    csp: import.meta.env.PROD,
  });
});

async function route(
  context: Parameters<Parameters<typeof defineMiddleware>[0]>[0],
  next: Parameters<Parameters<typeof defineMiddleware>[0]>[1],
): Promise<Response> {
  const { pathname } = context.url;

  if (isAdminPath(pathname)) return adminGate(context, next);

  // While the site is built, About/Privacy/Terms are turned into files; a rewrite to the on-request launching
  // soon page cannot happen then and would fail the whole build when PRELAUNCH is "true" (as it is on production).
  if (
    !context.isPrerendered &&
    env.PRELAUNCH === 'true' &&
    !handlesOwnPrelaunch(pathname) &&
    pathname !== '/launching-soon'
  ) {
    return context.rewrite('/launching-soon');
  }
  return next();
}

// Everything under /admin and /api/admin needs a signed-in team member. Access normally stops strangers before
// they get here; this is the second lock (ADMIN.md, Stack). The admin is never cached and never indexed.
async function adminGate(
  context: Parameters<Parameters<typeof defineMiddleware>[0]>[0],
  next: Parameters<Parameters<typeof defineMiddleware>[0]>[1],
): Promise<Response> {
  const auth = await authenticate(context.request, env.DB, {
    teamDomain: env.ACCESS_TEAM_DOMAIN,
    audiences: env.ACCESS_AUD,
    devEmail: env.ACCESS_DEV_EMAIL,
  });
  const quiet = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  if (!auth.ok) {
    if (context.url.pathname.startsWith('/api/')) {
      return Response.json({ error: auth.message }, { status: auth.status, headers: quiet });
    }
    return new Response(`${auth.message}\n`, {
      status: auth.status,
      headers: { ...quiet, 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  const unsafe = unsafeRequest(context.request);
  if (unsafe)
    return Response.json({ error: unsafe.message }, { status: unsafe.status, headers: quiet });
  context.locals.admin = auth.user;
  const response = await next();
  for (const [k, v] of Object.entries(quiet)) response.headers.set(k, v);
  return response;
}
