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
