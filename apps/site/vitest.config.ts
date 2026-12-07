import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/** Tests of the marketing site; they render like the build, on the server without DOM. */
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@app': fileURLToPath(new URL('../../src', import.meta.url)) } },
  test: {
    name: 'site',
    root: fileURLToPath(new URL('.', import.meta.url)),
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});
