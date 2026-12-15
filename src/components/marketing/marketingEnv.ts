import {
  createContext,
  createElement,
  useContext,
  type AnchorHTMLAttributes,
  type ComponentType,
} from 'react';

/**
 * What the marketing pages (landing, features, pricing, …) need from their surroundings.
 * The app fills it from the router, the session and the feature flags
 * (AppMarketingProvider); the static marketing site (apps/site, #68) fills it with plain
 * links into the app, as it knows neither the session nor the flags.
 */
export interface MarketingEnv {
  /** Signed in: the start buttons read "Meine Basare" instead of "Basar organisieren" */
  isAuthenticated: boolean;
  /** Admin → Funktionen; off, the seller button reads "Anmelden" (#334) */
  registrationOpen: boolean;
  /** On the demo instance the demo button leads to its login, not to the demo */
  isDemoMode: boolean;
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

/** Without provider: plain links, nobody signed in, everything switched on. */
const DEFAULT_ENV: MarketingEnv = {
  isAuthenticated: false,
  registrationOpen: true,
  isDemoMode: false,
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
