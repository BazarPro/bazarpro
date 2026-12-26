import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { UNSAFE_NavigationContext } from 'react-router-dom';
import { ConfirmDialog } from '../components/ui/confirm-dialog';

/**
 * Asks before unsaved changes are lost: links and buttons of the app, the browser's back
 * button and closing the tab. The router without data routes has no blocker of its own, so
 * this stands in front of its `push`. Render `dialog`; call `allow` before leaving on
 * purpose, e.g. after saving.
 */
export function useLeaveWarning(dirty: boolean): { dialog: ReactNode; allow: () => void } {
  const { t } = useTranslation('seller');
  const { navigator } = useContext(UNSAFE_NavigationContext);
  const [leave, setLeave] = useState<(() => void) | null>(null);
  const allowed = useRef(false);
  // A second entry for this page: "back" first leads here, where it can be asked about
  const entryAdded = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    allowed.current = false;
    const push = navigator.push;
    navigator.push = (...args) => {
      if (allowed.current) push(...args);
      else setLeave(() => () => push(...args));
    };
    const addEntry = () => window.history.pushState(window.history.state, '');
    if (!entryAdded.current) {
      addEntry();
      entryAdded.current = true;
    }
    const onBack = () => {
      if (allowed.current) return;
      addEntry();
      // Past the entry added here and the page itself
      setLeave(() => () => window.history.go(-2));
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      if (!allowed.current) event.preventDefault();
    };
    window.addEventListener('popstate', onBack);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      navigator.push = push;
      window.removeEventListener('popstate', onBack);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty, navigator]);

  return {
    allow: () => {
      allowed.current = true;
    },
    dialog: (
      <ConfirmDialog
        open={leave !== null}
        onOpenChange={(open) => !open && setLeave(null)}
        title={t('form.leaveTitle')}
        description={t('form.leaveText')}
        confirmLabel={t('form.leave')}
        onConfirm={() => {
          allowed.current = true;
          leave?.();
        }}
        destructive
      />
    ),
  };
}
