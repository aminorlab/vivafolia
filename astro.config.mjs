// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import vue from '@astrojs/vue';

// Astro idea: `output: 'server'` means every page is rendered on the Worker when requested.
// A page opts back in to build-time HTML with `export const prerender = true`.
export default defineConfig({
  site: 'https://vivafolia.com',
  output: 'server',
  // 'passthrough': we never use astro:assets, and the adapter's default would add its own
  // Cloudflare Images binding named IMAGES, which is the name we use for the R2 bucket.
  adapter: cloudflare({ imageService: 'passthrough' }),
  // Vue is only used for interactive "islands" (components with a client: directive).
  integrations: [vue()],
});
