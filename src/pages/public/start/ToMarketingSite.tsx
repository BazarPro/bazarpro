import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { PageSkeleton } from '../../../components/ui/loading';
import { storedLocale } from '../../../i18n';
import { useAuthState } from '../../../lib/api/react';
import { useDisconnected } from '../../../lib/offlineMode';
import { runtimeConfig } from '../../../lib/runtimeConfig';
import { startsWithLogin } from '../../../lib/startsWithLogin';
import { DEFAULT_LOCALE } from '../../../shared/constants';
import { localizedPath, splitLocalePrefix } from '../../../shared/localizedRoutes';

/**
 * `/` of the app for visitors: the landing page is on the marketing site, in the language of
 * the address or the one chosen. The installed app and a device without connection get the
 * login instead. Replaces itself, so the browser's "back" does not lead into it again.
 */
export function ToMarketingSite() {
  const { isLoading } = useAuthState();
  const disconnected = useDisconnected();
  const navigate = useNavigate();
  // `key` too: signing out on `/` opens `/` once more while this already leads on, and
  // without another redirect the page would stay empty
  const { key, pathname } = useLocation();
  const toLogin = startsWithLogin() || disconnected;

  useEffect(() => {
    if (toLogin) {
      void navigate('/login', { replace: true });
      return;
    }
    // A signed-in user is not known as one yet
    if (isLoading) return;
    const locale = splitLocalePrefix(pathname).locale ?? storedLocale() ?? DEFAULT_LOCALE;
    window.location.replace(runtimeConfig.marketingUrl + localizedPath('/', locale));
  }, [key, pathname, toLogin, isLoading, navigate]);

  return <PageSkeleton />;
}
