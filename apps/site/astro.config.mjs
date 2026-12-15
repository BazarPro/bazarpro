// The marketing site of bazarpro.de (#68): static pages from the app's own components.
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { fileURLToPath } from 'node:url';

const appSource = fileURLToPath(new URL('../../src', import.meta.url));
const appI18n = fileURLToPath(new URL('../../src/i18n/index.ts', import.meta.url));
const browserI18n = fileURLToPath(new URL('./src/lib/browserAppI18n.ts', import.meta.url));

/**
 * In the browser, the app's global i18n instance (src/i18n/index.ts) would bring every
 * translation of the app and set `<html lang>` from the visitor's settings. Helpers of the
 * app import it (lib/utils with `cn`), but islands translate with their own instance
 * (src/lib/islandI18n.ts), so the browser build gets an empty one. Rendering on the
 * server keeps the app's instance.
 */
function emptyAppI18nInBrowser() {
  return {
    name: 'bazarpro-site:empty-app-i18n-in-browser',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (this.environment?.config.consumer !== 'client' || !importer) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      return resolved?.id === appI18n ? browserI18n : null;
    },
  };
}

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
    plugins: [tailwindcss(), emptyAppI18nInBrowser()],
    resolve: { alias: { '@app': appSource } },
    // The app's files and the workspace's node_modules (fonts) lie outside apps/site
    server: {
      fs: {
        allow: [
          appSource,
          fileURLToPath(new URL('../../server', import.meta.url)),
          fileURLToPath(new URL('../../node_modules', import.meta.url)),
          fileURLToPath(new URL('.', import.meta.url)),
        ],
      },
    },
  },
});
