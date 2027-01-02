/// <reference types="vitest" />
import { pwa } from './scripts/pwa.ts';
import tailwindcss from '@tailwindcss/vite';
import { TEAM_TEXTS } from './src/i18n/teamTexts.ts';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
//import basicSsl from '@vitejs/plugin-basic-ssl';

/** `--mode app` builds the mobile app (Capacitor): same page, native entry point. */
const nativeApp = (): Plugin => {
  let isApp = false;
  return {
    name: 'bazarpro-native-app',
    config: (_, { mode }) => (mode === 'app' ? { build: { outDir: 'dist-app' } } : undefined),
    configResolved: (config) => void (isApp = config.mode === 'app'),
    // pre: before Vite bundles the script tags of the page
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => (isApp ? html.replace('/src/main.tsx', '/src/native/main.tsx') : html),
    },
  };
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    nativeApp(),
    pwa(),
    // basicSsl() generates a self-signed certificate which allows HTTPS locally.
    // This is required for camera access on mobile devices (Secure Context).
    //basicSsl(),
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // The texts of a language as two chunks, for visitors and for the team's
          // pages, instead of a request per file (src/i18n)
          groups: [
            // What many pages use: one file instead of dozens of tiny ones, which also
            // compresses better
            {
              name: 'shared',
              // Not what many pages have, but not the first ones of a visitor (#295): form
              // fields, tabs, pictures, QR codes, labels, files, fees, the cash desk, and what describes a bazaar
              test: /node_modules\/(lucide-react|@radix-ui(?!\/react-(?:select|radio-group|checkbox|tabs))|clsx|class-variance)|\/src\/(components\/ui(?!\/(?:select|QrCode|radio-group|checkbox|native-select|text-area|search-input|switch|tabs|image-with-fallback)\.)|lib(?!\/(?:qrCode|eventQrImage|checkout|eventTypes|eventDraft|productDisplay|eventProductStatus|imageProcessing|labelLayout|pdfTable|printable|printablePdf|saveFile|sellerPath)\.)|shared(?!\/(?:postalCodes|berlinTime|categoryTree|eventJsonLd|categoryFields|commission|feeCap|feeGroups|sortCode)\.)|hooks|i18n)\//,
              minShareCount: 12,
              priority: 1,
            },
            {
              test: /\/src\/locales\/[^/]+\/(?!mail\.json)[^/]+\.json$/,
              name: (id: string) => {
                const [, locale, file] = id.match(/\/locales\/([^/]+)\/([^/]+)\.json$/) ?? [];
                const team = (TEAM_TEXTS as readonly string[]).includes(file);
                return `texts-${locale}${team ? '-team' : ''}`;
              },
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    open: true,
    host: true,
    // Build output of the backend is huge and no source of the app
    watch: { ignored: ['**/backend/target/**', '**/.uv-cache/**', '**/test-results/**'] },
    // The Rust backend (backend/), reached under the app's own origin like in production.
    // BACKEND_URL may be a public site.
    proxy: {
      '/api': {
        target: process.env.BACKEND_URL ?? 'http://127.0.0.1:3000',
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
