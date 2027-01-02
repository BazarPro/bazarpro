import { Notice } from '../../../components/ui/notice';
import { PageHeader } from '../../../components/ui/page-header';
import { ConfirmDialog } from '../../../components/ui/confirm-dialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../../../components/ui/button';

import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { useApiClient, useMutation, useQuery } from '../../../lib/api/react';
import { api } from '../../../lib/api/functions';
import type { Doc, Id } from '../../../lib/api/types';
import { useForm, FormProvider, useWatch, type FieldErrors } from 'react-hook-form';
import { useLeaveWarning } from '../../../hooks/useLeaveWarning';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MyProductBasicInfo } from './components/MyProductBasicInfo';
import { MyProductEditImages } from './components/MyProductEditImages';
import { MyProductSelectEvents } from './components/MyProductSelectEvents';
import { isPriceInRange, PRODUCT_CONDITIONS } from '../../../shared/constants';
import {
  getItemRegistrationState,
  missingForEvent,
  resolveEventFeatures,
} from '../../../shared/eventFeatures';
import { getCategoryFields } from '../../../shared/categoryFields';
import { isCategoryAllowed } from '../../../shared/categoryTree';
import { uploadImages } from '../../../lib/uploadImages';
import {
  isMinimumPriceBelowPrice,
  minimumPriceError,
  productExtrasDefaults,
  productExtrasFields,
  productExtrasPayload,
} from '../../../lib/productExtras';
import { toast } from 'sonner';
import { getUserFacingErrorMessage } from '../../../lib/errors';
import { setParticipantOnboardingPending } from '../../../lib/onboardingTrigger';
import { Copy, Lock, Trash2 } from 'lucide-react';
import { MyProductDescription, MyProductNegotiation } from './components/MyProductExtras';
import { zodMessage } from '../../../i18n/zodMessage';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { PageSkeleton } from '../../../components/ui/loading';
import { FormSaveBar } from '../../../components/ui/form-save-bar';

/**
 * Create / Edit Form for a Users Product
 */

function buildProductSchema(t: TFunction<'seller'>) {
  return z
    .object({
      title: z.string().min(3, t('form.titleTooShort')),
      description: z.string(),
      condition: z
        .enum(PRODUCT_CONDITIONS)
        .optional()
        .refine((value) => value !== undefined, {
          message: t('form.conditionRequired'),
        }),
      imageFiles: z.array(z.instanceof(File)).optional(),
      categoryId: z.string().min(1, t('form.categoryRequired')),
      price: z
        .number(zodMessage('form.priceRequired', 'seller'))
        .min(0, t('form.priceNegative'))
        .refine(isPriceInRange, t('form.priceTooHigh')),
      readyForSale: z.boolean(),

      //to add product to events:
      eventIds: z.optional(z.array(z.string())),
      ...productExtrasFields(),
    })
    .refine(isMinimumPriceBelowPrice, minimumPriceError());
}

type ProductFormData = z.infer<ReturnType<typeof buildProductSchema>>;

/** Values a copy of another item starts from. */
function prefillOf(
  source: Pick<
    Doc<'products'>,
    'title' | 'description' | 'condition' | 'productCategory' | 'price'
  > &
    Parameters<typeof productExtrasDefaults>[0]
): Partial<ProductFormData> {
  return {
    title: source.title,
    description: source.description,
    condition: source.condition,
    categoryId: source.productCategory,
    price: source.price,
    ...productExtrasDefaults(source),
  };
}

export function ProductForm() {
  const { t } = useTranslation('seller');
  const productSchema = useMemo(() => buildProductSchema(t), [t]);
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const productId = params.productId as Id<'products'> | undefined;

  const currentUser = useQuery(api.users.viewer);
  const registeredEvents = useQuery(api.events.getMyRegisteredEvents, { includePast: true });
  const categoryList = useQuery(api.categories.getAllCategories);
  const fixedData = useQuery(
    api.eventProducts.getFixedItemData,
    productId ? { productId: productId as Id<'products'> } : 'skip'
  );
  const isLocked = useQuery(
    api.eventProducts.isProductLockedForSeller,
    productId ? { productId } : 'skip'
  );
  const canDelete =
    useQuery(api.products.canDeleteProduct, productId ? { productId } : 'skip') ?? !isLocked;

  const addProduct = useMutation(api.products.addProduct);
  const updateProduct = useMutation(api.products.updateProduct);
  const setProductEvents = useMutation(api.eventProducts.setProductEvents);
  const client = useApiClient();
  const generateUploadUrl = useMutation(api.products.generateUploadUrl);
  const deleteProduct = useMutation(api.products.deleteProduct);

  const isEditing = !!productId;
  // "Add a similar item": the form starts as a copy, photos included
  const copyFrom =
    (!isEditing && (location.state?.copyFrom as Id<'products'> | undefined)) || undefined;
  const copySource = useQuery(api.products.getProduct, copyFrom ? { productId: copyFrom } : 'skip');
  const copyEventIds = useQuery(
    api.eventProducts.getEventIdsForProduct,
    copyFrom ? { productId: copyFrom } : 'skip'
  );
  const [moreOpen, setMoreOpen] = useState(false);

  const product = useQuery(api.products.getProduct, isEditing ? { productId: productId! } : 'skip');
  const productEventIds = useQuery(
    api.eventProducts.getEventIdsForProduct,
    isEditing && productId ? { productId: productId! } : 'skip'
  );

  const existingImageUrlsQuery = useQuery(
    api.products.getImageUrls,
    isEditing && product && product.images.length > 0 ? { storageIds: product.images } : 'skip'
  );

  const [existingImageUrls, setExistingImageUrls] = useState<string[]>([]);
  const [existingImageIds, setExistingImageIds] = useState<Id<'_storage'>[]>([]);
  const [imageUploadKey, setImageUploadKey] = useState(0);

  const methods = useForm<ProductFormData>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      title: '',
      description: '',
      condition: undefined,
      categoryId: '',
      price: NaN,
      eventIds: location.state?.initialEventId ? [location.state.initialEventId] : [],
      imageFiles: [],
      readyForSale: true,
      ...productExtrasDefaults(),
    },
  });

  const {
    handleSubmit,
    reset,
    setError,
    clearErrors,
    formState: { isSubmitting, isDirty },
  } = methods;

  const selectedEventIds = useWatch({ control: methods.control, name: 'eventIds' }) ?? [];
  const statusAt = new Map(product?.eventStatuses?.map((at) => [at.eventId, at.status]));
  // What the chosen bazaars ask for: not those that are over or gave the item back
  const now = Date.now();
  const chosenEvents = (registeredEvents ?? []).filter(
    (event) =>
      selectedEventIds.includes(event._id) &&
      event.endDate >= now &&
      !['returned', 'rejected', 'sold', 'donated'].includes(statusAt.get(event._id) ?? '')
  );
  // Sold or donated: nothing is left to edit. At a bazaar: only what the team did not take
  // in and the label does not show (#482)
  const gone =
    !!product?.sold || !!product?.eventStatuses?.some(({ status }) => status === 'donated');
  const handedIn = !!product?.isLocked && !gone;
  // What is filled in there shows at once, and so does all that can still change
  const [description, minimumPrice, acceptsOffers] = useWatch({
    control: methods.control,
    name: ['description', 'minimumPrice', 'acceptsOffers'],
  });
  const moreFilled = !!description || minimumPrice !== undefined || !!acceptsOffers;
  useEffect(() => {
    if (moreFilled || handedIn) setMoreOpen(true);
  }, [moreFilled, handedIn]);
  // Photos are optional unless a chosen event requires one
  const eventsRequiringPhoto = chosenEvents.filter((event) =>
    missingForEvent({ images: [] }, event).includes('photo')
  );
  // Category fields a chosen event requires, e.g. the frame number
  const requiredFields = [
    ...new Set(chosenEvents.flatMap((event) => resolveEventFeatures(event).requiredFields ?? [])),
  ];

  // Live updates fill the form, but never over what the user is typing
  useEffect(() => {
    if (product && productEventIds !== undefined && !isDirty) {
      reset({
        title: product.title,
        description: product.description,
        condition: product.condition ?? 'very-good',
        categoryId: product.productCategory,
        price: product.price,
        imageFiles: [],
        readyForSale: product.readyForSale,
        eventIds: productEventIds,
        ...productExtrasDefaults(product),
      });
      setExistingImageIds(product.images);
    }
  }, [product, productEventIds, isDirty, reset]);

  // The copy fills the form once its item and bazaars are loaded; bazaars that are over or
  // take no more items (#331) stay out
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copyFrom || copied || !copySource || copyEventIds === undefined || !registeredEvents) {
      return;
    }
    const now = Date.now();
    const upcoming = new Set(
      registeredEvents
        .filter((event) => getItemRegistrationState(event, now).open)
        .map((event) => event._id as string)
    );
    reset({
      ...methods.getValues(),
      ...prefillOf(copySource),
      imageFiles: [],
      eventIds: copyEventIds.filter((id) => upcoming.has(id)),
    });
    setExistingImageIds(copySource.images);
    setCopied(true);
  }, [copyFrom, copied, copySource, copyEventIds, registeredEvents, reset, methods]);

  // A new item with only one bazaar to go to: chosen already, else it would miss labels
  // and intake until the seller notices the empty box
  const preselected = useRef(false);
  useEffect(() => {
    if (isEditing || copyFrom || preselected.current || !registeredEvents) return;
    preselected.current = true;
    const now = Date.now();
    const upcoming = registeredEvents.filter((event) => getItemRegistrationState(event, now).open);
    const given = methods.getValues('eventIds');
    if (given?.length) {
      // Came from a bazaar that takes no more items (#331): the item is created without it
      const open = given.filter((id) => upcoming.some((event) => event._id === id));
      if (open.length < given.length) methods.setValue('eventIds', open, { shouldDirty: false });
      return;
    }
    if (upcoming.length === 1) {
      methods.setValue('eventIds', [upcoming[0]._id as string], { shouldDirty: false });
    }
  }, [isEditing, copyFrom, registeredEvents, methods]);

  const copyImageUrls = useQuery(
    api.products.getImageUrls,
    copySource && copySource.images.length > 0 ? { storageIds: copySource.images } : 'skip'
  );
  useEffect(() => {
    if (copyImageUrls) setExistingImageUrls(copyImageUrls.filter(Boolean) as string[]);
  }, [copyImageUrls]);

  useEffect(() => {
    if (existingImageUrlsQuery) {
      setExistingImageUrls(existingImageUrlsQuery.filter(Boolean) as string[]);
    }
  }, [existingImageUrlsQuery]);

  // The photos already saved are kept outside the form
  const imagesChanged =
    !!product && existingImageIds.join() !== (product.images as string[]).join();
  const editDirty = isDirty || imagesChanged;
  const leaveWarning = useLeaveWarning(isEditing && editDirty && !gone);

  /** A mistake must not hide in what is folded up */
  const showErrors = (errors: FieldErrors<ProductFormData>) => {
    if (errors.minimumPrice || errors.description) setMoreOpen(true);
  };

  const onSubmit = async (data: ProductFormData, createAnother = false) => {
    if (!currentUser) return;
    if (gone) {
      toast.error(t('form.locked'));
      return;
    }

    const incomingImagesCount = data.imageFiles?.length ?? 0;
    if (eventsRequiringPhoto.length > 0 && existingImageIds.length + incomingImagesCount === 0) {
      setError('imageFiles', {
        type: 'manual',
        message: t('form.imageRequiredFor', {
          events: eventsRequiringPhoto.map((event) => event.title).join(', '),
        }),
      });
      return;
    }
    clearErrors('imageFiles');

    // The deadline may have passed while the form was open: before the item is saved
    const closed = chosenEvents.find(
      (event) =>
        !productEventIds?.includes(event._id) && !getItemRegistrationState(event, Date.now()).open
    );
    if (closed) {
      toast.error(t('form.itemRegistrationClosed', { event: closed.title }));
      return;
    }

    // The picker only offers what the bazaars take; a category chosen before stays
    const refusing = chosenEvents.find(
      (event) => !isCategoryAllowed(data.categoryId, event.categories, categoryList)
    );
    if (refusing && !fixedData?.fixed && !handedIn) {
      toast.error(t('form.categoryNotAllowedShort', { event: refusing.title }));
      return;
    }

    const categoryFields = getCategoryFields(data.categoryId, categoryList);
    const missingField = categoryFields.find(
      (field) => requiredFields.includes(field.key) && !data.attributes?.[field.key]?.trim()
    );
    if (missingField && !handedIn) {
      const events = chosenEvents
        .filter((event) => resolveEventFeatures(event).requiredFields?.includes(missingField.key))
        .map((event) => event.title)
        .join(', ');
      setError(`attributes.${missingField.key}` as never, {
        type: 'manual',
        message: t('form.fieldRequiredFor', { events }),
      });
      return;
    }

    if (!data.condition) {
      setError('condition', {
        type: 'manual',
        message: t('form.conditionRequired'),
      });
      return;
    }
    clearErrors('condition');
    const { condition } = data;

    const newImageStorageIds = await uploadImages(client, data.imageFiles ?? [], generateUploadUrl);
    const finalImageIds = [...existingImageIds, ...newImageStorageIds];
    const shouldStartOnboardingAfterCreate = !isEditing && Boolean(location.state?.initialEventId);

    try {
      if (isEditing && productId) {
        // In one step: the server checks the new data against the bazaars chosen now
        await updateProduct({
          productId,
          title: data.title,
          description: data.description,
          condition,
          productCategory: data.categoryId as Id<'categories'>,
          images: finalImageIds,
          price: data.price,
          readyForSale: true,
          ...productExtrasPayload(data),
          eventIds: (data.eventIds ?? []).map((id) => id as Id<'events'>),
        });
        toast.success(t('form.updated'));
      } else {
        const newProductId = await addProduct({
          title: data.title,
          vendorId: currentUser._id,
          description: data.description,
          condition: data.condition,
          images: finalImageIds,
          productCategory: data.categoryId as Id<'categories'>,
          price: data.price,
          readyForSale: true,
          sold: false,
          ...productExtrasPayload(data),
        });
        if (data.eventIds && data.eventIds.length > 0) {
          await setProductEvents({
            productId: newProductId,
            eventIds: data.eventIds.map((id) => id as Id<'events'>),
          });
        }
        toast.success(
          createAnother ? t('form.createdNext', { title: data.title }) : t('form.created')
        );
        if (shouldStartOnboardingAfterCreate) {
          setParticipantOnboardingPending();
        }

        if (createAnother) {
          // Keep bazaar (eventIds) and category (categoryId) for the next item;
          // reset title, price, description, images, extras.
          reset({
            title: '',
            description: '',
            condition: data.condition,
            categoryId: data.categoryId,
            price: NaN,
            imageFiles: [],
            readyForSale: true,
            eventIds: data.eventIds ?? [],
            ...productExtrasDefaults(),
          });
          setExistingImageIds([]);
          setExistingImageUrls([]);
          setImageUploadKey((k) => k + 1);
          window.scrollTo({ top: 0, behavior: 'smooth' });
          methods.setFocus('title');
          return;
        }
      }

      leaveWarning.allow();
      navigate('/my-products');
    } catch (error) {
      console.error('Failed to save product:', error);
      toast.error(t('form.saveFailed'), {
        description: getUserFacingErrorMessage(error),
      });
    }
  };

  const handleDelete = async () => {
    await deleteProduct({ id: productId as Id<'products'> });
    leaveWarning.allow();
    navigate('/my-products');
  };

  if ((isEditing && product === undefined) || (copyFrom && copySource === undefined)) {
    return <PageSkeleton variant="form" />;
  }
  if (isEditing && product === null) {
    return <div>{t('form.notFound')}</div>;
  }

  // A photo, a name, a price and a category are enough; the rest waits folded up
  const more = (
    <details
      open={moreOpen}
      onToggle={(toggled) => setMoreOpen(toggled.currentTarget.open)}
      className="rounded-lg border"
    >
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
        {t('form.more')}{' '}
        <span className="font-normal text-muted-foreground">{t('form.moreText')}</span>
      </summary>
      <div className="space-y-5 px-4 pb-4">
        <MyProductDescription />
        <MyProductNegotiation />
      </div>
    </details>
  );

  const disabled = isSubmitting || !currentUser;
  const discard = () => {
    reset();
    if (product) setExistingImageIds(product.images);
    setImageUploadKey((key) => key + 1);
  };

  const images = (
    <MyProductEditImages
      key={imageUploadKey}
      existingImageUrls={existingImageUrls}
      setExistingImageIds={setExistingImageIds}
      existingImageIds={existingImageIds}
      eventsRequiringPhoto={eventsRequiringPhoto.map((event) => event.title)}
      bazaars={chosenEvents}
      fixed={isEditing && (handedIn || (fixedData?.fixed ?? true))}
      hint={!isEditing && existingImageIds.length === 0}
    />
  );

  return (
    <div>
      <div>
        <div className="page-narrow">
          <PageHeader
            trail={[{ label: t('menu.myProducts', { ns: 'common' }), to: '/my-products' }]}
            title={isEditing ? t('form.editTitle') : t('form.newTitle')}
            className="mb-8"
          />

          {gone ? (
            <Notice variant="warning" className="mb-6" icon={Lock}>
              {t('form.goneHint')}
            </Notice>
          ) : handedIn ? (
            <Notice className="mb-6" icon={Lock}>
              {t('form.handedInHint')}
            </Notice>
          ) : (
            fixedData?.fixed && (
              <Notice className="mb-6" icon={Lock}>
                {t('form.fixedHint')}
              </Notice>
            )
          )}

          {copySource && (
            <Notice className="mb-6" icon={Copy}>
              {t('form.copyOf', { title: copySource.title })}
            </Notice>
          )}

          <FormProvider {...methods}>
            <form
              onSubmit={handleSubmit((data) => onSubmit(data, false), showErrors)}
              className="space-y-6"
            >
              <fieldset disabled={gone} className="min-w-0 space-y-6 disabled:opacity-60">
                {/* A new item starts with the photo: name and category can be suggested from it */}
                {!isEditing && images}
                <MyProductBasicInfo
                  bazaars={chosenEvents}
                  requiredFields={requiredFields}
                  fixedFields={fixedData?.fixed ? fixedData.fieldKeys : undefined}
                  handedIn={handedIn}
                  description={null}
                  negotiation={more}
                />
                {isEditing && images}

                <div className="bg-card rounded-xl border p-5 sm:p-6">
                  <MyProductSelectEvents announcedEvents={productEventIds} statusAt={statusAt} />
                </div>
              </fieldset>

              <FormSaveBar
                status={isEditing}
                dirty={isEditing && editDirty}
                saving={isSubmitting}
                disabled={!currentUser || gone || (isEditing && !editDirty)}
                onDiscard={isEditing ? discard : undefined}
                saveAriaLabel={isEditing ? undefined : t('form.create')}
                // Phones: both side by side with short words, the bar stays one row high
                saveClassName={isEditing ? undefined : 'min-w-0 sm:flex-1'}
                saveLabel={
                  isEditing ? (
                    t('form.saveChanges')
                  ) : (
                    <>
                      <span className="sm:hidden">{t('form.createShort')}</span>
                      <span className="max-sm:hidden">{t('form.create')}</span>
                    </>
                  )
                }
              >
                {!isEditing && (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-w-0 flex-1"
                    disabled={disabled}
                    aria-label={t('form.createAndNext')}
                    onClick={handleSubmit((data) => onSubmit(data, true), showErrors)}
                  >
                    <span className="sm:hidden">{t('form.createAndNextShort')}</span>
                    <span className="max-sm:hidden">{t('form.createAndNext')}</span>
                  </Button>
                )}
                {productId && (
                  <ConfirmDialog
                    trigger={
                      <Button variant="danger" disabled={!canDelete}>
                        <Trash2 className="h-4 w-4" />
                        {t('form.delete')}
                      </Button>
                    }
                    title={t('owner.confirmTitle', { ns: 'product' })}
                    description={t('owner.confirmDelete', { ns: 'product' })}
                    confirmLabel={t('form.deleteAction')}
                    onConfirm={handleDelete}
                    destructive
                  />
                )}
              </FormSaveBar>
            </form>
          </FormProvider>
          {leaveWarning.dialog}
        </div>
      </div>
    </div>
  );
}
