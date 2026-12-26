import { Bell, BellRing } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { BazaarSearchState } from '../../hooks/useBazaarSearch';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import type { Doc } from '../../lib/api/types';
import { lazyDialog } from '../../lib/lazyPage';
import { ALERT_PARAM, alertAfterLogin } from '../../lib/bazaarAlertPath';
import { Button } from '../ui/button';

const BazaarAlertDialog = lazyDialog(() => import('./BazaarAlertDialog'), 'BazaarAlertDialog');

/** The search as mails about new bazaars (#445), above the results or where there are none. */
export function BazaarAlertButton<E extends Doc<'events'>>({
  search,
}: {
  search: BazaarSearchState<E>;
}) {
  const { t } = useTranslation('events');
  const alert = useQuery(api.bazaarAlerts.getMine, {});
  const [params, setParams] = useSearchParams();
  // A visitor pressed the button on /bazaars and signed in for it
  const asked = params.has(ALERT_PARAM);
  const [opened, setOpened] = useState(false);
  const open = opened || asked;
  const setOpen = (next: boolean) => {
    setOpened(next);
    if (next || !asked) return;
    setParams(
      (previous) => {
        const rest = new URLSearchParams(previous);
        rest.delete(ALERT_PARAM);
        return rest;
      },
      { replace: true }
    );
  };
  if (alert === undefined) return null;
  const saved = alert?.enabled ? { place: alert.place, km: alert.radiusKm } : undefined;
  return (
    <>
      <Button
        variant="outline"
        className="rounded-full"
        onClick={() => setOpen(true)}
        aria-label={saved && t('alert.buttonOnLabel', saved)}
      >
        {saved ? <BellRing className="text-primary" /> : <Bell />}
        {saved ? t('alert.buttonOn', saved) : t('alert.button')}
      </Button>
      <BazaarAlertDialog
        open={open}
        onOpenChange={setOpen}
        alert={alert}
        // The own location stays on the device
        searched={{
          place: search.query && !search.unknown ? (search.origin?.label ?? '') : '',
          radiusKm: search.radius,
          here: !search.query && !!search.origin,
        }}
      />
    </>
  );
}

/** The same for visitors (#487): the mails need an account, the search waits meanwhile. */
export function BazaarAlertSignIn({ hint = false }: { hint?: boolean }) {
  const { t } = useTranslation('events');
  const [params] = useSearchParams();
  return (
    <>
      <Button
        variant="outline"
        className="h-auto min-h-10 max-w-full whitespace-normal rounded-full"
        asChild
      >
        <Link to={alertAfterLogin(params)}>
          <Bell />
          {t('alert.buttonGuest')}
        </Link>
      </Button>
      {hint && <p className="text-xs text-muted-foreground">{t('alert.guestHint')}</p>}
    </>
  );
}
