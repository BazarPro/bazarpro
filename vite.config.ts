/// <reference types="vitest" />
import { pwa } from './scripts/pwa.ts';
import tailwindcss from '@tailwindcss/vite';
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
              // Not the select list and QR codes: many pages of the team have them, but no
              // public one (#295)
              test: /node_modules\/(lucide-react|@radix-ui(?!\/react-select)|clsx|class-variance)|\/src\/(components\/ui(?!\/(?:select|QrCode)\.)|lib(?!\/(?:qrCode|eventQrImage)\.)|shared|hooks|i18n)\//,
              minShareCount: 12,
              priority: 1,
            },
            {
              test: /\/src\/locales\/[^/]+\/(?!mail\.json)[^/]+\.json$/,
              name: (id: string) => {
                const [, locale, file] = id.match(/\/locales\/([^/]+)\/([^/]+)\.json$/) ?? [];
                const team = [
                  'organizer',
                  'admin',
                  'onboarding',
                  'dashboard',
                  'leftovers',
                ].includes(file);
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
