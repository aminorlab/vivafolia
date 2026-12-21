// The Worker's front door: web requests go to Astro as before, and the Cron Trigger runs the nightly jobs.
// (wrangler.toml points `main` here; the adapter fills in everything else.)
import handler from '@astrojs/cloudflare/entrypoints/server';
import { runNightly } from './jobs/next-edition';

export default {
  fetch: handler.fetch,
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(runNightly(env));
  },
} satisfies ExportedHandler<Env>;
