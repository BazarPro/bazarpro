import type { APIRoute } from 'astro';
import { APP_URL, SITE_URL } from '../lib/config';
import { siteRobotsTxt } from '../lib/robots';

export const GET: APIRoute = () =>
  new Response(siteRobotsTxt(SITE_URL, APP_URL), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
