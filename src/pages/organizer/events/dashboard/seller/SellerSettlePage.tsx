import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { SellerNoteLines } from '../../../../../components/sellers/details/SellerNoteLines';
import { SellerPrintMenu } from '../../../../../components/sellers/SellerPrintMenu';
import type { Id } from '../../../../../lib/api/types';
import { ExcludedNotice } from './ExcludedNotice';
import { SellerFrame } from './SellerFrame';
import { NextSeller, SellerLink } from './SellerIntakePage';
import { SellerSettlement } from './SellerSettlement';
import { useSeller } from './useSeller';

/** Paying one seller out and giving back what did not sell, then the next one */
export function SellerSettlePage() {
  const { t } = useTranslation('organizer');
  const { t: tErrors } = useTranslation('errors');
  const { eventId, sellerId } = useParams() as { eventId: Id<'events'>; sellerId: Id<'users'> };
  const seller = useSeller(eventId, sellerId);
  const { inventory, items, counts, unsold, toReturn } = seller;
  const may = inventory.access.can('payout');
  return (
    <SellerFrame
      seller={seller}
      trail={[{ label: t('settlePage.title'), to: `/events/view/${eventId}/settle` }]}
      actions={
        seller.vendor && (
          <>
            <SellerPrintMenu
              eventId={eventId}
              event={inventory.event}
              seller={seller.vendor}
              items={items}
              vendors={inventory.vendors}
            />
            <SellerLink eventId={eventId} sellerId={sellerId} />
          </>
        )
      }
    >
      {(vendor) =>
        may ? (
          <>
            <ExcludedNotice eventId={eventId} vendor={vendor} canReadmit={false} />
            <SellerNoteLines eventId={eventId} sellerId={vendor._id} />
            <SellerSettlement
              key={sellerId}
              inventory={inventory}
              vendor={vendor}
              items={items}
              counts={counts}
              unsold={vendor.paid ? toReturn : unsold}
              next={<NextSeller to={`/events/view/${eventId}/settle`} />}
            />
          </>
        ) : (
          <p className="p-8 text-center text-muted-foreground">{tErrors('helper.payout')}</p>
        )
      }
    </SellerFrame>
  );
}
