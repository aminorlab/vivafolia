import { env } from 'cloudflare:workers';
import { defineMiddleware } from 'astro:middleware';
import { handlesOwnPrelaunch, isAdminPath } from './lib/prelaunch';

// Astro idea: middleware runs before every on-demand page. `rewrite` serves a different page
// at the same address, so visitors still see the URL they asked for.
export const onRequest = defineMiddleware((context, next) => {
  const { pathname } = context.url;
  if (
    env.PRELAUNCH === 'true' &&
    !isAdminPath(pathname) &&
    !handlesOwnPrelaunch(pathname) &&
    pathname !== '/launching-soon'
  ) {
    return context.rewrite('/launching-soon');
  }
  return next();
});
