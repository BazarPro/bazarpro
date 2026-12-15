import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BackendUnavailableError, type BackendQueryClient } from './backend.ts';
import { accepts, createServer } from './index.ts';

const SHELL = `<!doctype html><html><head><meta name="description" content="Default" /><title>BazarPro</title></head><body><div id="root"></div></body></html>`;
/** The shell as served: with the (empty) runtime config script */
const SERVED_SHELL = SHELL.replace(
  '<head>',
  '<head><script id="bazarpro-config">window.__BAZARPRO_CONFIG__={"mode":"platform"}</script>'
);

const EVENT = {
  _id: 'evt1',
  title: 'Fahrradbasar',
  description: 'Räder',
  location: 'Ulm',
  startDate: Date.UTC(2026, 10, 7, 9),
  endDate: Date.UTC(2026, 10, 7, 15),
  visibility: 'public',
};

/** Fake backend: knows evt1 and product p1; 'down' simulates an outage. */
const fakeBackend: BackendQueryClient = {
  async query<T>(fn: string, args: Record<string, unknown>): Promise<T | null> {
    if (args.id === 'down' || args.productId === 'down') {
      throw new BackendUnavailableError('down');
    }
    const result: Record<string, unknown> = {
      'events.getPublicEventForViewer': args.id === 'evt1' ? EVENT : null,
      'events.get': [EVENT, { ...EVENT, _id: 'private1', visibility: 'private' }],
      'eventProducts.getProductsForEvent': [{ _id: 'p1', updatedAt: Date.UTC(2026, 9, 1) }],
      'products.getProduct':
        args.productId === 'p1'
          ? { _id: 'p1', title: 'Rennrad', description: 'Top', price: 99, images: ['s1'] }
          : null,
      'products.getImageUrls': ['https://img/p1.jpg'],
      'instance.getConfig': { brand: 'Kinderbasar Ulm' },
    };
    return (result[fn] ?? null) as T | null;
  },
};

let distDir: string;
let server: Server;
let baseUrl: string;

async function get(pathname: string, init?: RequestInit) {
  const response = await fetch(`${baseUrl}${pathname}`, init);
  return { response, body: await response.text() };
}

beforeAll(async () => {
  distDir = await mkdtemp(path.join(tmpdir(), 'bazarpro-dist-'));
  await mkdir(path.join(distDir, 'assets'));
  await mkdir(path.join(distDir, 'features'));
  await mkdir(path.join(distDir, 'en', 'features'), { recursive: true });
  await writeFile(path.join(distDir, 'en', 'index.html'), '<html><title>Landing EN</title></html>');
  await writeFile(path.join(distDir, 'en', 'features', 'index.html'), '<title>Features EN</title>');
  await writeFile(path.join(distDir, 'spa.html'), SHELL);
  await writeFile(path.join(distDir, 'index.html'), '<html><title>Landing</title></html>');
  await writeFile(path.join(distDir, 'features', 'index.html'), '<title>Features</title>');
  await writeFile(path.join(distDir, 'assets', 'app-123.js'), 'console.log("app");');
  await writeFile(
    path.join(distDir, 'assets', 'zxing_reader-1.wasm'),
    Buffer.from([0, 97, 115, 109])
  );
  await writeFile(path.join(distDir, 'sitemap.xml'), '<urlset>static</urlset>');
  await writeFile(path.join(distDir, 'robots.txt'), 'Sitemap: https://bazarpro.de/sitemap.xml');
  await writeFile(path.join(tmpdir(), 'bazarpro-secret.txt'), 'secret');

  server = await createServer({ distDir, siteUrl: 'https://bazarpro.de', backend: fakeBackend });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await rm(distDir, { recursive: true, force: true });
});

describe('static files', () => {
  it('serves the prerendered landing page and static pages', async () => {
    expect((await get('/')).body).toContain('Landing');
    const features = await get('/features');
    expect(features.response.status).toBe(200);
    expect(features.body).toContain('Features');
    expect(features.response.headers.get('cache-control')).toBe('no-cache');
  });

  it('serves the English pages under /en', async () => {
    const english = await get('/en');
    expect(english.body).toContain('Landing EN');
    expect(english.response.headers.get('content-language')).toBe('en');
    expect((await get('/features')).response.headers.get('content-language')).toBe('de');
    expect((await get('/en/features')).body).toContain('Features EN');
    // Not prerendered (yet): the app renders it, search engines get no 404
    expect((await get('/en/pricing')).response.status).toBe(200);
    // Only the pages with an address per language exist in English
    expect((await get('/en/my-products')).response.status).toBe(404);
    expect((await get('/en/public-events/evt1')).response.status).toBe(404);
  });

  it('redirects other spellings of the pages per language to their one address', async () => {
    for (const [from, to] of [
      ['/en/', '/en'],
      ['/EN/Features/', '/en/features'],
      ['/features/?ref=1', '/features?ref=1'],
      ['/Pricing', '/pricing'],
      ['/labels', '/features#universal-labels'],
      ['/en/labels/?ref=1', '/en/features?ref=1#universal-labels'],
    ]) {
      const { response } = await get(from, { redirect: 'manual' });
      expect(response.status, from).toBe(301);
      expect(response.headers.get('location'), from).toBe(to);
    }
    // Other pages keep their behavior
    expect((await get('/imprint/', { redirect: 'manual' })).response.status).not.toBe(301);
  });

  it('serves the QR decoder as compressed WebAssembly', async () => {
    const wasm = await get('/assets/zxing_reader-1.wasm', {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(wasm.response.headers.get('content-type')).toBe('application/wasm');
    expect(wasm.response.headers.get('content-encoding')).toBe('gzip');
  });

  it('serves hashed assets with Brotli or gzip from a copy compressed once', async () => {
    const load = (encoding: string) =>
      fetch(`${baseUrl}/assets/app-123.js`, { headers: { 'Accept-Encoding': encoding } });
    const brotli = await load('gzip, deflate, br');
    expect(brotli.headers.get('content-encoding')).toBe('br');
    expect(await brotli.text()).toBe('console.log("app");');
    // With a length, unlike a stream compressed while it is sent
    const [first, second] = [await load('gzip'), await load('gzip')];
    expect(first.headers.get('content-encoding')).toBe('gzip');
    expect(Number(first.headers.get('content-length'))).toBeGreaterThan(0);
    expect(second.headers.get('content-length')).toBe(first.headers.get('content-length'));
    expect(await second.text()).toBe('console.log("app");');
    const plain = await load('identity');
    expect(plain.headers.get('content-encoding')).toBeNull();
    expect(await plain.text()).toBe('console.log("app");');
    // q=0 refuses an encoding the header names
    const noBrotli = await load('gzip, br;q=0');
    expect(noBrotli.headers.get('content-encoding')).toBe('gzip');
    expect((await load('br;q=0, gzip;q=0')).headers.get('content-encoding')).toBeNull();
  });

  it('reads q-values and the wildcard of Accept-Encoding', () => {
    expect(accepts('gzip, deflate, br', 'br')).toBe(true);
    expect(accepts('gzip, br;q=0', 'br')).toBe(false);
    expect(accepts('gzip;q=0.5', 'gzip')).toBe(true);
    expect(accepts('GZIP; Q=0', 'gzip')).toBe(false);
    expect(accepts('*', 'br')).toBe(true);
    expect(accepts('*;q=0, gzip', 'br')).toBe(false);
    expect(accepts('br;q=0, *', 'br')).toBe(false);
    expect(accepts('brotli', 'br')).toBe(false);
    expect(accepts(undefined, 'gzip')).toBe(false);
  });

  it('serves hashed assets as immutable and 404s missing ones', async () => {
    const asset = await get('/assets/app-123.js');
    expect(asset.response.headers.get('cache-control')).toContain('immutable');
    expect(asset.response.headers.get('content-type')).toContain('text/javascript');
    expect((await get('/assets/missing.js')).response.status).toBe(404);
    expect((await get('/favicon.ico')).response.status).toBe(404);
  });

  it('falls back to the SPA shell for client-side routes', async () => {
    const page = await get('/browse-events');
    expect(page.response.status).toBe(200);
    expect(page.body).toBe(SERVED_SHELL);
  });

  it('forwards the short links of labels to the product page', async () => {
    const id = '0199f2a4-7c1e-7b3a-9d2e-5f6a7b8c9d0e';
    const page = await get(`/P/${id.toUpperCase()}`, { redirect: 'manual' });
    expect(page.response.status).toBe(301);
    expect(page.response.headers.get('location')).toBe(`/products/view/${id}`);
    expect((await get('/p/', { redirect: 'manual' })).response.status).toBe(404);
  });

  it('answers unknown paths with 404 and noindex, but still with the app', async () => {
    const page = await get('/does-not-exist');
    expect(page.response.status).toBe(404);
    expect(page.body).toContain('<div id="root"></div>');
    expect(page.body).toContain('noindex');
  });

  it('does not serve files outside the dist directory', async () => {
    const page = await get('/..%2Fbazarpro-secret.txt');
    expect(page.body).not.toContain('secret');
  });

  it('compresses text responses when the client accepts gzip', async () => {
    const response = await fetch(`${baseUrl}/assets/app-123.js`, {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    // fetch decompresses transparently; the header shows the wire encoding
    expect(response.headers.get('content-encoding')).toBe('gzip');
    expect(await response.text()).toContain('console.log');
  });

  it('answers HEAD without body and rejects other methods', async () => {
    const head = await fetch(`${baseUrl}/features`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect((await fetch(`${baseUrl}/`, { method: 'POST' })).status).toBe(405);
  });

  it('reports health', async () => {
    expect((await get('/healthz')).body).toBe('ok');
  });
});

describe('requests', () => {
  it('rejects malformed paths and serves unknown file types as binary', async () => {
    expect((await get('/%E0%A4%A')).response.status).toBe(400);
    await writeFile(path.join(distDir, 'assets', 'data.bin'), 'x');
    const { response } = await get('/assets/data.bin');
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
  });

  it('answers HEAD on generated pages without a body', async () => {
    const { response, body } = await get('/public-events/evt1', { method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(body).toBe('');
  });

  it('compresses generated pages and serves directories with an index', async () => {
    const page = await get('/public-events/evt1', { headers: { 'accept-encoding': 'gzip' } });
    expect(page.response.headers.get('content-encoding')).toBe('gzip');
    expect((await get('/features/')).body).toContain('<title>Features</title>');
  });
});

describe('server-side SEO', () => {
  it('injects event metadata into the shell', async () => {
    const page = await get('/public-events/evt1');
    expect(page.response.status).toBe(200);
    expect(page.body).toContain('<title>Fahrradbasar in Ulm | BazarPro</title>');
    expect(page.body).toContain('href="https://bazarpro.de/public-events/evt1"');
    expect(page.body).toContain('<div id="root"></div>');
  });

  it('injects metadata for the event products page', async () => {
    const page = await get('/public-events/evt1/products');
    expect(page.body).toContain('Angebote bei Fahrradbasar in Ulm');
  });

  it('injects product metadata with image', async () => {
    const page = await get('/products/view/p1');
    expect(page.body).toContain('<title>Rennrad | BazarPro</title>');
    expect(page.body).toContain('content="https://img/p1.jpg"');
  });

  it('returns 404 with noindex for unknown events and products', async () => {
    for (const pathname of ['/public-events/nope', '/products/view/nope']) {
      const page = await get(pathname);
      expect(page.response.status).toBe(404);
      expect(page.body).toContain('noindex, nofollow');
      expect(page.body).toContain('<div id="root"></div>');
    }
  });

  it('serves the plain shell with 200 when the backend is unavailable', async () => {
    for (const pathname of ['/public-events/down', '/products/view/down']) {
      const page = await get(pathname);
      expect(page.response.status).toBe(200);
      expect(page.body).toBe(SERVED_SHELL);
    }
  });

  it('serves a live sitemap with public events and their products', async () => {
    const response = await fetch(`${baseUrl}/sitemap.xml`, {
      headers: { 'Accept-Encoding': 'identity' },
    });
    const body = await response.text();
    expect(response.headers.get('content-type')).toContain('application/xml');
    expect(body).toContain('https://bazarpro.de/public-events/evt1</loc>');
    expect(body).toContain('https://bazarpro.de/products/view/p1</loc>');
    expect(body).toContain('https://bazarpro.de/imprint</loc>');
    expect(body).toContain('https://bazarpro.de/en/features</loc>');
    expect(body).toContain(
      '<xhtml:link rel="alternate" hreflang="en" href="https://bazarpro.de/en/features" />'
    );
    expect(body).not.toContain('private1');
  });
});

describe('without backend', () => {
  it('serves the static sitemap and plain shell', async () => {
    const plain = await createServer({ distDir, siteUrl: 'https://bazarpro.de', backend: null });
    await new Promise<void>((resolve) => plain.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(plain.address() as AddressInfo).port}`;
    try {
      expect(await (await fetch(`${url}/sitemap.xml`)).text()).toBe('<urlset>static</urlset>');
      expect(await (await fetch(`${url}/public-events/evt1`)).text()).toBe(SERVED_SHELL);
    } finally {
      await new Promise((resolve) => plain.close(resolve));
    }
  });
});

describe('runtime config', () => {
  it('injects the client config and replaces the build-time site URL', async () => {
    const selfhosted = await createServer({
      distDir,
      siteUrl: 'https://basar.example.org',
      buildSiteUrl: 'https://bazarpro.de',
      backend: null,
      clientConfig: {
        siteUrl: 'https://basar.example.org',
      },
    });
    await new Promise<void>((resolve) => selfhosted.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(selfhosted.address() as AddressInfo).port}`;
    try {
      const shell = await (await fetch(`${url}/dashboard`)).text();
      expect(shell).toContain(
        '<head><script id="bazarpro-config">window.__BAZARPRO_CONFIG__={"siteUrl":"https://basar.example.org","mode":"platform"}</script>'
      );
      const robots = await (await fetch(`${url}/robots.txt`)).text();
      expect(robots).toBe('Sitemap: https://basar.example.org/sitemap.xml');
    } finally {
      await new Promise((resolve) => selfhosted.close(resolve));
    }
  });
});

describe('single mode', () => {
  it('serves the app shell instead of the landing and marketing pages', async () => {
    const single = await createServer({
      distDir,
      siteUrl: 'https://basar.example.org',
      backend: fakeBackend,
      mode: 'single',
    });
    await new Promise<void>((resolve) => single.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(single.address() as AddressInfo).port}`;
    try {
      for (const pathname of [
        '/',
        '/features',
        '/features/',
        '/index.html',
        '/en',
        '/en/features',
      ]) {
        const body = await (await fetch(`${url}${pathname}`)).text();
        expect(body).toContain('window.__BAZARPRO_CONFIG__={"mode":"single"}');
        expect(body).not.toContain('Landing');
        expect(body).not.toContain('<title>Features</title>');
        expect(body).not.toContain('EN</title>');
      }
      // Page titles carry the association's name instead of BazarPro
      const event = await (await fetch(`${url}/public-events/evt1`)).text();
      expect(event).toContain('<title>Fahrradbasar in Ulm | Kinderbasar Ulm</title>');
      expect(event).not.toContain('| BazarPro');

      const sitemap = await (await fetch(`${url}/sitemap.xml`)).text();
      expect(sitemap).toContain('https://basar.example.org/imprint');
      expect(sitemap).toContain('https://basar.example.org/public-events/evt1');
      expect(sitemap).not.toContain('/features');
      // The association's content is German: no English addresses, no hreflang
      expect(sitemap).not.toContain('/en');
      expect(sitemap).not.toContain('hreflang');
      expect(sitemap).not.toContain('/pricing');
    } finally {
      await new Promise((resolve) => single.close(resolve));
    }
  });
});

describe('production domains', () => {
  it('serves Astro on the apex, keeps old links and starts the SPA on the app host', async () => {
    const marketingDir = path.join(distDir, 'marketing');
    await mkdir(marketingDir);
    await writeFile(path.join(marketingDir, 'index.html'), 'Astro home');
    await writeFile(path.join(marketingDir, 'features.html'), 'Astro features');
    const split = await createServer({
      distDir,
      marketingDir,
      siteUrl: 'https://app.example.org',
      clientConfig: { marketingUrl: 'http://localhost' },
      backend: fakeBackend,
    });
    await new Promise<void>((resolve) => split.listen(0, '127.0.0.1', resolve));
    try {
      const port = (split.address() as AddressInfo).port;
      const request = (host: string, route: string) =>
        fetch(`http://${host}:${port}${route}`, { redirect: 'manual' });
      expect(await (await request('localhost', '/')).text()).toBe('Astro home');
      expect(await (await request('localhost', '/features')).text()).toBe('Astro features');
      expect((await request('localhost', '/P/AB-123')).headers.get('location')).toBe(
        'https://app.example.org/products/view/ab-123'
      );
      for (const route of ['/login?redirect=%2Faccount', '/invite/abc']) {
        expect((await request('localhost', route)).headers.get('location')).toBe(
          'https://app.example.org' + route
        );
      }
      expect(await (await request('127.0.0.1', '/')).text()).toContain('id="root"');
      const sitemap = await (await request('127.0.0.1', '/sitemap.xml')).text();
      expect(sitemap).toContain('https://app.example.org/privacy');
      expect(sitemap).not.toContain('/features');
      expect(sitemap).not.toContain('/contact');
      expect((await request('127.0.0.1', '/features')).headers.get('location')).toBe(
        'http://localhost/features'
      );
    } finally {
      split.close();
    }
  });
});
