// The Worker's front door: web requests go to Astro as before, and the Cron Trigger runs the nightly jobs.
// (wrangler.toml points `main` here; the adapter fills in everything else.)
import handler from '@astrojs/cloudflare/entrypoints/server';
import { runNightly } from './jobs/next-edition';
import { runRollup } from './stats/rollup';

const STATS_CRON = '30 0 * * *';

export default {
  fetch: handler.fetch,
  // 00:15 UTC rolls yearly series over; 00:30 UTC rolls yesterday's visit counts up (wrangler.toml).
  scheduled(controller, env, ctx) {
    ctx.waitUntil(controller.cron === STATS_CRON ? runRollup(env) : runNightly(env));
  },
} satisfies ExportedHandler<Env>;
