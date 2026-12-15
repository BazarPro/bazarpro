import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { getCurrentPath, pushHistory } from '../lib/navigation-history';
import { useAuthState } from '../lib/api/react';
import { useUserRole } from './UserRoleContext';
import { isStartPath } from '../lib/startTargets';
import { splitLocalePrefix } from '../shared/localizedRoutes';
import { isRolelessPath } from '../lib/publicPaths';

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
        : !isRolelessPath(location.pathname);
    pushHistory(getCurrentPath(location), trackRole ? role : null);
  }, [location, role, isAuthenticated]);

  return <>{children}</>;
}
