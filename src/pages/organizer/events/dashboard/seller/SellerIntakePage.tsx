import { ArrowRight, UserRound } from 'lucide-react';
import { useEffect, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { helpsOnly } from '../../../../../components/helpers/volunteerNames';
import { SellerNoteLines } from '../../../../../components/sellers/details/SellerNoteLines';
import { SellerPrintMenu } from '../../../../../components/sellers/SellerPrintMenu';
import { Button } from '../../../../../components/ui/button';
import { Notice } from '../../../../../components/ui/notice';
import type { Id } from '../../../../../lib/api/types';
import { sellerPath } from '../../../../../lib/sellerPath';
import { InventoryItems } from '../components/InventoryItems';
import type { ProductManagementTab } from '../components/ProductManagementList';
import { ExcludedNotice } from './ExcludedNotice';
import { SellerFrame } from './SellerFrame';
import { SellerIntake } from './SellerIntake';
import { useSeller } from './useSeller';

/** Taking in what one seller brought: everything at once or item by item, then the next one */
export function SellerIntakePage() {
  const { t } = useTranslation('organizer');
  const { eventId, sellerId } = useParams() as { eventId: Id<'events'>; sellerId: Id<'users'> };
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const seller = useSeller(eventId, sellerId);
  const { inventory, items, counts, toReturn } = seller;

  // Straight to the form for the first item of a seller just created at the table
  const [addItem, setAddItem] = useState(false);
  useEffect(() => {
    if (!(location.state as { addItem?: boolean } | null)?.addItem) return;
    setAddItem(true);
    void navigate(location.pathname + location.search, { replace: true, state: {} });
  }, [location, navigate]);

  const update = (changes: Record<string, string | null>) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true, state: { keepScroll: true } }
    );

  return (
    <SellerFrame
      seller={seller}
      trail={[{ label: t('intakePage.title'), to: `/events/view/${eventId}/intake` }]}
      actions={
        seller.vendor && (
          <>
            {!helpsOnly(seller.vendor) && (
              <SellerPrintMenu
                eventId={eventId}
                event={inventory.event}
                seller={seller.vendor}
                items={items}
                vendors={inventory.vendors}
              />
            )}
            <SellerLink eventId={eventId} sellerId={sellerId} />
          </>
        )
      }
    >
      {(vendor) => {
        const done =
          counts.accepted > 0 &&
          counts.announced === 0 &&
          toReturn.length === 0 &&
          !vendor.prepaidFeeDue;
        // What is still missing first, until somebody picks another tab
        const firstTab: ProductManagementTab =
          counts.announced > 0 && counts.accepted > 0 ? 'announced' : 'all';
        return (
          <>
            <ExcludedNotice eventId={eventId} vendor={vendor} canReadmit={false} />
            <SellerNoteLines eventId={eventId} sellerId={vendor._id} />
            {done && (
              <Notice
                variant="success"
                title={t('intakePage.sellerDone', { count: counts.accepted })}
                action={<NextSeller to={`/events/view/${eventId}/intake`} />}
              />
            )}
            <SellerIntake
              key={sellerId}
              inventory={inventory}
              vendor={vendor}
              items={items}
              counts={counts}
              toReturn={toReturn}
              addItem={addItem}
              onAddItemChange={setAddItem}
            />
            {items.length > 0 && (
              <IntakeItems
                key={`items-${sellerId}`}
                inventory={inventory}
                items={items}
                firstTab={firstTab}
                tab={params.get('tab') as ProductManagementTab | null}
                onTabChange={(tab) => update({ tab, returned: null })}
                filterKey={sellerId}
                autoReturnedOnly={params.get('returned') === 'auto'}
                onAutoReturnedOnlyChange={(only) => update({ returned: only ? 'auto' : null })}
              />
            )}
          </>
        );
      }}
    </SellerFrame>
  );
}

/** The list must not change its tab under the finger, e.g. once the first item is accepted */
function IntakeItems({
  firstTab,
  tab,
  ...props
}: Omit<ComponentProps<typeof InventoryItems>, 'tab' | 'showSeller'> & {
  firstTab: ProductManagementTab;
  tab: ProductManagementTab | null;
}) {
  const [openedWith] = useState(firstTab);
  // Nothing missing any more: an empty list would not show what was just taken in
  const opened = openedWith === 'announced' ? firstTab : openedWith;
  return <InventoryItems {...props} showSeller={false} tab={tab ?? opened} />;
}

/** Back to the desk with the scanner open */
export function NextSeller({ to }: { to: string }) {
  const { t } = useTranslation('organizer');
  return (
    <Button asChild>
      <Link to={to} state={{ scan: true }}>
        {t('intakePage.next')} <ArrowRight />
      </Link>
    </Button>
  );
}

/** From a desk to everything about the seller */
export function SellerLink({ eventId, sellerId }: { eventId: string; sellerId: string }) {
  const { t } = useTranslation('organizer');
  return (
    <Button asChild variant="outline" className="max-sm:size-10 max-sm:px-0">
      <Link to={sellerPath(eventId, sellerId)} aria-label={t('products.sellerDetails')}>
        <UserRound />
        <span className="max-sm:hidden">{t('products.sellerDetails')}</span>
      </Link>
    </Button>
  );
}
