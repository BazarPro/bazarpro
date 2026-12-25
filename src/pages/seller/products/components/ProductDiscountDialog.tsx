import { Notice } from '../../../../components/ui/notice';
import { formatItemPrice } from '../../../../lib/productDisplay';
import { ConfirmDialog } from '../../../../components/ui/confirm-dialog';
import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '../../../../components/ui/dialog';
import { Button } from '../../../../components/ui/button';
import { Label } from '../../../../components/ui/label';
import { formatPrice } from '../../../../lib/utils';
import { discountedPrice } from '../../../../shared/eventFeatures';
import { Trans, useTranslation } from 'react-i18next';

interface ProductDiscountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productTitle: string;
  originalPrice: number;
  currentDiscount: number;
  onSave: (discount: number) => Promise<void>;
  isSaving: boolean;
  /** Highest discount the event allows (default 50). */
  maxDiscount?: number;
}

export function ProductDiscountDialog({
  open,
  onOpenChange,
  productTitle,
  originalPrice,
  currentDiscount,
  onSave,
  isSaving,
  maxDiscount = 50,
}: ProductDiscountDialogProps) {
  const { t } = useTranslation('product');
  const [discount, setDiscount] = useState(currentDiscount);
  const [showConfirm, setShowConfirm] = useState(false);

  useEffect(() => {
    if (open) {
      setDiscount(currentDiscount);
    }
  }, [open, currentDiscount]);

  // Rounded as at the cash desk; the reduction is what is left, so both sum up (#489)
  const newPrice = discountedPrice(originalPrice, discount);
  // Discounts never go down. If the organizer lowered the maximum below the current
  // discount, the discount stays as it is and cannot be raised any further.
  const atMaximum = currentDiscount >= maxDiscount;
  // The range input counts its steps from `min`, so 5 % steps only work from a multiple of 5.
  const step = maxDiscount % 5 === 0 && currentDiscount % 5 === 0 ? 5 : 1;

  const handleRequestSave = () => {
    setShowConfirm(true);
  };

  const handleConfirmSave = async () => {
    await onSave(discount);
    setShowConfirm(false);
    onOpenChange(false);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('discountDialog.title')}</DialogTitle>
            <DialogDescription>
              {t('discountDialog.description', { title: productTitle, max: maxDiscount })}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-6 py-4">
            <Notice variant="warning">
              <Trans i18nKey="discountDialog.onlyIncrease" ns="product" components={{ b: <b /> }} />
            </Notice>

            {atMaximum ? (
              <p className="text-sm text-muted-foreground">
                {t('discountDialog.atMaximum', { current: currentDiscount, max: maxDiscount })}
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <Label htmlFor="discount-slider">
                    {t('discountDialog.discount', { percent: discount })}
                  </Label>
                  <span className="text-sm font-medium text-destructive">
                    −{formatPrice(originalPrice - newPrice)} €
                  </span>
                </div>
                <input
                  id="discount-slider"
                  type="range"
                  min={currentDiscount}
                  max={maxDiscount}
                  step={step}
                  value={discount}
                  onChange={(e) => setDiscount(parseInt(e.target.value))}
                  className="w-full h-2 bg-secondary rounded-lg appearance-none cursor-pointer accent-primary"
                />
                <div className="flex justify-between text-xs text-muted-foreground px-1">
                  <span>{currentDiscount}%</span>
                  <span>{Math.max(currentDiscount, Math.round(maxDiscount / 2))}%</span>
                  <span>{maxDiscount}%</span>
                </div>
              </div>
            )}
            <div className="bg-muted p-4 rounded-lg space-y-2">
              <div className="flex justify-between text-sm">
                <span>{t('discountDialog.originalPrice')}</span>
                <span>{formatItemPrice(originalPrice)}</span>
              </div>
              <div className="flex justify-between font-bold text-lg">
                <span>{t('discountDialog.newPrice')}</span>
                <span className={discount > 0 ? 'text-destructive' : ''}>
                  {formatItemPrice(newPrice)}
                </span>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
              {t('actions.cancel', { ns: 'common' })}
            </Button>
            <Button
              onClick={handleRequestSave}
              disabled={isSaving || atMaximum || discount === currentDiscount}
            >
              {t('discountDialog.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={showConfirm}
        onOpenChange={setShowConfirm}
        title={t('discountDialog.confirmTitle')}
        description={
          <Trans
            i18nKey="discountDialog.confirmText"
            ns="product"
            values={{
              title: productTitle,
              percent: discount,
              price: formatPrice(newPrice),
            }}
            components={{ b: <b />, br: <br /> }}
          />
        }
        confirmLabel={isSaving ? t('discountDialog.saving') : t('discountDialog.apply')}
        loading={isSaving}
        onConfirm={(e) => {
          e.preventDefault();
          handleConfirmSave();
        }}
      />
    </>
  );
}
