/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** Set by a country page that hands over to the Coming soon page (the slug it is allowed to show). */
    comingSoon?: string;
    /** The signed-in team member, set by the middleware for every /admin and /api/admin request. */
    admin?: { email: string; role: 'owner' | 'editor' };
  }
}

// Secrets are not in wrangler.toml, so `wrangler types` does not know them. See README, "Admin sign-in".
declare namespace Cloudflare {
  interface Env {
    ACCESS_TEAM_DOMAIN?: string;
    ACCESS_AUD?: string;
    /** Staging only, set in [env.staging.vars]. "true" counts signed-in team members' visits too. Never set in production (a test checks). */
    COUNT_TEAM?: string;
    /** Local development only (.dev.vars). Ignored unless the request is to localhost. */
    ACCESS_DEV_EMAIL?: string;
    /** Optional. Lets publishing clear the cache by URL straight away. See README, "Cache purge". */
    CF_PURGE_TOKEN?: string;
    CF_ZONE_ID?: string;
    /** IndexNow key (public, set in wrangler.toml for production only). Unset means no pings. */
    INDEXNOW_KEY?: string;
    /** The nightly stats rollup reads Analytics Engine with these two (README, "Visit counts"). Unset means no rollup. */
    CF_ACCOUNT_ID?: string;
    CF_STATS_TOKEN?: string;
    /** The Turnstile secret for /contact. A Wrangler secret (README); unset means no message is accepted. */
    TURNSTILE_SECRET?: string;
    /** Signs the Unsubscribe link in early-access emails. A Wrangler secret (README, "Email"); unset means those emails aren't sent. */
    UNSUBSCRIBE_SECRET?: string;
    /** The Resend sending key. A Wrangler secret (README, "Email"); unset means no email is sent. */
    RESEND_API_KEY?: string;
  }
}
