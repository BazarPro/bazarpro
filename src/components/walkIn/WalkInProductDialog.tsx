import { useEffect, useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useApiClient, useMutation, useQuery } from '../../lib/api/react';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import type { Doc, Id, VendorWithCalculations } from '../../lib/api/types';
import { isPriceInRange, PRODUCT_CONDITIONS } from '../../shared/constants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { ImageUpload } from '../ui/ImageUpload';
import { Label } from '../ui/label';
import { MyProductBasicInfo } from '../../pages/seller/products/components/MyProductBasicInfo';
import {
  MyProductDescription,
  MyProductNegotiation,
} from '../../pages/seller/products/components/MyProductExtras';
import { useEarlyIntakeText } from '../scanner/EarlyIntakeDialog';
import { SellerIdCheck } from '../sellers/SellerIdCheck';
import { useNowPassing } from '../../hooks/useNowPassing';
import { earlyIntake } from '../../lib/intakeTime';
import { lacksAddress, needsIdCheck } from '../../lib/walkInDetails';
import { resolveEventFeatures } from '../../shared/eventFeatures';
import { MyProductPhotoSuggestions } from '../../pages/seller/products/components/MyProductPhotoSuggestions';
import {
  isMinimumPriceBelowPrice,
  minimumPriceError,
  productExtrasDefaults,
  productExtrasFields,
  productExtrasPayload,
} from '../../lib/productExtras';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { useTranslation } from 'react-i18next';
import { zodMessage } from '../../i18n/zodMessage';

const walkInProductSchema = z
  .object({
    title: z.string().min(3, zodMessage('form.titleTooShort', 'seller')),
    description: z.string(),
    condition: z.enum(PRODUCT_CONDITIONS, zodMessage('form.conditionRequired', 'seller')),
    categoryId: z.string().min(1, zodMessage('form.categoryRequired', 'seller')),
    price: z
      .number(zodMessage('walkIn.priceRequired', 'organizer'))
      .min(0, zodMessage('form.priceNegative', 'seller'))
      .refine(isPriceInRange, zodMessage('form.priceTooHigh', 'seller')),
    ...productExtrasFields(),
  })
  .refine(isMinimumPriceBelowPrice, minimumPriceError());

type WalkInProductFormData = z.infer<typeof walkInProductSchema>;

const EMPTY_FORM = {
  title: '',
  description: '',
  categoryId: '',
  // Empty: a forgotten price must not become a gift (#473)
  price: NaN,
  ...productExtrasDefaults(),
};

/** The form for an existing item, e.g. to fix a typo in title or price. */
function formFor(product: Doc<'products'>): WalkInProductFormData {
  return {
    title: product.title,
    description: product.description,
    condition: product.condition,
    categoryId: product.productCategory,
    price: product.price,
    ...productExtrasDefaults(product),
  };
}

/**
 * Organizer records an item for a walk-in seller, or changes one (`product`);
 * photos are optional. New photos of a changed item replace the old ones. A new item lies on
 * the table, so it is taken in right away unless the switch says otherwise (`seller`: what
 * the intake has to know about them).
 */
export function WalkInProductDialog({
  eventId,
  sellerId,
  sellerName,
  seller,
  withContact = false,
  product,
  open,
  onOpenChange,
}: {
  eventId: Id<'events'>;
  sellerId: Id<'users'>;
  sellerName: string;
  seller?: VendorWithCalculations;
  /** Whether the viewer may see phone and mail, as in SellerIdCheck */
  withContact?: boolean;
  product?: Doc<'products'>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('organizer');
  const earlyText = useEarlyIntakeText();
  const saveProduct = useMutation(api.walkInSellers.saveWalkInProduct);
  const event = useQuery(api.events.getEvent, open ? { id: eventId } : 'skip');
  const client = useApiClient();
  const generateUploadUrl = useMutation(api.products.generateUploadUrl);
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  // Remounts the upload field, so it starts empty for the next item
  const [uploadKey, setUploadKey] = useState(0);
  // Untouched: on, except in the days before the drop-off
  const [acceptWanted, setAcceptWanted] = useState<boolean>();
  const [moreOpen, setMoreOpen] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const methods = useForm<WalkInProductFormData>({
    resolver: zodResolver(walkInProductSchema),
    defaultValues: EMPTY_FORM,
  });
  const {
    handleSubmit,
    reset,
    setFocus,
    formState: { isSubmitting },
  } = methods;

  useEffect(() => {
    if (open) {
      reset(product ? formFor(product) : EMPTY_FORM);
      setImageFiles([]);
      setUploadKey((key) => key + 1);
      setAcceptWanted(undefined);
      setMoreOpen(!!product);
    }
    // Only when the dialog opens: live updates of the item must not reset the form
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reset]);

  // Straight on with the next item; after the render, as resetting forgets the fields
  useEffect(() => {
    if (savedCount > 0) setFocus('title');
  }, [savedCount, setFocus]);

  const now = useNowPassing([event?.startDate]);
  const early = event ? earlyIntake(event, now) : undefined;
  const refused = lacksAddress(seller)
    ? t('walkIn.acceptNeedsAddress')
    : seller?.feeGroup?.pending
      ? t('walkIn.acceptNeedsGroup')
      : undefined;
  const accept = !product && !!seller && !!event && !refused && (acceptWanted ?? !early);
  // Without the feature nobody asks for the price at the cash desk
  const negotiable =
    (!!event && resolveEventFeatures(event).minimumPrice) || product?.minimumPrice !== undefined;

  const uploadImages = async () => {
    const ids: Id<'_storage'>[] = [];
    for (const file of imageFiles) {
      const uploadUrl = await generateUploadUrl();
      try {
        ids.push(await client.upload(uploadUrl, file));
      } catch {
        throw new Error(t('walkIn.uploadFailed'));
      }
    }
    return ids;
  };

  const onSubmit = async (data: WalkInProductFormData, keepOpen: boolean) => {
    try {
      const images = await uploadImages();
      await saveProduct({
        eventId,
        sellerId,
        productId: product?._id,
        // Without new photos a changed item keeps its old ones
        images: product && images.length === 0 ? undefined : images,
        title: data.title,
        description: data.description,
        condition: data.condition,
        productCategory: data.categoryId as Id<'categories'>,
        price: data.price,
        ...productExtrasPayload(data),
        ...(accept && { accept }),
      });
      toast.success(
        t(product ? 'walkIn.itemUpdated' : accept ? 'walkIn.itemAccepted' : 'walkIn.itemSaved', {
          title: data.title,
        })
      );
      if (keepOpen) {
        // Keep the category for the next item, the rest starts empty
        reset({ ...EMPTY_FORM, categoryId: data.categoryId, condition: data.condition });
        setImageFiles([]);
        setUploadKey((key) => key + 1);
        setSavedCount((count) => count + 1);
      } else {
        onOpenChange(false);
      }
    } catch (error) {
      toast.error(t('walkIn.itemFailed'), {
        description: getUserFacingErrorMessage(error),
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {product
              ? t('walkIn.editItemTitle', { name: sellerName })
              : t('walkIn.itemTitle', { name: sellerName })}
          </DialogTitle>
          <DialogDescription>
            {product ? t('walkIn.editItemText') : t('walkIn.itemText')}
          </DialogDescription>
        </DialogHeader>
        {/* The proof needs an address before the first item is taken in */}
        {!product && seller && needsIdCheck(seller) && (
          <SellerIdCheck eventId={eventId} seller={seller} withContact={withContact} />
        )}
        <FormProvider {...methods}>
          <form
            onSubmit={handleSubmit(
              (data) => onSubmit(data, false),
              (errors) => errors.minimumPrice && setMoreOpen(true)
            )}
          >
            <MyProductBasicInfo
              bazaars={event ? [event] : []}
              description={null}
              negotiation={null}
            />
            {/* Rarely needed at the table: a name, a price and a category are enough */}
            <details
              open={moreOpen}
              onToggle={(toggled) => setMoreOpen(toggled.currentTarget.open)}
              className="mt-4 rounded-xl border bg-card"
            >
              <summary className="cursor-pointer px-5 py-3 text-sm font-medium sm:px-6">
                {t(negotiable ? 'walkIn.moreWithPrice' : 'walkIn.more')}
              </summary>
              <div className="space-y-5 px-5 pb-5 sm:px-6">
                <MyProductDescription />
                {negotiable && <MyProductNegotiation allowOffers={false} />}
                <div className="space-y-2">
                  <Label>{t('walkIn.images')}</Label>
                  {product && product.images.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {t('walkIn.existingPhotos', { count: product.images.length })}
                    </p>
                  )}
                  <ImageUpload key={uploadKey} onFilesChange={setImageFiles} />
                  {/* Not before: it loads the recognition, which most items here do not need */}
                  {moreOpen && (
                    <MyProductPhotoSuggestions
                      key={`suggestions-${uploadKey}`}
                      files={imageFiles}
                      bazaars={event ? [event] : []}
                    />
                  )}
                </div>
              </div>
            </details>
            {!product && seller && (
              <Label
                htmlFor="walkin-accept"
                className="mt-4 flex cursor-pointer items-center gap-3 rounded-xl border bg-card px-5 py-3 font-normal sm:px-6"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium leading-snug">{t('walkIn.accept')}</span>
                  <span className="block text-xs text-muted-foreground">
                    {refused ??
                      (early
                        ? earlyText(early)
                        : t(accept ? 'walkIn.acceptOn' : 'walkIn.acceptOff'))}
                  </span>
                </span>
                <Switch
                  id="walkin-accept"
                  checked={accept}
                  disabled={!!refused}
                  onCheckedChange={(on) => setAcceptWanted(!!on)}
                />
              </Label>
            )}
            <DialogFooter className="mt-4">
              {!product && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={handleSubmit(
                    (data) => onSubmit(data, true),
                    (errors) => errors.minimumPrice && setMoreOpen(true)
                  )}
                >
                  {t('walkIn.saveNext')}
                </Button>
              )}
              <Button type="submit" disabled={isSubmitting}>
                {t('walkIn.save')}
              </Button>
            </DialogFooter>
          </form>
        </FormProvider>
      </DialogContent>
    </Dialog>
  );
}
