// The marketing site of bazarpro.de (#68): static pages from the app's own components.
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { fileURLToPath } from 'node:url';

const appSource = fileURLToPath(new URL('../../src', import.meta.url));

/** Where the site is served; canonical, hreflang and the sitemap name this address. */
const siteUrl = (process.env.SITE_URL ?? 'https://bazarpro.de').replace(/\/+$/, '');

export default defineConfig({
  site: siteUrl,
  output: 'static',
  // One address per page: `/features`, served from features.html
  trailingSlash: 'never',
  build: { format: 'file' },
  // Addresses and languages come from src/shared/localizedRoutes.ts, like in the app,
  // so Astro's own i18n routing stays off
  integrations: [react()],
  // Favicon, logo and preview image of the app
  publicDir: '../../public',
  server: { port: 4321, host: '127.0.0.1' },
  vite: {
    plugins: [tailwindcss()],
    resolve: { alias: { '@app': appSource } },
    // The app's files lie outside apps/site
    server: { fs: { allow: [appSource, fileURLToPath(new URL('.', import.meta.url))] } },
  },
});
