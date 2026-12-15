/**
 * Addresses of the site and of the app, set when the site is built (Dockerfile, review apps).
 * `PUBLIC_`: islands in the browser read them too.
 */
function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/** The app (sign-in, bazaars, legal texts), on its own domain since #68 */
export const APP_URL = withoutTrailingSlash(
  import.meta.env.PUBLIC_APP_URL ?? 'https://app.bazarpro.de'
);

/** The address of this site, from `site` in astro.config.mjs */
export const SITE_URL = withoutTrailingSlash(import.meta.env.SITE ?? 'https://bazarpro.de');

function hostOf(value: string | undefined): string {
  if (!value) return '';
  try {
    return /^https?:\/\//.test(value) ? new URL(value).hostname : value.replace(/\/+$/, '');
  } catch {
    return value;
  }
}

/**
 * Plausible as in the app (src/lib/plausible.ts): the same site for both hosts, so the way
 * from the site into the app stays one funnel. Off unless both values are set at build time;
 * the switch in the app's admin settings needs the API, which the static pages do without.
 */
const plausibleDomain = hostOf(import.meta.env.PUBLIC_PLAUSIBLE_DOMAIN);
const plausibleApiHost = withoutTrailingSlash(import.meta.env.PUBLIC_PLAUSIBLE_API_HOST ?? '');
export const PLAUSIBLE =
  plausibleDomain && plausibleApiHost
    ? { domain: plausibleDomain, apiHost: plausibleApiHost }
    : null;

/**
 * The backend the islands ask (upcoming bazaars, contact form): the app's, under `/api`.
 * It must allow this site's origin (APP_ORIGINS of the backend).
 */
export const API_URL = withoutTrailingSlash(import.meta.env.PUBLIC_API_URL ?? APP_URL);
