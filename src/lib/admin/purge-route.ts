// The routes' one-liner for "clear the cache for this listing". Reads the optional settings from the environment.
import { env } from 'cloudflare:workers';
import { purgeForListing, type PurgeResult } from './purge';

export function purgeAfterChange(request: Request, id: string): Promise<PurgeResult> {
  return purgeForListing(
    env.DB,
    { token: env.CF_PURGE_TOKEN, zoneId: env.CF_ZONE_ID },
    new URL(request.url).origin,
    id,
  );
}
