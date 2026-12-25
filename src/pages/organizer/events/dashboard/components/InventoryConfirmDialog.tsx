import { useEffect, useState } from 'react';
import type { InventoryActionType } from '../../../../../hooks/useInventoryActions';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { Label } from '../../../../../components/ui/label';
import { Input } from '../../../../../components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../components/ui/select';
import type { Doc, Id, VendorWithCalculations } from '../../../../../lib/api/types';
import { SellerIdCheck } from '../../../../../components/sellers/SellerIdCheck';
import { FeeGroupCheck } from '../../../../../components/sellers/FeeGroupCheck';
import { formatPrice } from '../../../../../lib/utils';
import { useTranslation } from 'react-i18next';

interface InventoryConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: InventoryActionType | null;
  productTitle?: string;
  /** For “undo sale” only: what the buyer paid and gets back. */
  saleAmount?: number;
  /** For “undo sale” only: the bazaar takes price offers, which open again */
  priceOffers?: boolean;
  /** For “accept product” only: event location categories (empty / undefined = no dropdown). */
  locationCategories?: Doc<'eventLocationCategories'>[] | undefined;
  /** For “accept product” only: current organizer note (e.g. key board hook). */
  initialNote?: string;
  /** For “accept product” only: the seller whose details the intake records (fixedSellerData). */
  idCheck?: VendorWithCalculations | undefined;
  /** For “accept product” only: a self-declared fee group to check first (#302) */
  feeGroupCheck?: React.ComponentProps<typeof FeeGroupCheck> | undefined;
  onConfirm: (options?: {
    locationCategoryId?: Id<'eventLocationCategories'>;
    internalNote?: string;
  }) => void | Promise<void>;
  isSubmitting?: boolean;
}

export function InventoryConfirmDialog({
  open,
  onOpenChange,
  type,
  productTitle,
  saleAmount,
  priceOffers,
  locationCategories,
  initialNote,
  idCheck,
  feeGroupCheck,
  onConfirm,
  isSubmitting,
}: InventoryConfirmDialogProps) {
  const { t } = useTranslation('organizer');
  const [acceptLocation, setAcceptLocation] = useState<string>('none');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (open) {
      setAcceptLocation('none');
      setNote(initialNote ?? '');
    }
  }, [open, type, initialNote]);

  if (!type) return null;

  const getDialogContent = () => {
    switch (type) {
      case 'undoSale':
        return {
          title: t('confirm.undoSaleTitle'),
          description: [
            t('confirm.undoSaleText', {
              title: productTitle,
              money:
                saleAmount !== undefined
                  ? t('confirm.theAmount', { amount: formatPrice(saleAmount) })
                  : t('confirm.theirMoney'),
            }),
            ...(priceOffers ? [t('confirm.undoSaleOffers')] : []),
          ].join(' '),
          actionLabel: t('confirm.undoSaleAction'),
        };
      case 'undoReturn':
        return {
          title: t('confirm.undoReturnTitle'),
          description: t('confirm.undoReturnText', { title: productTitle }),
          actionLabel: t('confirm.undoReturnAction'),
        };
      case 'donate':
        return {
          title: t('team.confirmTitle', { ns: 'leftovers' }),
          description: t('team.confirmText', { ns: 'leftovers', title: productTitle }),
          actionLabel: t('team.confirmAction', { ns: 'leftovers' }),
        };
      case 'undoDonation':
        return {
          title: t('team.undoTitle', { ns: 'leftovers' }),
          description: t('team.undoText', { ns: 'leftovers', title: productTitle }),
          actionLabel: t('team.undo', { ns: 'leftovers' }),
        };
      case 'markAvailable':
        return {
          title: t('confirm.acceptTitle'),
          description: t('confirm.acceptText', { title: productTitle }),
          actionLabel: t('confirm.acceptAction'),
        };
      default:
        return {
          title: t('confirm.defaultTitle'),
          description: t('confirm.defaultText'),
          actionLabel: t('confirm.defaultAction'),
        };
    }
  };

  const content = getDialogContent();
  const showLocationSelect =
    type === 'markAvailable' && locationCategories && locationCategories.length > 0;

  const runConfirm = () => {
    if (type === 'markAvailable') {
      void onConfirm({
        ...(acceptLocation !== 'none'
          ? { locationCategoryId: acceptLocation as Id<'eventLocationCategories'> }
          : {}),
        internalNote: note,
      });
    } else {
      void onConfirm();
    }
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={content.title}
      description={content.description}
      confirmLabel={isSubmitting ? t('confirm.processing') : content.actionLabel}
      loading={isSubmitting}
      destructive={type === 'undoSale' || type === 'undoReturn' || type === 'undoDonation'}
      // A self-declared fee group is confirmed or removed first
      disabled={type === 'markAvailable' && !!feeGroupCheck}
      onConfirm={(e) => {
        e.preventDefault();
        runConfirm();
      }}
    >
      {type === 'markAvailable' && idCheck && <SellerIdCheck seller={idCheck} />}
      {type === 'markAvailable' && feeGroupCheck && <FeeGroupCheck {...feeGroupCheck} />}
      {showLocationSelect && (
        <div className="grid gap-2 py-2">
          <Label htmlFor="accept-location" className="text-foreground">
            {t('confirm.location')}
          </Label>
          <Select value={acceptLocation} onValueChange={setAcceptLocation} disabled={isSubmitting}>
            <SelectTrigger id="accept-location" className="w-full">
              <SelectValue placeholder={t('confirm.noLocation')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t('confirm.noLocation')}</SelectItem>
              {locationCategories.map((c) => (
                <SelectItem key={c._id} value={c._id}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {type === 'markAvailable' && (
        <div className="grid gap-2 py-2">
          <Label htmlFor="accept-note" className="text-foreground">
            {t('confirm.note')}
          </Label>
          <Input
            id="accept-note"
            value={note}
            maxLength={500}
            placeholder={t('confirm.notePlaceholder')}
            onChange={(e) => setNote(e.target.value)}
            disabled={isSubmitting}
          />
          <p className="text-xs text-muted-foreground">{t('confirm.noteHint')}</p>
        </div>
      )}
    </ConfirmDialog>
  );
}
