import { useQueryResult, useAuthState } from '../lib/api/react';
import { useEffect, useRef } from 'react';
import { useUserRole } from '../context/UserRoleContext';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api/functions';

const BROWSE_EVENTS_PATH = '/browse-events';
/** After login: the overview of the role (src/pages/dashboard) */
const OVERVIEW_PATH = '/';

/**
 * Sets the role after login: "organizer" with a bazaar of one's own that is coming, running or
 * just over, "participant" for everybody else, helpers too. True once that is decided; the
 * login page then leads to the overview.
 */
export function useRedirectAfterLogin(): boolean {
  const { isAuthenticated } = useAuthState();
  const { setRoleOnly } = useUserRole();
  const hasShownToast = useRef(false);
  const { t } = useTranslation('auth');
  const { value: access, failed } = useQueryResult(
    api.instance.getMyAccess,
    isAuthenticated ? {} : 'skip'
  );
  const decided = !!isAuthenticated && (access !== undefined || failed);
  const organizes = !!access?.organizes;

  useEffect(() => {
    if (decided) {
      setRoleOnly(organizes ? 'organizer' : 'participant');
      if (!hasShownToast.current) {
        // One id: the hook can run in two places at once (login page and overview)
        toast.success(t('signedIn'), { id: 'signed-in' });
        hasShownToast.current = true;
      }
    } else if (!isAuthenticated) {
      hasShownToast.current = false;
    }
  }, [decided, organizes, isAuthenticated, setRoleOnly, t]);

  return decided;
}

export { BROWSE_EVENTS_PATH, OVERVIEW_PATH };
