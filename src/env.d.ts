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
    /** Local development only (.dev.vars). Ignored unless the request is to localhost. */
    ACCESS_DEV_EMAIL?: string;
  }
}
