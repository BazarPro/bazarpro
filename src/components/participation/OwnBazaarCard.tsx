import { VolunteerCardLines } from '../helpers/VolunteerSignup';
import { SlotCardLines } from '../slots/SellerSlots';
import {
  Ban,
  Check,
  Clock,
  LogOut,
  Megaphone,
  MessageSquareText,
  PackageCheck,
  PackageOpen,
  PackagePlus,
  Printer,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import { useMutation, useOptionalQuery, useQuery } from '../../lib/api/react';
import type { Doc, Exclusion } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { describeSellerSchedule } from '../../lib/sellerFees';
import { cn, formatDateDE } from '../../lib/utils';
import { useNowPassing } from '../../hooks/useNowPassing';
import { itemRegistrationClosesAt, resolveEventFeatures } from '../../shared/eventFeatures';
import { isEventOver } from '../../shared/eventPhase';
import { BazaarResultCard } from '../events/BazaarSearch';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { ConfirmDialog } from '../ui/confirm-dialog';
import { itemRegistrationText } from './itemRegistrationText';

const LEFTOVERS_BEFORE = 7 * 24 * 60 * 60 * 1000;

/**
 * A bazaar the seller joined, in the same card as the search results: below the date and
 * place what matters to them there, news first, then their items and hand-in time. The
 * one button leads to the items; labels and leaving sit beside it.
 */
export function OwnBazaarCard({
  event,
  exclusion,
  unreadMessages = 0,
  onPrintLabels,
  onboardingId,
  categories,
  from = '/',
}: {
  event: Doc<'events'>;
  categories?: readonly Doc<'categories'>[];
  /** The organizer took the seller out: no leaving, the notice is on the bazaar page */
  exclusion?: Exclusion;
  /** New messages of the organizer; they are shown on the bazaar page */
  unreadMessages?: number;
  onPrintLabels: (event: Doc<'events'>) => void;
  onboardingId?: string;
  /** Where the bazaar page leads back to */
  from?: string;
}) {
  const { t } = useTranslation('events');
  const productCount = useQuery(api.events.getMyProductCountForEvent, { eventId: event._id });
  const statuses = useOptionalQuery(api.eventProducts.getMyEventProductStatuses, {
    eventId: event._id,
  });
  const taking = (statuses ?? []).filter(({ status }) => status !== 'rejected');
  const accepted = taking.filter(({ status }) => status !== 'announced').length;
  const sellerNumber = useQuery(
    api.sellerNumbers.getMySellerNumber,
    exclusion ? 'skip' : { eventId: event._id }
  );
  const teamNote = useOptionalQuery(api.sellerNotes.getMine, { eventId: event._id });
  const leaveEvent = useMutation(api.events.leaveEvent);
  // Donating, or somebody else picking up (#491): time to think of it shortly before
  const leftoversFrom = event.startDate - LEFTOVERS_BEFORE;
  const now = useNowPassing([leftoversFrom, itemRegistrationClosesAt(event), event.endDate]);
  const over = isEventOver(event, now);
  const asksForLeftovers =
    !!productCount && !exclusion && now >= leftoversFrom && !resolveEventFeatures(event).directSale;

  const handleLeave = async () => {
    try {
      await leaveEvent({ eventId: event._id });
      toast.success(t('search.left', { event: event.title }));
    } catch (error) {
      console.error(error);
      const description = getUserFacingErrorMessage(error, {
        fallback: t('search.unknownError'),
      });
      toast.error(t('search.leaveFailed'), { description });
    }
  };

  // Only what is still to come: a hand-in already over is no news on the card
  const schedule = describeSellerSchedule(event).rows.filter((row) => row.until >= Date.now());
  const page = `/public-events/${event._id}`;
  const products = { filterEvent: event._id };
  const line = 'flex items-start gap-2';
  // Links in the card lie above its link to the bazaar page
  const link = 'relative z-10 font-medium hover:underline';

  return (
    <div data-onboarding-id={onboardingId} className="h-full">
      <BazaarResultCard
        found={{ event }}
        categories={categories}
        from={from}
        badge={
          exclusion ? (
            <Badge variant="danger">
              <Ban /> {t('search.excluded')}
            </Badge>
          ) : (
            <Badge variant="success">
              <Check /> {t('search.registered')}
              {sellerNumber ? ` · ${t('search.sellerNumber', { number: sellerNumber })}` : ''}
            </Badge>
          )
        }
        status={
          // Only what is news; the items are counted on the button
          (exclusion ||
            teamNote ||
            unreadMessages > 0 ||
            schedule.length > 0 ||
            accepted > 0 ||
            !over) && (
            <ul className="space-y-1.5 text-sm">
              {exclusion && (
                <li className={cn(line, 'text-destructive')}>
                  <Ban className="mt-0.5 size-4 shrink-0" />
                  {t('search.excludedSince', { date: formatDateDE(exclusion.excludedAt) })}
                </li>
              )}
              {unreadMessages > 0 && (
                <li className={line}>
                  <Megaphone className="mt-0.5 size-4 shrink-0 text-primary" />
                  <Link to={page} state={{ from }} className={cn(link, 'text-primary')}>
                    {t('search.newMessages', { count: unreadMessages })}
                  </Link>
                </li>
              )}
              {teamNote && (
                <li className={line}>
                  <MessageSquareText className="mt-0.5 size-4 shrink-0 text-primary" />
                  <Link
                    to={page}
                    state={{ from }}
                    className={cn(link, 'line-clamp-2 [overflow-wrap:anywhere]')}
                  >
                    {t('noteFromTeam.card', { text: teamNote.text })}
                  </Link>
                </li>
              )}
              {accepted > 0 && (
                <li className={line}>
                  <PackageCheck className="mt-0.5 size-4 shrink-0 text-success-soft-foreground" />
                  {t('search.acceptedItems', { accepted, total: taking.length })}
                </li>
              )}
              {!over && !exclusion && (
                <li className={cn(line, 'text-muted-foreground')}>
                  <PackagePlus className="mt-0.5 size-4 shrink-0" />
                  {itemRegistrationText(event, now)}
                </li>
              )}
              {schedule.map((row) => (
                <li key={`${row.label} ${row.value}`} className={cn(line, 'text-muted-foreground')}>
                  <Clock className="mt-0.5 size-4 shrink-0" />
                  <span>
                    <span className="font-medium text-foreground">{row.label}:</span> {row.value}
                  </span>
                </li>
              ))}
              {asksForLeftovers && (
                <li className={line}>
                  <PackageOpen className="mt-0.5 size-4 shrink-0 text-primary" />
                  <Link
                    to={`/my-products/leftovers?event=${event._id}`}
                    className={cn(link, 'text-primary')}
                  >
                    {t('search.leftovers')}
                  </Link>
                </li>
              )}
              {!over && !exclusion && <SlotCardLines event={event} page={page} from={from} />}
              {!over && !exclusion && <VolunteerCardLines event={event} page={page} from={from} />}
            </ul>
          )
        }
        actions={
          <>
            <Button asChild className="flex-1">
              <Link to="/my-products" state={products}>
                {productCount
                  ? t('search.myItemsCount', { count: productCount })
                  : t('search.myItems')}
              </Link>
            </Button>
            {!over && !exclusion && (
              <>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={t('search.printLabels')}
                  title={t('search.printLabels')}
                  disabled={!productCount}
                  onClick={() => onPrintLabels(event)}
                >
                  <Printer className="size-4" />
                </Button>
                <ConfirmDialog
                  trigger={
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-destructive"
                      aria-label={t('search.leaveLabel')}
                      title={t('search.leaveLabel')}
                    >
                      <LogOut className="size-4" />
                    </Button>
                  }
                  title={t('search.leaveTitle')}
                  description={t('search.leaveConfirm', { event: event.title })}
                  confirmLabel={t('search.leave')}
                  onConfirm={handleLeave}
                  destructive
                />
              </>
            )}
          </>
        }
      />
    </div>
  );
}
