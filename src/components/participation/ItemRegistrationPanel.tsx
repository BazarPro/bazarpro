import { useState } from 'react';
import { Package } from 'lucide-react';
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
import { Meter } from './Meter';
import { RegistrationBar } from './RegistrationBar';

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
    <RegistrationBar
      title={t('itemRegistrationPanel.title')}
      testId="item-registration-panel"
      tone={open ? 'open' : 'closed'}
      statusText={t(open ? 'itemRegistrationPanel.open' : 'itemRegistrationPanel.closed')}
      statusDetail={detail}
      controls={
        canSwitch
          ? {
              open,
              saving: isSaving,
              toggle,
              label: t(open ? 'itemRegistrationPanel.close' : 'itemRegistrationPanel.reopen'),
              action: t(
                open ? 'itemRegistrationPanel.closeShort' : 'itemRegistrationPanel.reopenShort'
              ),
              edit: t('itemRegistrationPanel.edit'),
              href: `/events/view/${event._id}/settings?tab=items`,
            }
          : undefined
      }
    >
      {maxItemsTotal ? (
        <div className="max-sm:w-full">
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
      ) : null}
    </RegistrationBar>
  );
}
