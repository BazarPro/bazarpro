import {
  createContext,
  createElement,
  useContext,
  type AnchorHTMLAttributes,
  type ComponentType,
} from 'react';

/**
 * What components shared by the app and the static marketing site (apps/site, #68) need to
 * link: the bazaar list of the start page and the contact form. The app fills it from its
 * router (AppMarketingProvider), the site with plain links into the app.
 */
export interface MarketingEnv {
  /** Address of a marketing page in the language shown, e.g. `/features` → `/en/features` */
  page: (path: string) => string;
  /** Address of a page of the app, e.g. `/bazaars` */
  app: (path: string) => string;
  /** Renders a link to an address from `page` or `app` */
  Link: ComponentType<MarketingLinkProps>;
  /** Goes to an address from `page` or `app`, e.g. after a search form */
  navigate: (to: string) => void;
}

export interface MarketingLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
}

const PlainLink = ({ to, ...props }: MarketingLinkProps) =>
  createElement('a', { href: to, ...props });

const identity = (path: string) => path;

const assign = (to: string) => window.location.assign(to);

/** Without provider: plain links. */
const DEFAULT_ENV: MarketingEnv = {
  page: identity,
  app: identity,
  Link: PlainLink,
  navigate: assign,
};

const MarketingContext = createContext<MarketingEnv>(DEFAULT_ENV);

export const MarketingProvider = MarketingContext.Provider;

export function useMarketing(): MarketingEnv {
  return useContext(MarketingContext);
}
