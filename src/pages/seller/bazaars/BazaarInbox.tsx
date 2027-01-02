import {
  Ban,
  CalendarDays,
  Check,
  CircleDot,
  Clock,
  ChevronRight,
  ExternalLink,
  HandHeart,
  Mail,
  MapPin,
  Package,
  Receipt,
  Settings2,
} from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Badge } from '../../../components/ui/badge';
import { Button } from '../../../components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs';
import { BackTrail } from '../../../components/navigation/BackTrail';
import type { MyBazaar } from '../../../hooks/useMyBazaars';
import { api } from '../../../lib/api/functions';
import { useMutation, useQuery } from '../../../lib/api/react';
import { BAZAAR_SETTINGS, settingOfHash, type BazaarView } from '../../../lib/myBazaarPath';
import type { SoldSoFar } from '../../../lib/soldSoFar';
import { formatDateRangeDE } from '../../../lib/utils';
import { describeSellerSchedule } from '../../../lib/sellerFees';
import { formatEventPlace } from '../../../shared/eventJsonLd';
import { BazaarMessages } from './BazaarMessages';
import { BazaarSales } from './BazaarSales';
import { BazaarSettings } from './BazaarSettings';
import { useOpenSettings } from './useOpenSettings';

/**
 * One bazaar for somebody who sells or helps there: what is still open for them, the messages
 * and what they set for this bazaar.
 */
export function BazaarInbox({ bazaar, soFar }: { bazaar: MyBazaar; soFar?: SoldSoFar }) {
  const { t } = useTranslation(['events', 'common', 'seller']);
  const { event, seller, helper, exclusion, unread } = bazaar;
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const sellerNumber = useQuery(
    api.sellerNumbers.getMySellerNumber,
    seller ? { eventId: event._id } : 'skip'
  );
  const itemCount = useQuery(
    api.events.getMyProductCountForEvent,
    seller ? { eventId: event._id } : 'skip'
  );
  const open = useOpenSettings(bazaar, itemCount);
  const over = event.endDate < Date.now();
  const schedule =
    seller && !exclusion
      ? describeSellerSchedule(event).rows.filter((row) => row.until >= Date.now())
      : [];
  // Before the bazaar there is nothing to sell yet
  const showsSales =
    !!soFar && (soFar.sold > 0 || (seller && !!itemCount && event.startDate <= Date.now()));

  // A link to one of the settings, e.g. from a mail
  const linked = settingOfHash(hash);
  const view: BazaarView = linked || params.get('view') === 'settings' ? 'settings' : 'messages';
  const show = (next: string) =>
    navigate(
      { search: next === 'settings' ? '?view=settings' : '' },
      { replace: true, state: { keepScroll: true } }
    );

  // Being excluded is told here as well: its marker goes
  const notices = useQuery(api.notifications.getUnreadNoticeCounts, {});
  const markSeen = useMutation(api.notifications.markNoticesSeen);
  const unreadExclusion = !!exclusion && (notices?.participation ?? 0) > 0;
  useEffect(() => {
    if (!unreadExclusion) return;
    void markSeen({ area: 'participation', eventId: event._id }).catch(() => {});
  }, [unreadExclusion, event._id, markSeen]);

  return (
    <article className="min-w-0 space-y-5">
      <div className="lg:hidden">
        <BackTrail
          trail={[{ label: t('seller:inbox.title'), to: '/my-bazaars' }]}
          current={event.title}
        />
      </div>
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            {event.title}
          </h2>
          {exclusion ? (
            <Badge variant="danger">
              <Ban /> {t('search.excluded')}
            </Badge>
          ) : seller ? (
            <Badge variant="success">
              <Check /> {t(over ? 'page.soldHere' : 'page.sellingHere')}
              {sellerNumber ? ` · ${t('common:sellerNumberShort', { number: sellerNumber })}` : ''}
            </Badge>
          ) : (
            helper && (
              <Badge variant="success">
                <HandHeart /> {t('helping.badge')}
              </Badge>
            )
          )}
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays aria-hidden className="size-4 shrink-0" />
            {formatDateRangeDE(event.startDate, event.endDate)}
          </span>
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <MapPin aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{formatEventPlace(event)}</span>
          </span>
        </div>
        {schedule.length > 0 && (
          // When to be there: what one opens this page for before the bazaar
          <ul className="space-y-1.5 rounded-xl border bg-card px-4 py-3">
            {schedule.map((row) => (
              <li key={`${row.label} ${row.value}`} className="flex items-start gap-2">
                <Clock aria-hidden className="mt-1 size-4 shrink-0 text-primary" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="font-semibold">{row.label}:</span> {row.value}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          {seller && (
            <>
              <Button asChild size="sm" variant="outline">
                <Link to="/my-products" state={{ filterEvent: event._id }}>
                  <Package />
                  {itemCount ? t('search.myItemsCount', { count: itemCount }) : t('search.myItems')}
                </Link>
              </Button>
              {!showsSales && (
                <Button asChild size="sm" variant="outline">
                  <Link to="/my-sales">
                    <Receipt />
                    {t('common:menu.mySales')}
                  </Link>
                </Button>
              )}
            </>
          )}
          <Button asChild size="sm" variant="outline">
            <Link to={`/public-events/${event._id}`}>
              <ExternalLink />
              {t('seller:inbox.publicPage')}
            </Link>
          </Button>
        </div>
      </header>

      {showsSales && <BazaarSales eventId={event._id} soFar={soFar} itemCount={itemCount} />}

      {open.length > 0 && view === 'messages' && (
        <ul aria-label={t('seller:inbox.open.label')} className="flex flex-wrap gap-2">
          {open.map((setting) => (
            <li key={setting} className="max-sm:w-full">
              <Link
                to={{ hash: BAZAAR_SETTINGS[setting] }}
                replace
                className="flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-medium shadow-xs outline-none hover:border-primary/50 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CircleDot aria-hidden className="size-4 shrink-0 text-warning-soft-foreground" />
                <span className="min-w-0 flex-1">{t(`seller:inbox.open.${setting}`)}</span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Tabs value={view} onValueChange={show} className="gap-5">
        <TabsList className="grid h-11 w-full grid-cols-2">
          <TabsTrigger value="messages">
            <Mail aria-hidden className="max-sm:hidden" />
            {t('seller:inbox.messages')}
            {unread > 0 && view !== 'messages' && (
              <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-xs font-semibold text-destructive-foreground tabular-nums">
                {unread}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="settings">
            <Settings2 aria-hidden className="max-sm:hidden" />
            {t(seller ? 'seller:inbox.settings' : 'seller:inbox.helpingTab')}
            {open.length > 0 && (
              <span className="size-2 rounded-full bg-warning">
                <span className="sr-only">{t('seller:inbox.open.label')}</span>
              </span>
            )}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="messages">
          <BazaarMessages bazaar={bazaar} />
        </TabsContent>
        <TabsContent value="settings">
          <BazaarSettings bazaar={bazaar} />
        </TabsContent>
      </Tabs>
    </article>
  );
}
