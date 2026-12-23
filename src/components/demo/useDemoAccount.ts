import { useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useUserRole } from '../../context/UserRoleContext';
import { useAuthActions } from '../../lib/api/react';
import type { DemoOverview } from './demoPhases';

type Account = DemoOverview['accounts'][number];

const AUTH_PAGE = /^\/(login|register)$/;
const OPEN_TIMEOUT_MS = 5000;

/** Signs in as a demo account and opens the page of the bazaar that fits its role. */
export function useDemoAccount(eventId: string | undefined) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { setRoleOnly } = useUserRole();
  const { switchDemoAccount, signOut } = useAuthActions();

  const publicPage = eventId ? `/public-events/${eventId}` : '/';
  const shownPath = useRef(pathname);
  useEffect(() => {
    shownPath.current = pathname;
  }, [pathname]);

  const isOn = (path: string, base: string) =>
    path === base || (base !== '/' && path.startsWith(`${base}/`));
  // Already on such a page: stay, to compare the same page between the roles
  const open = (base: string) => {
    if (!isOn(shownPath.current, base)) navigate(base);
  };
  /**
   * Opens a page everyone may see and waits for it: the old page stays until the next one has
   * loaded, although the address is already another one. Would the account change meanwhile, a
   * page of the team would send to the login, and the login to the start page.
   */
  const openPublic = async (base: string) => {
    open(base);
    const end = Date.now() + OPEN_TIMEOUT_MS;
    while (!isOn(shownPath.current, base) && Date.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };

  return {
    async switchTo(account: Account, target?: string) {
      const team = account.role === 'organizer' || account.role === 'helper';
      const manages = team || (!eventId && account.organizes);
      if (account.role !== 'admin' && !manages) {
        await openPublic(target ?? publicPage);
        await switchDemoAccount(account._id);
        setRoleOnly('participant');
        return;
      }
      if (AUTH_PAGE.test(shownPath.current)) await openPublic(publicPage);
      await switchDemoAccount(account._id);
      setRoleOnly(manages ? 'organizer' : 'administrator');
      const teamPage = eventId ? `/events/view/${eventId}` : '/my-events';
      open(target ?? (manages ? teamPage : '/admin'));
    },
    /** As a visitor, or to the login where an account needs its password. */
    async leave(target?: string) {
      await openPublic(publicPage);
      await signOut();
      if (target) navigate(target);
    },
  };
}
