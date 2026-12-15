import { useMemo, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useFeatureFlags } from '../../hooks/useFeatureFlags';
import { useTranslation } from 'react-i18next';
import { currentLocale } from '../../i18n';
import { localizedPath } from '../../shared/localizedRoutes';
import { useAuthState } from '../../lib/api/react';
import { MarketingProvider, type MarketingLinkProps } from './marketingEnv';

function RouterLink(props: MarketingLinkProps) {
  return <Link {...props} />;
}

const identity = (path: string) => path;

/** The marketing pages inside the app: links through the router, the session and flags live. */
export function AppMarketingProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuthState();
  // While the flags load, registration counts as open, so the buttons do not flicker
  const { isDemoMode, isRegistrationEnabled } = useFeatureFlags();
  // Re-renders when the language changes, so the links follow it
  useTranslation();
  const locale = currentLocale();
  const navigate = useNavigate();
  const value = useMemo(
    () => ({
      isAuthenticated,
      registrationOpen: isRegistrationEnabled,
      isDemoMode,
      page: (path: string) => localizedPath(path, locale),
      app: identity,
      Link: RouterLink,
      navigate: (to: string) => navigate(to),
    }),
    [isAuthenticated, isRegistrationEnabled, isDemoMode, locale, navigate]
  );
  return <MarketingProvider value={value}>{children}</MarketingProvider>;
}
