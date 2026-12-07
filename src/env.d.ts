/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** Set by a country page that hands over to the Coming soon page (the slug it is allowed to show). */
    comingSoon?: string;
  }
}
