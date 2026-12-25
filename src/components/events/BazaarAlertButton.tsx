import { Bell, BellRing } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BazaarSearchState } from '../../hooks/useBazaarSearch';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import type { Doc } from '../../lib/api/types';
import { lazyDialog } from '../../lib/lazyPage';
import { Button } from '../ui/button';

const BazaarAlertDialog = lazyDialog(() => import('./BazaarAlertDialog'), 'BazaarAlertDialog');

/** The search as mails about new registrations (#445), above the results. */
export function BazaarAlertButton<E extends Doc<'events'>>({
  search,
}: {
  search: BazaarSearchState<E>;
}) {
  const { t } = useTranslation('events');
  const alert = useQuery(api.bazaarAlerts.getMine, {});
  const [open, setOpen] = useState(false);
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
