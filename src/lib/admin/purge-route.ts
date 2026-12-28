// The routes' one-liner for "clear the cache for this listing". Reads the optional settings from the environment.
import { env } from 'cloudflare:workers';
import { pingForListing } from './indexnow';
import { purgeForListing, type PurgeResult } from './purge';

export async function purgeAfterChange(request: Request, id: string): Promise<PurgeResult> {
  const origin = new URL(request.url).origin;
  // Tell the search engines too (IndexNow); it never changes the answer.
  await pingForListing(env.DB, { key: env.INDEXNOW_KEY, prelaunch: env.PRELAUNCH }, origin, id);
  return purgeForListing(
    env.DB,
    { token: env.CF_PURGE_TOKEN, zoneId: env.CF_ZONE_ID },
    new URL(request.url).origin,
    id,
  );
}
