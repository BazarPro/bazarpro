import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Gift, Image as ImageIcon, Printer } from 'lucide-react';
import { LabelPrintDialog } from '../../../components/products/LabelPrintDialog';
import { Button } from '../../../components/ui/button';
import { FormSection } from '../../../components/ui/form-section';
import { Label } from '../../../components/ui/label';
import { ListSkeleton } from '../../../components/ui/loading';
import { Notice } from '../../../components/ui/notice';
import { StorageImage } from '../../../components/ui/StorageImage';
import { Switch } from '../../../components/ui/switch';
import { labelMissing } from '../../../hooks/useMyProductsFilters';
import { api } from '../../../lib/api/functions';
import { useMutation, useQuery } from '../../../lib/api/react';
import type { Doc, DonationItem, Id } from '../../../lib/api/types';
import { getUserFacingErrorMessage } from '../../../lib/errors';
import { getEventProductStatusTitle } from '../../../lib/eventProductStatus';
import { formatItemPrice } from '../../../lib/productDisplay';
import { resolveEventFeatures } from '../../../shared/eventFeatures';

/** Which of their unsold items the seller leaves to the bazaar as a donation (#423). */
export function DonationSection({ event }: { event: Pick<Doc<'events'>, '_id' | 'features'> }) {
  const { t } = useTranslation(['leftovers', 'product']);
  const items = useQuery(api.donations.getMyItems, { eventId: event._id });
  const products = useQuery(api.products.getMyProducts);
  const setReleased = useMutation(api.donations.setReleased);
  // What is being saved shows at once
  const [saving, setSaving] = useState<{ ids: Set<string>; released: boolean } | null>(null);
  const [printing, setPrinting] = useState(false);

  const open = (items ?? []).filter((item) => item.changeable);
  const donated = (items ?? []).filter((item) => item.status === 'donated');
  const isReleased = (item: DonationItem) =>
    saving?.ids.has(item.productId) ? saving.released : item.released;
  const releasedCount = open.filter(isReleased).length;
  // Changing the choice outdates a label that is not on a handed-in item yet
  const announced = new Set<string>(
    open.filter((item) => item.status === 'announced').map((item) => item.productId)
  );
  const toPrint = (products ?? [])
    .filter((product) => announced.has(product._id) && labelMissing(product))
    .map((product) => product._id);

  const change = async (productIds: Id<'products'>[], released: boolean) => {
    setSaving({ ids: new Set(productIds), released });
    try {
      await setReleased({ eventId: event._id, productIds, released });
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setSaving(null);
    }
  };

  return (
    <FormSection
      icon={Gift}
      title={t('donate.title')}
      description={t('donate.purpose', {
        purpose: resolveEventFeatures(event).donationPurpose ?? '',
      })}
      info={t('donate.info')}
    >
      {!items ? (
        <ListSkeleton rows={3} />
      ) : open.length + donated.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('donate.empty')}</p>
      ) : (
        <div className="space-y-4">
          {toPrint.length > 0 && (
            <Notice
              variant="warning"
              icon={Printer}
              title={t('donate.labels', { count: toPrint.length })}
              action={
                <Button variant="outline" size="sm" onClick={() => setPrinting(true)}>
                  {t('donate.print')}
                </Button>
              }
            >
              {t('donate.labelsText')}
            </Notice>
          )}
          <div className="rounded-lg border">
            {open.length > 1 && (
              <div className="flex items-center gap-3 border-b bg-muted/40 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <Label htmlFor="donate-all" className="cursor-pointer font-medium">
                    {t('donate.all')}
                  </Label>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {t('donate.count', { released: releasedCount, total: open.length })}
                  </p>
                </div>
                <Switch
                  id="donate-all"
                  checked={releasedCount === open.length}
                  disabled={!!saving}
                  onCheckedChange={(checked) =>
                    void change(
                      open.map((item) => item.productId),
                      !!checked
                    )
                  }
                />
              </div>
            )}
            <ul className="divide-y">
              {[...open, ...donated].map((item) => (
                <li key={item.productId} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
                    {item.image ? (
                      <StorageImage
                        storageId={item.image}
                        alt=""
                        className="size-full object-cover"
                      />
                    ) : (
                      <ImageIcon className="size-5 text-muted-foreground/40" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{item.title}</span>
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {[
                        item.price === 0
                          ? t('price.free', { ns: 'product' })
                          : formatItemPrice(item.price),
                        item.size,
                        // Returned by the cron only: nobody handed it over yet
                        getEventProductStatusTitle(item.autoReturned ? 'available' : item.status),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  {item.changeable && (
                    <Switch
                      aria-label={t('donate.item', { title: item.title })}
                      checked={isReleased(item)}
                      disabled={!!saving}
                      onCheckedChange={(checked) => void change([item.productId], !!checked)}
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
          {open.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('donate.until')}
              {open.some((item) => item.status === 'available') && ` ${t('donate.handedIn')}`}
            </p>
          )}
        </div>
      )}
      <LabelPrintDialog
        open={printing}
        onOpenChange={setPrinting}
        selection={toPrint}
        eventId={event._id}
      />
    </FormSection>
  );
}
