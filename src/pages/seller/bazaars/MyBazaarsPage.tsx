import { Inbox, Search } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { MyApplications } from '../../../components/applications/MyApplications';
import { Button } from '../../../components/ui/button';
import { EmptyState } from '../../../components/ui/empty-state';
import { ImageWithFallback } from '../../../components/ui/image-with-fallback';
import { PageSkeleton } from '../../../components/ui/loading';
import { PageHeader } from '../../../components/ui/page-header';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { useMyBazaars, type MyBazaar } from '../../../hooks/useMyBazaars';
import { api } from '../../../lib/api/functions';
import { useQuery } from '../../../lib/api/react';
import { myBazaarPath } from '../../../lib/myBazaarPath';
import { soldSoFar, type SoldSoFar } from '../../../lib/soldSoFar';
import { cn, formatDateDE, formatPrice } from '../../../lib/utils';
import { useInstanceConfig } from '../../../hooks/useInstanceConfig';
import { BazaarInbox } from './BazaarInbox';

/**
 * Everything a seller or helper has to do with their bazaars apart from the items: like a
 * mailbox, the bazaars on the left and on the right what the team wrote and the own settings
 * there. On a phone the list and the bazaar are two pages.
 */
export function MyBazaarsPage() {
  const { t } = useTranslation(['events', 'seller']);
  const { eventId } = useParams();
  const wide = useMediaQuery('(min-width: 1024px)');
  const { isSingle } = useInstanceConfig();
  const bazaars = useMyBazaars();
  /** Shown beside the list before one is picked: the one with news, else the next */
  const [first, setFirst] = useState<string>();
  const sales = useQuery(api.purchases.getMySales, {});
  const categories = useQuery(api.categories.getAllCategories, {});

  if (!bazaars) return <PageSkeleton variant="list" />;

  // Decided once: reading the messages of one must not turn the page to the next with some
  if (wide && !eventId && !first && bazaars.length > 0) {
    setFirst((bazaars.find(({ unread }) => unread > 0) ?? bazaars[0]).event._id);
  }
  const shownId = eventId ?? (wide ? first : undefined);
  const chosen = bazaars.find(({ event }) => event._id === shownId);
  // A link to a bazaar one has left, or that is somebody else's
  const missing = !!eventId && !chosen;
  const alone = !!eventId && !wide;

  return (
    <div className="page-wide space-y-6 pb-20">
      {!alone && (
        <PageHeader
          title={t('seller:inbox.title')}
          description={t('seller:inbox.text')}
          actions={
            !isSingle && (
              <Button asChild variant="outline">
                <Link to="/browse-events">
                  <Search className="size-4" />
                  {t('search.findNew')}
                </Link>
              </Button>
            )
          }
        />
      )}

      {bazaars.length === 0 && !missing ? (
        <EmptyState icon={Inbox} title={t('seller:inbox.none')} text={t('seller:inbox.noneText')}>
          <Button asChild>
            <Link to="/browse-events">{t('search.findNew')}</Link>
          </Button>
        </EmptyState>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
          {!alone && bazaars.length > 0 && (
            <nav aria-label={t('seller:inbox.title')} className="lg:sticky lg:top-24">
              <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
                {bazaars.map((bazaar) => (
                  <BazaarRow
                    key={bazaar.event._id}
                    bazaar={bazaar}
                    soFar={soldSoFar(sales, bazaar.event._id)}
                    active={wide && bazaar === chosen}
                  />
                ))}
              </ul>
            </nav>
          )}
          {chosen ? (
            <BazaarInbox
              key={chosen.event._id}
              bazaar={chosen}
              soFar={soldSoFar(sales, chosen.event._id)}
            />
          ) : (
            missing && (
              <EmptyState
                icon={Inbox}
                title={t('seller:inbox.missing')}
                text={t('seller:inbox.missingText')}
              >
                <Button asChild variant="outline">
                  <Link to="/my-bazaars">{t('seller:inbox.toList')}</Link>
                </Button>
                <Button asChild>
                  <Link to={`/public-events/${eventId}`}>{t('seller:inbox.publicPage')}</Link>
                </Button>
              </EmptyState>
            )
          )}
        </div>
      )}

      {/* No place there yet: the answer of the team is news as well */}
      {!eventId && <MyApplications categories={categories} />}
    </div>
  );
}

function BazaarRow({
  bazaar,
  soFar,
  active,
}: {
  bazaar: MyBazaar;
  soFar?: SoldSoFar;
  active: boolean;
}) {
  const { t } = useTranslation(['events', 'seller', 'sales']);
  const { event, seller, exclusion, unread } = bazaar;
  const over = event.endDate < Date.now();
  const state = exclusion
    ? t('search.excluded')
    : !seller
      ? t('seller:inbox.helping')
      : over
        ? t('seller:inbox.over')
        : undefined;
  return (
    <li>
      <Link
        to={myBazaarPath(event._id)}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'flex min-h-16 items-center gap-3 px-3 py-2.5 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          active && 'bg-primary/[0.07] hover:bg-primary/10 dark:bg-primary/15'
        )}
      >
        <span className={cn('size-11 shrink-0 overflow-hidden rounded-lg', over && 'opacity-60')}>
          <ImageWithFallback
            storageId={event.coverImage}
            sizes="44px"
            alt=""
            className="h-full w-full object-cover"
          />
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              'line-clamp-2 text-sm wrap-anywhere',
              unread > 0 ? 'font-semibold' : 'font-medium'
            )}
          >
            {event.title}
          </span>
          <span className="block text-xs text-muted-foreground">
            {[formatDateDE(event.startDate), state].filter(Boolean).join(' · ')}
          </span>
          {!!soFar?.sold && (
            <span className="block text-xs font-medium text-success-soft-foreground tabular-nums">
              {t('sales:soFar.short', { sold: soFar.sold, amount: formatPrice(soFar.revenue) })}
            </span>
          )}
        </span>
        {unread > 0 && (
          <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 text-xs font-semibold text-destructive-foreground tabular-nums">
            {unread}
            <span className="sr-only"> {t('inbox.new', { count: unread })}</span>
          </span>
        )}
      </Link>
    </li>
  );
}
