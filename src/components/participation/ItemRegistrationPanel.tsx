import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, LockOpen, Package, Settings2 } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import type { Doc } from '../../lib/api/types';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { formatDateTimeDE } from '../../lib/utils';
import { useNowPassing } from '../../hooks/useNowPassing';
import {
  getItemRegistrationState,
  getRegistrationState,
  itemRegistrationClosesAt,
  resolveEventFeatures,
} from '../../shared/eventFeatures';
import { Button } from '../ui/button';
import { Meter } from './Meter';
import { StatusDot } from './StatusDot';

/**
 * Until when sellers can announce items (#331), in one slim bar above the items, like the
 * registration of the sellers on their page: the state, the places for items taken and the
 * organizer's switch.
 */
export function ItemRegistrationPanel({
  event,
  canSwitch,
}: {
  event: Pick<Doc<'events'>, '_id' | 'features' | 'startDate' | 'endDate' | 'sellerLogistics'> & {
    /** Places for items left on the whole market; sent with `maxItemsTotal` */
    itemPlacesLeft?: number;
  };
  /** Only the organizer opens and closes it */
  canSwitch: boolean;
}) {
  const { t } = useTranslation('organizer');
  const setItemRegistrationOpen = useMutation(api.events.setItemRegistrationOpen);
  const [isSaving, setIsSaving] = useState(false);
  const now = useNowPassing([itemRegistrationClosesAt(event), event.endDate]);
  if (event.endDate < now) return null;

  const { open, closesAt } = getItemRegistrationState(event, now);
  const detail = open
    ? t('itemRegistrationPanel.until', { time: formatDateTimeDE(closesAt) })
    : closesAt <= now
      ? t('itemRegistrationPanel.since', { time: formatDateTimeDE(closesAt) })
      : t('itemRegistrationPanel.closedHint');

  const { maxItemsTotal } = resolveEventFeatures(event);
  const itemsLeft = event.itemPlacesLeft;
  // Sellers cannot join without being able to announce items: closing ends that too
  const sellersToo = open && getRegistrationState(event, now).open;

  const toggle = async () => {
    setIsSaving(true);
    try {
      await setItemRegistrationOpen({ eventId: event._id, open: !open });
      toast.success(
        t(
          !open
            ? 'itemRegistrationPanel.openedToast'
            : sellersToo
              ? 'itemRegistrationPanel.closedWithSellersToast'
              : 'itemRegistrationPanel.closedToast'
        )
      );
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section
      aria-label={t('itemRegistrationPanel.title')}
      data-testid="item-registration-panel"
      className="flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-xl sm:gap-x-6 border bg-card px-4 py-3 text-sm shadow-xs sm:px-5"
    >
      <div className="flex min-w-0 items-center gap-2 max-sm:flex-1">
        <StatusDot tone={open ? 'open' : 'closed'} />
        <span>
          <span className="font-semibold">
            {t(open ? 'itemRegistrationPanel.open' : 'itemRegistrationPanel.closed')}
          </span>
          {/* Phones: the time on a line of its own */}
          <span className="text-muted-foreground max-sm:block">
            <span className="max-sm:hidden"> · </span>
            {detail}
          </span>
        </span>
      </div>
      {!!maxItemsTotal && (
        <div className="max-sm:order-last max-sm:w-full">
          {itemsLeft !== undefined ? (
            <Meter
              icon={<Package className="size-4" />}
              taken={Math.max(0, maxItemsTotal - itemsLeft)}
              limit={maxItemsTotal}
              unit={t('itemRegistrationPanel.items')}
              label={t('itemRegistrationPanel.places')}
              leftText={t('itemRegistrationPanel.left', { count: itemsLeft })}
              fullText={t('itemRegistrationPanel.noneLeft')}
              testId="item-places"
            />
          ) : (
            <div className="flex items-center gap-2" data-testid="item-places">
              <Package className="size-4 text-muted-foreground" />
              {t('itemRegistrationPanel.limit', { count: maxItemsTotal })}
            </div>
          )}
        </div>
      )}
      {canSwitch && (
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={isSaving}
            onClick={() => void toggle()}
            aria-label={t(open ? 'itemRegistrationPanel.close' : 'itemRegistrationPanel.reopen')}
          >
            {open ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
            {t(open ? 'itemRegistrationPanel.closeShort' : 'itemRegistrationPanel.reopenShort')}
          </Button>
          <Button asChild variant="ghost" size="icon" className="size-8">
            <Link
              to={`/events/view/${event._id}/settings?tab=items`}
              aria-label={t('itemRegistrationPanel.edit')}
              title={t('itemRegistrationPanel.edit')}
            >
              <Settings2 className="size-4" />
            </Link>
          </Button>
        </div>
      )}
    </section>
  );
}
