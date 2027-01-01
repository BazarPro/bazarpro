import { Calendar, CalendarPlus, Download, MapPin, Package, Clock } from 'lucide-react';
import { Button } from '../../../../components/ui/button';
import { createGoogleCalendarUrl, downloadIcsEvent } from '../../../../lib/calendar';
import { SellerConditions } from '../../../../components/events/SellerConditions';
import { EventContactCard } from '../../../../components/events/EventContactCard';
import type { SellerConditionsEvent } from '../../../../lib/sellerFees';
import { dateLocale } from '../../../../i18n/format';
import { toAbsoluteUrl } from '../../../../lib/seo';
import { useTranslation } from 'react-i18next';
import type { Id } from '../../../../lib/api/types';
import { formatEventPlace } from '../../../../shared/eventJsonLd';
import { useNowPassing } from '../../../../hooks/useNowPassing';
import { Progress } from '../../../../components/ui/progress';
import type { StoredEventFeatures } from '../../../../shared/eventFeatures';

/**
 * Sidebar on the event page: event details (dates, location, places for items), the conditions for sellers and contact info.
 */
export interface EventPageSidebarEvent {
  title: string;
  description?: string;
  startDate: number;
  endDate: number;
  location: string;
  /** Places for items left on the whole market; sent with `maxItemsTotal` */
  itemPlacesLeft?: number;
  contactInfo: string;
  features?: StoredEventFeatures;
}

interface EventPageSidebarProps {
  /** Date, time and place; off where the page shows them above */
  withWhenWhere?: boolean;
  event: EventPageSidebarEvent;
  /** Shown to everyone thinking about selling here and to registered sellers */
  conditions?: SellerConditionsEvent;
  /** With it, a registered seller sees their fee group in the conditions */
  eventId?: Id<'events'>;
}

const dateOptions: Intl.DateTimeFormatOptions = {
  dateStyle: 'medium',
};

const timeOptions: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
};

export function EventPageSidebar({
  event,
  conditions,
  eventId,
  withWhenWhere = true,
}: EventPageSidebarProps) {
  const { t } = useTranslation('events');
  const startDate = new Date(event.startDate);
  const endDate = new Date(event.endDate);
  // Shows "over" once it ends, without a reload
  const now = useNowPassing([event.endDate]);
  const isPast = event.endDate < now;
  const maxItemsTotal = event.features?.maxItemsTotal;
  // An ended bazaar without limits has nothing to say here
  const hasDetails = withWhenWhere || !!maxItemsTotal || !isPast;
  const itemsTaken =
    maxItemsTotal && event.itemPlacesLeft !== undefined
      ? Math.max(0, maxItemsTotal - event.itemPlacesLeft)
      : undefined;

  const eventUrl =
    typeof window !== 'undefined' ? toAbsoluteUrl(window.location.pathname) : undefined;
  const googleCalendarUrl = createGoogleCalendarUrl({
    title: event.title,
    description: event.description,
    location: formatEventPlace(event),
    startDate: event.startDate,
    endDate: event.endDate,
    url: eventUrl,
  });

  const isSameDay =
    startDate.getDate() === endDate.getDate() &&
    startDate.getMonth() === endDate.getMonth() &&
    startDate.getFullYear() === endDate.getFullYear();

  return (
    <div className="space-y-6">
      {hasDetails && (
        <div className="bg-card rounded-xl border p-6">
          <h3 className="mb-4 text-lg font-semibold">{t('sidebar.details')}</h3>
          <div className="space-y-4">
            {/* The page's header already names date and place: not twice */}
            {withWhenWhere && (
              <>
                {isSameDay ? (
                  <>
                    <div>
                      <div className="flex items-start gap-2 text-sm">
                        <Calendar className="h-4 w-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                        <div>
                          <div className="text-muted-foreground">{t('sidebar.date')}</div>
                          <div>{startDate.toLocaleDateString(dateLocale(), dateOptions)}</div>
                        </div>
                      </div>
                    </div>
                    <div>
                      <div className="flex items-start gap-2 text-sm">
                        <Clock className="h-4 w-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                        <div>
                          <div className="text-muted-foreground">{t('sidebar.time')}</div>
                          <div>
                            {t('time.range', {
                              ns: 'common',
                              start: startDate.toLocaleTimeString(dateLocale(), timeOptions),
                              end: endDate.toLocaleTimeString(dateLocale(), timeOptions),
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <div className="flex items-start gap-2 text-sm">
                        <Calendar className="h-4 w-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                        <div>
                          <div className="text-muted-foreground">{t('sidebar.start')}</div>
                          <div>
                            {t('sidebar.atTime', {
                              date: startDate.toLocaleDateString(dateLocale(), dateOptions),
                              time: startDate.toLocaleTimeString(dateLocale(), timeOptions),
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                    <div>
                      <div className="flex items-start gap-2 text-sm">
                        <Calendar className="h-4 w-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                        <div>
                          <div className="text-muted-foreground">{t('sidebar.end')}</div>
                          <div>
                            {t('sidebar.atTime', {
                              date: endDate.toLocaleDateString(dateLocale(), dateOptions),
                              time: endDate.toLocaleTimeString(dateLocale(), timeOptions),
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}
                <div>
                  <div className="flex items-start gap-2 text-sm">
                    <MapPin className="h-4 w-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                    <div className="min-w-0 wrap-anywhere">
                      <div className="text-muted-foreground">{t('sidebar.location')}</div>
                      <div>{formatEventPlace(event)}</div>
                    </div>
                  </div>
                </div>
              </>
            )}
            {maxItemsTotal != null && maxItemsTotal > 0 && (
              <div className="flex items-start gap-2 text-sm">
                <Package className="h-4 w-4 mt-0.5 text-muted-foreground flex-shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-muted-foreground">{t('sidebar.itemLimit')}</div>
                  {itemsTaken === undefined ? (
                    <div>{t('sidebar.spots', { count: maxItemsTotal })}</div>
                  ) : (
                    <>
                      <div>
                        {t('sidebar.taken', {
                          count: Math.min(itemsTaken, maxItemsTotal),
                          limit: maxItemsTotal,
                        })}
                      </div>
                      <Progress
                        value={Math.min(100, (itemsTaken / maxItemsTotal) * 100)}
                        className="mt-1.5 h-1.5"
                        aria-hidden
                      />
                    </>
                  )}
                </div>
              </div>
            )}
            {!isPast && (
              <div className="border-t pt-4 first:border-t-0 first:pt-0">
                <div className="text-sm text-muted-foreground mb-2">{t('sidebar.calendar')}</div>
                <div className="grid gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="justify-start"
                    onClick={() =>
                      downloadIcsEvent({
                        title: event.title,
                        description: event.description,
                        location: formatEventPlace(event),
                        startDate: event.startDate,
                        endDate: event.endDate,
                        url: eventUrl,
                      })
                    }
                  >
                    <Download className="mr-2 h-4 w-4" />
                    {t('sidebar.ics')}
                  </Button>
                  <Button variant="outline" size="sm" className="justify-start" asChild>
                    <a href={googleCalendarUrl} target="_blank" rel="noopener noreferrer">
                      <CalendarPlus className="mr-2 h-4 w-4" />
                      {t('sidebar.google')}
                    </a>
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {conditions && (
        <SellerConditions
          id="seller-conditions"
          event={conditions}
          eventId={eventId}
          className="scroll-mt-24 bg-card rounded-xl border p-6"
          compact
        />
      )}

      <EventContactCard contact={event.contactInfo} />
    </div>
  );
}
