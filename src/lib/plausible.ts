import { api } from './api/functions';
import { resolvePlausible, type StoredPlausibleSettings } from './analyticsConfig';
import type { ApiClient } from './api/client';
import { runtimeConfig } from './runtimeConfig';
import { APP_ROUTES } from '../shared/appRoutes';

/**
 * Only the configured site is tracked, never previews or other domains: the domain in
 * Plausible, or the address this instance is configured with. The app at app.bazarpro.de
 * counts into the site bazarpro.de, so the way from the marketing site stays one visit.
 */
export function isTrackedHost(host: string, domain: string, siteUrl?: string): boolean {
  if (host === domain || host === `www.${domain}`) return true;
  return !!siteUrl && URL.canParse(siteUrl) && new URL(siteUrl).hostname === host;
}

/** Pages anyone can open: their ids stay, so the visits of each bazaar can be told apart. */
const PUBLIC_ID_ROUTES = /^\/(public-events|products\/view|p)\//;
const ID_ROUTES = APP_ROUTES.filter(
  (route) => route.includes('/:') && !PUBLIC_ID_ROUTES.test(route)
).map((route) => ({
  route,
  pattern: new RegExp(`^${route.replace(/:[^/]+/g, '[^/]+')}/?$`, 'i'),
}));
const CAMPAIGN_PARAMETERS = /^(utm_\w+|ref|source)$/;

/**
 * The address as Plausible gets it: the route instead of ids and invitation tokens
 * (`/events/view/:eventId`), and of the query only what names a campaign; the rest holds
 * reset codes, places searched for and the like. Addresses of other sites stay as they are.
 */
export function trackedUrl(address: string, origin: string): string {
  if (!URL.canParse(address)) return address;
  const url = new URL(address);
  if (url.origin !== origin) return address;
  const match = ID_ROUTES.find(({ pattern }) => pattern.test(url.pathname));
  const query = new URLSearchParams(
    [...url.searchParams].filter(([name]) => CAMPAIGN_PARAMETERS.test(name))
  ).toString();
  return origin + (match?.route ?? url.pathname) + (query ? `?${query}` : '');
}

/**
 * Starts Plausible once the admin settings are known (they can switch analytics on or
 * off without a restart). If the backend cannot be reached, the server values apply.
 */
export const initPlausible = async (client: ApiClient) => {
  let stored: StoredPlausibleSettings | undefined;
  try {
    stored = (await client.query(api.instance.getConfig, {})).plausible;
  } catch {
    // keep the server values
  }
  const target = resolvePlausible(stored);
  if (!target || !isTrackedHost(window.location.hostname, target.domain, runtimeConfig.siteUrl))
    return;

  const { init } = await import('@plausible-analytics/tracker');
  init({
    domain: target.domain,
    endpoint: `${target.apiHost}/api/event`,
    // Pageviews are captured automatically, including client-side navigation
    autoCapturePageviews: true,
    transformRequest: (payload) => ({
      ...payload,
      u: trackedUrl(payload.u, window.location.origin),
      r: payload.r && trackedUrl(payload.r, window.location.origin),
    }),
  });
};
