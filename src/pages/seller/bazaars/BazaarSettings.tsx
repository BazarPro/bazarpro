import { Settings2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { VolunteerSignup } from '../../../components/helpers/VolunteerSignup';
import { LeaveBazaar } from '../../../components/participation/LeaveBazaar';
import { OwnPayoutChoice } from '../../../components/payouts/OwnPayoutChoice';
import { SellerSlots } from '../../../components/slots/SellerSlots';
import { Button } from '../../../components/ui/button';
import { EmptyState } from '../../../components/ui/empty-state';
import type { MyBazaar } from '../../../hooks/useMyBazaars';
import { BAZAAR_SETTINGS } from '../../../lib/myBazaarPath';
import { settlementEndsAt } from '../../../lib/settlementTime';
import { resolveEventFeatures } from '../../../shared/eventFeatures';
import { DonationSection } from '../leftovers/DonationSection';
import { PickupPassSection } from '../leftovers/PickupPassSection';

/**
 * What a seller sets for one bazaar: how the money comes, when they hand in and pick up, what
 * happens to unsold items, and helping. Each block shows only where the bazaar offers it.
 */
export function BazaarSettings({ bazaar }: { bazaar: MyBazaar }) {
  const { t } = useTranslation(['events', 'seller']);
  const { event, seller, helper, exclusion } = bazaar;
  const features = resolveEventFeatures(event);
  const now = Date.now();
  // As long as items are given back; at a direct sale they never leave the seller
  const leftovers = seller && !features.directSale && settlementEndsAt(event.endDate) > now;

  return (
    <>
      <div className="peer space-y-6 empty:hidden">
        {seller && features.bankTransfer && <OwnPayoutChoice eventId={event._id} />}
        {seller && features.timeSlots && <SellerSlots event={event} excluded={!!exclusion} />}
        {leftovers && (
          <Leftovers>
            {features.donations && <DonationSection event={event} />}
            <PickupPassSection eventId={event._id} eventTitle={event.title} />
          </Leftovers>
        )}
        {(seller || helper) && !exclusion && <VolunteerSignup event={event} />}
        {seller && !exclusion && event.endDate > now && (
          <LeaveBazaar
            event={event}
            trigger={
              <Button variant="ghost" className="text-muted-foreground hover:text-destructive">
                {t('search.leaveLabel')}
              </Button>
            }
          />
        )}
      </div>
      <EmptyState
        className="hidden peer-empty:block"
        icon={Settings2}
        title={t('seller:inbox.noSettings')}
        text={t('seller:inbox.noSettingsText')}
      />
    </>
  );
}

/** Links lead to it from the items and the ID card; what is above may load a moment longer */
function Leftovers({ children }: { children: React.ReactNode }) {
  const { hash, key } = useLocation();
  const block = useRef<HTMLDivElement>(null);
  const wanted = hash === BAZAAR_SETTINGS.leftovers;
  useEffect(() => {
    if (!wanted) return;
    const scroll = () => block.current?.scrollIntoView?.({ block: 'start' });
    scroll();
    const timer = setTimeout(scroll, 400);
    return () => clearTimeout(timer);
  }, [wanted, key]);
  return (
    <div ref={block} className="scroll-mt-24 space-y-6">
      {children}
    </div>
  );
}
