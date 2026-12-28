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
  Receipt,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api/functions';
import { useOptionalQuery, useQuery } from '../../lib/api/react';
import type { Doc, Exclusion } from '../../lib/api/types';
import { myBazaarPath } from '../../lib/myBazaarPath';
import { describeSellerSchedule } from '../../lib/sellerFees';
import type { SoldSoFar } from '../../lib/soldSoFar';
import { cn, formatDateDE, formatPrice } from '../../lib/utils';
import { useNowPassing } from '../../hooks/useNowPassing';
import { itemRegistrationClosesAt, resolveEventFeatures } from '../../shared/eventFeatures';
import { isEventOver } from '../../shared/eventPhase';
import { BazaarResultCard } from '../events/BazaarSearch';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { LeaveBazaar } from './LeaveBazaar';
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
  soFar,
  onPrintLabels,
  onboardingId,
  categories,
  from = '/',
}: {
  event: Doc<'events'>;
  categories?: readonly Doc<'categories'>[];
  /** The organizer took the seller out: no leaving, the notice is on the bazaar page */
  exclusion?: Exclusion;
  /** New messages of the organizer; they are in the mailbox of the bazaar */
  unreadMessages?: number;
  soFar?: SoldSoFar;
  onPrintLabels: (event: Doc<'events'>) => void;
  onboardingId?: string;
  /** Where the bazaar page leads back to */
  from?: string;
}) {
  const { t } = useTranslation(['events', 'sales']);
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
  // Donating, or somebody else picking up (#491): time to think of it shortly before
  const leftoversFrom = event.startDate - LEFTOVERS_BEFORE;
  const now = useNowPassing([leftoversFrom, itemRegistrationClosesAt(event), event.endDate]);
  const over = isEventOver(event, now);
  const asksForLeftovers =
    !!productCount && !exclusion && now >= leftoversFrom && !resolveEventFeatures(event).directSale;

  // Only what is still to come: a hand-in already over is no news on the card
  const schedule = describeSellerSchedule(event).rows.filter((row) => row.until >= Date.now());
  const page = myBazaarPath(event._id);
  const products = { filterEvent: event._id };
  const line = 'flex items-start gap-2';
  // Links in the card lie above its link to the bazaar page
  const link = 'relative z-10 font-medium hover:underline';

  return (
    <div data-onboarding-id={onboardingId} className="h-full">
      <BazaarResultCard
        found={{ event }}
        to={page}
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
            !!soFar?.sold ||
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
              {!!soFar?.sold && (
                <li className={line}>
                  <Receipt className="mt-0.5 size-4 shrink-0 text-success-soft-foreground" />
                  <Link to={`/my-sales#${event._id}`} className={link}>
                    {t('sales:soFar.short', {
                      sold: soFar.sold,
                      amount: formatPrice(soFar.revenue),
                    })}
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
                    to={myBazaarPath(event._id, 'leftovers')}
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
            <Button asChild variant="outline" className="flex-1">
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
                <LeaveBazaar
                  event={event}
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
                />
              </>
            )}
          </>
        }
      />
    </div>
  );
}
