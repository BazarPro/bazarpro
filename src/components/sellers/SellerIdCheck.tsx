import { Notice } from '../../components/ui/notice';
import { useState } from 'react';
import { IdCard, Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Id, VendorWithCalculations } from '../../lib/api/types';
import { countryName } from '../../i18n/countries';
import { lacksAddress } from '../../lib/walkInDetails';
import { Button } from '../ui/button';
import { WalkInSellerDialog } from '../walkIn/WalkInSellerDialog';

/**
 * Bazaars with fixedSellerData: name and address as they will be recorded with the first
 * accepted item, to compare with the ID card before the intake. The details of a seller
 * without an account are corrected right here: they have no profile (#473).
 */
export function SellerIdCheck({
  eventId,
  seller,
  withContact,
}: {
  eventId: Id<'events'>;
  seller: VendorWithCalculations;
  /** Whether the viewer may see phone and mail, as in WalkInSellerDialog */
  withContact: boolean;
}) {
  const { t } = useTranslation('organizer');
  const [editing, setEditing] = useState(false);
  const name = [seller.firstName, seller.lastName].filter(Boolean).join(' ') || seller.name;
  const place = [seller.zipCode, seller.city].filter(Boolean).join(' ');
  const walkIn = !!seller.managedByEventId;
  const missing = lacksAddress(seller);
  const title = t(missing ? 'products.idCheckAddressMissing' : 'products.idCheckTitle');
  return (
    <Notice variant="warning" icon={IdCard} title={title} role="region" aria-label={title}>
      <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start">
        {/* Laid out like on the card, to hold it next to it */}
        <address className="shrink-0 rounded-md border bg-background px-3 py-2 text-sm text-foreground not-italic leading-snug sm:min-w-56">
          {name && <div className="font-semibold">{name}</div>}
          {seller.street && <div>{seller.street}</div>}
          {place && <div>{place}</div>}
          {seller.country && (
            <div className="text-muted-foreground">{countryName(seller.country)}</div>
          )}
        </address>
        <div className="space-y-2">
          <p>
            {t(
              missing
                ? 'products.idCheckAddressText'
                : walkIn
                  ? 'products.idCheckWalkIn'
                  : 'products.idCheckText'
            )}
          </p>
          {walkIn && (
            <Button
              type="button"
              variant={missing ? 'default' : 'outline'}
              size="sm"
              className={missing ? undefined : 'text-foreground'}
              onClick={() => setEditing(true)}
            >
              <Pencil className="h-4 w-4" />
              {t(missing ? 'walkIn.addAddress' : 'walkIn.edit')}
            </Button>
          )}
        </div>
      </div>
      {walkIn && (
        <WalkInSellerDialog
          eventId={eventId}
          seller={seller}
          withContact={withContact}
          open={editing}
          onOpenChange={setEditing}
        />
      )}
    </Notice>
  );
}
