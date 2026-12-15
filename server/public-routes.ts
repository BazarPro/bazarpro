// Public pages without event or product data; listed in the sitemap.
import { DEFAULT_LOCALE } from '../src/shared/constants.ts';
import {
  isLocalizedRoute,
  localizedPath,
  MARKETING_ROUTES,
  splitLocalePrefix,
} from '../src/shared/localizedRoutes.ts';

/** Impressum, Datenschutz, AGB: texts come from the backend. */
export const LEGAL_ROUTES = ['/privacy', '/terms', '/imprint'];

export const STATIC_PUBLIC_ROUTES = ['/', '/contact', ...LEGAL_ROUTES];

export type InstanceMode = 'platform' | 'single';

export function parseInstanceMode(value: string | undefined): InstanceMode {
  return value === 'single' ? 'single' : 'platform';
}

/** A page of the marketing site (apps/site) in any language, which the app does not have. */
export function isMarketingPath(pathname: string): boolean {
  return MARKETING_ROUTES.includes(splitLocalePrefix(pathname).path);
}

/**
 * The one address of a page with an address per language, when the request used
 * another spelling (`/Features/`, `/EN`, `/en/`); null when it is already that address
 * or no such page. Canonical links name it too, a redirect also merges the signals.
 */
export function canonicalLocalizedPath(pathname: string): string | null {
  const { locale, path } = splitLocalePrefix(pathname);
  const route = path.toLowerCase();
  if (route === '/labels')
    return localizedPath('/features', locale ?? DEFAULT_LOCALE) + '#universal-labels';
  if (!isLocalizedRoute(route)) return null;
  const canonical = localizedPath(route, locale ?? DEFAULT_LOCALE);
  return canonical === pathname ? null : canonical;
}
