import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Cache the complete lazy route graph including the scanner, but skip photo recognition. */
export function pwa(): Plugin {
  return {
    name: 'bazarpro-pwa',
    apply: (_, env) => env.command === 'build' && env.mode !== 'app',
    transformIndexHtml: () => [
      { tag: 'link', attrs: { rel: 'manifest', href: '/manifest.webmanifest' }, injectTo: 'head' },
    ],
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const files = Object.keys(bundle)
          .filter((name) => /\.(js|css|woff2?|wasm)$/.test(name) && !name.includes('ort-wasm'))
          .map((name) => '/' + name);
        // /login always returns the neutral SPA shell with the server's runtime config.
        files.push('/login', '/manifest.webmanifest', '/logo.png', '/icon-192.png', '/favicon.svg');
        const worker = readFileSync(new URL('./service-worker.js', import.meta.url), 'utf8');
        const version = createHash('sha256')
          .update(worker)
          .update(JSON.stringify(files))
          .digest('hex');
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source:
            'const version = "' +
            version +
            '";\nconst files = ' +
            JSON.stringify(files) +
            ';\n' +
            worker,
        });
      },
    },
  };
}
