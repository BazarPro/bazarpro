import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { helpsOnly, needsRelease } from '../../../../../components/helpers/volunteerNames';
import { ProductMedia } from '../../../../../components/products/ProductMedia';
import { SellerSteps } from '../../../../../components/sellers/details/SellerSections';
import { promisedBy, sellerSteps } from '../../../../../components/sellers/details/sellerSteps';
import { SellerPrintMenu } from '../../../../../components/sellers/SellerPrintMenu';
import { LinkList, LinkRow } from '../../../../../components/ui/link-list';
import { dateLocale } from '../../../../../i18n/format';
import { api } from '../../../../../lib/api/functions';
import { useQuery } from '../../../../../lib/api/react';
import type { Id } from '../../../../../lib/api/types';
import { getEventProductStatusTitle } from '../../../../../lib/eventProductStatus';
import { sellerItemsPath, sellerPath, sellersPath } from '../../../../../lib/sellerPath';
import { cn, formatPrice } from '../../../../../lib/utils';
import type { ProductWithStatus } from '../components/inventoryTypes';
import { ExcludedNotice } from './ExcludedNotice';
import { SellerFrame } from './SellerFrame';
import { SellerInfo } from './SellerInfo';
import { SellerMenu } from './SellerMenu';
import { useSeller } from './useSeller';

/** Items shown here; the whole list is one tap away */
const SHOWN_ITEMS = 6;

/**
 * Everything about one seller of a bazaar, the only place for it (#432): what is open, their
 * items, and beside it notes, fees and shifts. Taking in and settling are pages of their own.
 */
export function SellerPage() {
  const { t } = useTranslation('organizer');
  const { eventId, sellerId } = useParams() as { eventId: Id<'events'>; sellerId: Id<'users'> };
  const location = useLocation();
  const [params] = useSearchParams();
  const seller = useSeller(eventId, sellerId);
  const { inventory, items, counts, times } = seller;
  const { access, event, vendors } = inventory;
  const { can, canLead } = access;
  const plan = useQuery(api.volunteers.plan, canLead ? { eventId, roster: true } : 'skip');

  // Links from before these had pages of their own, e.g. in mails
  const view = params.get('view');
  const addsItem = (location.state as { addItem?: boolean } | null)?.addItem;
  if (addsItem || view === 'intake') {
    return <Navigate to={sellerPath(eventId, sellerId, 'intake')} replace state={location.state} />;
  }
  if (view === 'settlement') {
    return <Navigate to={sellerPath(eventId, sellerId, 'settlement')} replace />;
  }

  return (
    <SellerFrame
      seller={seller}
      contact
      trail={[{ label: t('sellers.title'), to: sellersPath(eventId) }]}
      actions={
        seller.vendor && (
          <>
            {!helpsOnly(seller.vendor) && (
              <SellerPrintMenu
                eventId={eventId}
                event={event}
                seller={seller.vendor}
                items={items}
                vendors={vendors}
              />
            )}
            <SellerMenu inventory={inventory} vendor={seller.vendor} items={counts} />
          </>
        )
      }
    >
      {(vendor) => {
        const onlyHelps = helpsOnly(vendor);
        const shifts =
          plan && event && vendors
            ? promisedBy(plan, vendor._id)
                .filter(({ entry, task }) => needsRelease(entry, task, vendors, event.organizerId))
                .map(({ entry, task }) => ({ id: entry.id, title: task.title }))
            : [];
        const figures = [
          ['registered', counts.registered],
          ['accepted', counts.accepted],
          ['sold', counts.sold],
        ] as const;
        return (
          <>
            <ExcludedNotice
              eventId={eventId}
              vendor={vendor}
              canReadmit={canLead && !vendor.managedByEventId}
            />
            <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
              <div className="min-w-0 space-y-8">
                <SellerSteps
                  steps={sellerSteps(vendor, counts, times)}
                  shifts={shifts}
                  vendor={vendor}
                  can={can}
                  paths={{
                    intake: sellerPath(eventId, sellerId, 'intake'),
                    settlement: sellerPath(eventId, sellerId, 'settlement'),
                    plan: `/events/view/${eventId}/volunteers`,
                  }}
                />
                {!onlyHelps && (
                  <section aria-labelledby="seller-items">
                    <h2 id="seller-items" className="text-xl font-extrabold">
                      {t('sellerDetails.items')}
                    </h2>
                    <dl className="my-3 flex flex-wrap gap-x-8 gap-y-2">
                      {figures.map(([label, count]) => (
                        <div key={label} className="flex flex-col-reverse">
                          <dt className="text-sm text-muted-foreground">
                            {t(`sellerDetails.${label}`)}
                          </dt>
                          <dd className="font-display text-2xl font-extrabold tabular-nums">
                            {count.toLocaleString(dateLocale())}
                          </dd>
                        </div>
                      ))}
                      {!vendor.amountsHidden && (
                        <div className="flex flex-col-reverse">
                          <dt className="text-sm text-muted-foreground">{t('sellers.revenue')}</dt>
                          <dd className="font-display text-2xl font-extrabold tabular-nums">
                            {formatPrice(vendor.totalRevenue)} €
                          </dd>
                        </div>
                      )}
                    </dl>
                    {items.length === 0 ? (
                      <p className="border-y py-4 text-muted-foreground">
                        {t('sellerDetails.noItems')}
                      </p>
                    ) : (
                      <LinkList>
                        {items.slice(0, SHOWN_ITEMS).map((item) => (
                          <ItemRow key={item.eventProductId} eventId={eventId} item={item} />
                        ))}
                        <LinkRow
                          to={sellerItemsPath(eventId, sellerId)}
                          title={t('sellerDetails.allItems', { count: items.length })}
                          className="text-primary dark:text-foreground"
                          data-testid="all-items"
                        />
                      </LinkList>
                    )}
                  </section>
                )}
              </div>
              <SellerInfo inventory={inventory} vendor={vendor} plan={plan} />
            </div>
          </>
        );
      }}
    </SellerFrame>
  );
}

function ItemRow({ eventId, item }: { eventId: string; item: ProductWithStatus }) {
  return (
    <LinkRow
      to={`/products/view/${item._id}`}
      state={{ eventId }}
      leading={
        <ProductMedia
          title={item.title}
          images={item.images}
          seed={item._id}
          size="sm"
          sizes="48px"
          dimmed={item.status === 'sold'}
          className="size-12 shrink-0 rounded-lg"
        />
      }
      title={item.title}
      text={getEventProductStatusTitle(item.status)}
      trailing={
        <span
          className={cn('font-semibold', item.status === 'sold' && 'text-success-soft-foreground')}
        >
          {formatPrice(item.pendingPaid ?? item.sale?.totalAmount ?? item.price)} €
        </span>
      }
    />
  );
}
