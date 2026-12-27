import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { getCurrentPath, pushHistory } from '../lib/navigation-history';
import { useAuthState } from '../lib/api/react';
import { useUserRole } from './UserRoleContext';
import { isStartPath } from '../lib/startTargets';
import { splitLocalePrefix } from '../shared/localizedRoutes';
import { isRolelessPath } from '../lib/publicPaths';

export function NavigationHistoryProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const { role } = useUserRole();
  const { isAuthenticated } = useAuthState();

  const last = useRef<{ key: string; path: string }>(undefined);

  useEffect(() => {
    const path = getCurrentPath(location);
    // A search typed letter by letter replaces its address: "back" must not retrace the letters
    const replaced =
      navigationType === 'REPLACE' && last.current?.key !== location.key
        ? last.current?.path
        : undefined;
    last.current = { key: location.key, path };
    // A start route passes the visitor on at once; "back" must not lead into it again
    if (isStartPath(splitLocalePrefix(location.pathname).path)) return;
    // `/` is the overview of the role for signed-in users, so "back" can lead there
    const trackRole =
      splitLocalePrefix(location.pathname).path === '/'
        ? isAuthenticated
        : !isRolelessPath(location.pathname);
    pushHistory(path, trackRole ? role : null, replaced);
  }, [location, navigationType, role, isAuthenticated]);

  return <>{children}</>;
}
