import { useState } from 'react';
import { ChevronDown, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useQuery } from '../../lib/api/react';
import type { Id, VendorWithCalculations } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import {
  downloadSellerPrintout,
  type SellerPrintout,
  type SellerPrintoutItem,
  type SellerPrintoutKind,
} from '../../lib/sellerPrintout';
import { downloadBasketLabel } from '../../lib/sortSheetsPdf';
import { LabelPrintDialog } from '../products/LabelPrintDialog';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

const fail = (error: unknown) => toast.error(getUserFacingErrorMessage(error));

/** Labels, item list and settlement of exactly one seller, for the items page and the details */
export function SellerPrintMenu({
  eventId,
  event,
  seller,
  items,
  vendors,
  className,
}: {
  eventId: Id<'events'>;
  event?: SellerPrintout['event'] | null;
  seller: VendorWithCalculations;
  /** All items of the seller at the bazaar */
  items: { _id: Id<'products'>; status: string }[];
  /** All sellers: a basket label tells when another one has the same mark */
  vendors?: VendorWithCalculations[];
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const categories = useQuery(api.categories.getAllCategories);
  const [labelsOpen, setLabelsOpen] = useState(false);

  const print = (kind: SellerPrintoutKind) => {
    if (!event) return;
    void downloadSellerPrintout(kind, {
      event,
      seller,
      // Rejected items never took part: neither the item list nor the settlement shows them
      items: items.filter((item) => item.status !== 'rejected') as unknown as SellerPrintoutItem[],
      categories,
    }).catch(fail);
  };
  const printBasketLabel = (sortCode: number) =>
    void downloadBasketLabel(
      { sortCode, name: seller.name ?? '-', sellerNumber: seller.sellerNumber },
      t('sellers.sortClashNote'),
      (vendors ?? []).flatMap((v) => (v.sortCode === undefined ? [] : [v.sortCode]))
    ).catch(fail);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className={className ?? 'gap-2'}>
            <Printer className="h-4 w-4" /> {t('products.print')}
            <ChevronDown className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={items.length === 0} onSelect={() => setLabelsOpen(true)}>
            {t('products.labelsPdf')}
          </DropdownMenuItem>
          {seller.sortCode !== undefined && (
            <DropdownMenuItem onSelect={() => printBasketLabel(seller.sortCode!)}>
              {t('products.printBasketLabel')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={items.length === 0} onSelect={() => print('items')}>
            {t('products.printItems')}
          </DropdownMenuItem>
          {!seller.amountsHidden && (
            <DropdownMenuItem onSelect={() => print('settlement')}>
              {t('products.printSettlement')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <LabelPrintDialog
        open={labelsOpen}
        onOpenChange={setLabelsOpen}
        selection={items.map((item) => item._id)}
        eventId={eventId}
      />
    </>
  );
}
