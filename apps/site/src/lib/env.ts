import { createElement } from 'react';
import type { MarketingEnv, MarketingLinkProps } from '@app/components/marketing/marketingEnv';
import type { Locale } from '@app/shared/constants';
import { localizedPath } from '@app/shared/localizedRoutes';
import { APP_URL } from './config';

const PlainLink = ({ to, ...props }: MarketingLinkProps) =>
  createElement('a', { href: to, ...props });

/**
 * What the marketing pages get on the site: no session and no flags, so the start buttons
 * name the way in for visitors and lead to /start/… of the app, which decides on arrival.
 * Pages of the site in the page's language, pages of the app on the app's domain.
 */
export function siteEnv(locale: Locale, appUrl: string = APP_URL): MarketingEnv {
  return {
    isAuthenticated: false,
    registrationOpen: true,
    isDemoMode: false,
    page: (path) => localizedPath(path, locale),
    app: (path) => `${appUrl}${path}`,
    Link: PlainLink,
    navigate: (to) => window.location.assign(to),
  };
}
