import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { getCurrentPath, pushHistory } from '../lib/navigation-history';
import { useAuthState } from '../lib/api/react';
import { useUserRole } from './UserRoleContext';
import { isStartPath } from '../lib/startTargets';
import { splitLocalePrefix, SEARCH_PAGE_ROUTES } from '../shared/localizedRoutes';

/** Pages of no role: they go into the global history only. */
function isPublicPath(fullPath: string) {
  const pathname = splitLocalePrefix(fullPath).path;
  return (
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/password-reset-request') ||
    pathname.startsWith('/features') ||
    pathname.startsWith('/labels') ||
    pathname.startsWith('/bazaars') ||
    pathname.startsWith('/pricing') ||
    pathname.startsWith('/about') ||
    SEARCH_PAGE_ROUTES.includes(pathname) ||
    pathname.startsWith('/contact') ||
    pathname.startsWith('/privacy') ||
    pathname.startsWith('/terms') ||
    pathname.startsWith('/imprint') ||
    pathname.startsWith('/public-events') ||
    pathname.startsWith('/products/view')
  );
}

export function NavigationHistoryProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { role } = useUserRole();
  const { isAuthenticated } = useAuthState();

  useEffect(() => {
    // A start route passes the visitor on at once; "back" must not lead into it again
    if (isStartPath(splitLocalePrefix(location.pathname).path)) return;
    // `/` is the overview of the role for signed-in users, so "back" can lead there
    const trackRole =
      splitLocalePrefix(location.pathname).path === '/'
        ? isAuthenticated
        : !isPublicPath(location.pathname);
    pushHistory(getCurrentPath(location), trackRole ? role : null);
  }, [location, role, isAuthenticated]);

  return <>{children}</>;
}
