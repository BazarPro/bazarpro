import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/button';
import { InfoTip } from '../../../components/ui/info-tip';
import { Label } from '../../../components/ui/label';
import { Skeleton } from '../../../components/ui/skeleton';
import { Switch } from '../../../components/ui/switch';
import { api } from '../../../lib/api/functions';
import { useMutation, useQuery } from '../../../lib/api/react';
import { getUserFacingErrorMessage } from '../../../lib/errors';
import { lazyDialog } from '../../../lib/lazyPage';

const BazaarAlertDialog = lazyDialog(
  () => import('../../../components/events/BazaarAlertDialog'),
  'BazaarAlertDialog'
);

/** Mails about new registrations nearby (#445): a switch once a place is saved. */
export function NearbyNotificationRow() {
  const { t } = useTranslation(['account', 'events']);
  const alert = useQuery(api.bazaarAlerts.getMine, {});
  const setEnabled = useMutation(api.bazaarAlerts.setEnabled).withOptimisticUpdate(
    (store, { enabled }) => {
      const current = store.getQuery(api.bazaarAlerts.getMine, {});
      if (current) store.setQuery(api.bazaarAlerts.getMine, {}, { ...current, enabled });
    }
  );
  const [open, setOpen] = useState(false);
  if (alert === undefined) return <Skeleton className="h-6 w-full" />;
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <Label htmlFor="notify-nearby" className="cursor-pointer font-medium leading-snug">
            {t('notifications.categories.nearby.title')}
          </Label>
          <InfoTip>{t('notifications.categories.nearby.description')}</InfoTip>
        </div>
        {alert && (
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
            {t('events:alert.buttonOn', { place: alert.place, km: alert.radiusKm })}
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="rounded-sm font-medium text-primary outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring"
            >
              {t('notifications.categories.nearby.change')}
            </button>
          </p>
        )}
      </div>
      {alert ? (
        <Switch
          id="notify-nearby"
          checked={alert.enabled}
          onCheckedChange={(enabled) =>
            setEnabled({ enabled: !!enabled }).catch((error) =>
              toast.error(getUserFacingErrorMessage(error))
            )
          }
        />
      ) : (
        <Button id="notify-nearby" variant="outline" size="sm" onClick={() => setOpen(true)}>
          {t('notifications.categories.nearby.choose')}
        </Button>
      )}
      <BazaarAlertDialog open={open} onOpenChange={setOpen} alert={alert} />
    </div>
  );
}
