import type { APIRoute } from 'astro';
import { MARKETING_PAGES } from '../marketing/marketingHeads';
import { buildSitemap } from '../../../../server/sitemap';
import { SITE_URL } from '../lib/config';

/**
 * The pages of this site in every language, with hreflang, as the app's sitemap lists them
 * (server/sitemap.ts). Bazaars, articles and legal texts stay in the app's sitemap.
 */
export const GET: APIRoute = () =>
  new Response(
    buildSitemap(SITE_URL, [], [], {
      staticRoutes: [...MARKETING_PAGES],
    }),
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } }
  );
