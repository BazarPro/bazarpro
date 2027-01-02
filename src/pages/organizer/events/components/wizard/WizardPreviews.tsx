import { PrintedLabel } from '../../../../../components/products/PrintedLabel';
import type { LabelMark } from '../../../../../shared/constants';
import {
  resolveEventFeatures,
  type StoredEventFeatures,
} from '../../../../../shared/eventFeatures';
import { Children, use, useEffect, useMemo, type ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  BadgeEuro,
  Calendar,
  Camera,
  Check,
  ClipboardCheck,
  Eye,
  Globe,
  Inbox,
  ImageOff,
  KeyRound,
  Lock,
  MapPin,
  MessageCircle,
  Package,
  Send,
  ShieldCheck,
  Tag,
  Truck,
  Users,
  Warehouse,
} from 'lucide-react';
import {
  formatRegion,
  postalRegion,
  type PostalCodesByCountry,
} from '../../../../../shared/postalCodes';
import { CopiedCoverContext } from './copiedCover';
import { StorageImage } from '../../../../../components/ui/StorageImage';
import type { Id } from '../../../../../lib/api/types';
import { Badge } from '../../../../../components/ui/badge';
import { ItemPhoto } from '../../../../../components/illustrations/ItemIllustrations';
import { SafeMarkdown } from '../../../../../components/markdown/SafeMarkdown';
import { EventContactCard } from '../../../../../components/events/EventContactCard';
import { SellerConditions } from '../../../../../components/events/SellerConditions';
import { AppBar, PhoneFrame } from '../../../../../components/illustrations/PhoneFrame';
import { useQuery } from '../../../../../lib/api/react';
import { api } from '../../../../../lib/api/functions';
import { coverUrl } from '../../../../../lib/eventCovers';
import { EVENT_TYPES, findEventType, type EventType } from '../../../../../lib/eventTypes';
import {
  describeSellerFees,
  feesFromForm,
  type SellerConditionsEvent,
  feeGroupLabel,
  formGroupAdvantages,
} from '../../../../../lib/sellerFees';
import { commissionOf } from '../../../../../shared/commission';
import type { FeeGroup } from '../../../../../shared/feeGroups';
import type { IntakeFeeMode } from '../../../../../shared/eventFeatures';
import { cn, formatDateRangeDE, formatPrice } from '../../../../../lib/utils';
import { categoryFieldText } from '../../../../../i18n/categoryFields';
import { useRequirableFields } from '../../../../../hooks/useCategoryFields';
import { formatEventPlace } from '../../../../../shared/eventJsonLd';
import { MAX_DISCOUNT_PERCENT } from '../../../../../shared/eventFeatures';
import { eventCategoryNames } from '../../../../../i18n/categories';

const INTAKE_FEE_TEXT = {
  accepted: 'wizard.preview.intakePerItem',
  sold: 'wizard.preview.intakePerItemSold',
  prepaid: 'wizard.preview.intakePerItemPrepaid',
} as const;

/*
 * Previews of the creation wizard: next to each step they show what buyers and sellers
 * notice of the settings, drawn with the app's own look and the item of the chosen kind
 * of bazaar. They read the form live, so every switch changes the picture at once.
 */

/** Without a template the previews show the general second-hand bazaar. */
const FALLBACK_TYPE = EVENT_TYPES.find((type) => type.id === 'clothingBazaar')!;

interface WizardValues {
  title?: string;
  description?: string;
  contactInfo?: string;
  location?: string;
  address?: { street?: string; postalCode?: string; city?: string; country?: string };
  startDate?: string;
  endDate?: string;
  categories?: string[];
  commission?: number;
  visibility?: string;
  accessCode?: string;
  vendorLimit?: number;
  coverTemplate?: string;
  coverImageFile?: unknown;
  eventMapImageFile?: unknown;
  features?: {
    discounts?: boolean;
    discountStartsAt?: string;
    maxDiscountPercent?: number;
    priceOffers?: boolean;
    minimumPrice?: boolean;
    questions?: boolean;
    questionsDuringEventOnly?: boolean;
    photosOptional?: boolean;
    publicCatalog?: boolean;
    requiredFields?: string[];
    maxItemsPerSeller?: number;
    maxItemsTotal?: number;
    labelFormat?: 'standard' | 'small';
    priceOnLabel?: boolean;
    labelMark?: LabelMark;
    minCommission?: number;
    intakeFee?: number;
    intakeFeeMode?: IntakeFeeMode;
    maxFeesPerSeller?: number;
    feeGroups?: FeeGroup[];
    privateSellersOnly?: boolean;
    applications?: boolean;
    regionOnly?: boolean;
    allowedPostalCodes?: PostalCodesByCountry;
    fixedSellerData?: boolean;
    directSale?: boolean;
    eventType?: string;
  };
  sellerLogistics?: {
    dropoffStart?: string;
    dropoffEnd?: string;
    pickupStart?: string;
    pickupEnd?: string;
  };
}

/** The description as on the bazaar page, a size smaller. */
const MARKDOWN =
  'text-foreground/90 leading-6 [&_p]:mb-3 [&_p:last-child]:mb-0 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:mb-3 [&_ol]:mb-3 [&_li]:ml-5 [&_h1]:mb-2 [&_h1]:text-xl [&_h1]:font-bold [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h3]:mb-1 [&_h3]:font-semibold [&_a]:text-primary [&_a]:underline';

function useWizardValues(): WizardValues {
  return useFormContext().watch() as WizardValues;
}

const given = (value: number | undefined) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** "Sa., 18.04., 14:00" for a datetime-local value; undefined when empty. */
function formatLocal(value: string | undefined, locale: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleString(locale, {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function useExamples(type: EventType | undefined) {
  const { t } = useTranslation('organizer');
  const kind = type ?? FALLBACK_TYPE;
  const titles = t(`eventTypes.${kind.id}.exampleItems`, { returnObjects: true }) as string[];
  return {
    kind,
    items: kind.examplePrices.map((price, index) => ({ title: titles[index] ?? '', price })),
    eventTitle: t(`eventTypes.${kind.id}.exampleTitle`),
  };
}

/**
 * The box around a preview: a clearly marked sheet. The example sits on a dotted stage,
 * what it means below on a calm background, so the small print stays readable.
 */
export function PreviewCanvas({
  caption,
  children,
  notes,
  className,
}: {
  caption: string;
  children: ReactNode;
  notes?: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  return (
    <figure
      className={cn(
        'overflow-hidden rounded-2xl border-2 border-primary/40 bg-card shadow-lg',
        className
      )}
      aria-label={t('wizard.preview.label')}
    >
      <figcaption className="flex items-center gap-2 border-b bg-primary/10 px-4 py-2.5 text-sm font-semibold text-foreground">
        <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-xs text-primary-foreground">
          <Eye className="h-3.5 w-3.5" />
          {t('wizard.preview.label')}
        </span>
        {caption}
      </figcaption>
      <div className="bg-muted/60 p-4 [background-image:radial-gradient(color-mix(in_oklab,var(--muted-foreground)_25%,transparent)_1px,transparent_1px)] [background-size:16px_16px] sm:p-5">
        {children}
      </div>
      {Children.toArray(notes).length > 0 && (
        <div className="space-y-2 border-t bg-card p-4">{notes}</div>
      )}
    </figure>
  );
}

/** One fact under a preview, e.g. what a switch means for the cash desk. */
function Note({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-sm text-foreground/90 animate-in fade-in duration-500">
      <span className="mt-0.5 shrink-0 text-primary">{icon}</span>
      <span>{children}</span>
    </p>
  );
}

/** A local address for a file that is not uploaded yet, freed again when it changes. */
function useFileUrl(file: unknown): string | undefined {
  const url = useMemo(() => (file instanceof File ? URL.createObjectURL(file) : undefined), [file]);
  useEffect(() => {
    if (!url) return;
    return () => URL.revokeObjectURL(url);
  }, [url]);
  return url;
}

/** The chosen cover: the own picture before a template; empty stays visibly empty. */
function CoverPicture({ values, className }: { values: WizardValues; className?: string }) {
  const copied = use(CopiedCoverContext);
  const { t } = useTranslation('organizer');
  const own = useFileUrl(values.coverImageFile);
  const src = own ?? (values.coverTemplate ? coverUrl(values.coverTemplate) : undefined);
  if (!src && copied) {
    return (
      <StorageImage
        storageId={copied as Id<'_storage'>}
        sizes="400px"
        alt=""
        className={cn('object-cover', className)}
      />
    );
  }
  if (!src) {
    return (
      <div
        className={cn(
          'flex flex-col items-center justify-center gap-1 bg-muted text-muted-foreground',
          className
        )}
      >
        <ImageOff className="h-6 w-6" />
        <span className="text-xs">{t('wizard.pictures.noCover')}</span>
      </div>
    );
  }
  return <img src={src} alt="" className={cn('object-cover', className)} />;
}

/** Step "sale": the item page on a buyer's phone with discount, haggling, offers, questions. */
export function SalePreview({ type }: { type?: EventType }) {
  const { t, i18n } = useTranslation('organizer');
  const values = useWizardValues();
  const features = values.features ?? {};
  const { kind, items, eventTitle } = useExamples(type);
  const item = items[0];
  const percent = Math.min(
    Math.max(given(features.maxDiscountPercent) ?? 20, 1),
    MAX_DISCOUNT_PERCENT
  );
  const discounted = Math.round(item.price * (1 - percent / 100) * 100) / 100;
  const offer = Math.round(item.price * 0.8);
  const from = formatLocal(features.discountStartsAt, i18n.language);
  const catalog = features.publicCatalog !== false;
  const offers = catalog && features.priceOffers;
  const questions = catalog && features.questions;
  const nothing = !features.discounts && !features.minimumPrice && !offers && !questions;

  return (
    <PreviewCanvas
      caption={t('wizard.preview.buyerPhone')}
      notes={
        <>
          {!catalog && (
            <Note icon={<Tag className="h-3.5 w-3.5" />}>{t('wizard.preview.labelOnly')}</Note>
          )}
          {nothing && (
            <Note icon={<Check className="h-3.5 w-3.5" />}>{t('wizard.preview.plain')}</Note>
          )}
          {features.discounts && (
            <Note icon={<Tag className="h-3.5 w-3.5" />}>
              {from
                ? t('wizard.preview.discountFrom', { from, percent })
                : t('wizard.preview.discountAlways', { percent })}
            </Note>
          )}
          {features.minimumPrice && (
            <Note icon={<BadgeEuro className="h-3.5 w-3.5" />}>
              {t('wizard.preview.negotiableHint')}
            </Note>
          )}
          {offers && (
            <Note icon={<Send className="h-3.5 w-3.5" />}>{t('wizard.preview.offerHint')}</Note>
          )}
          {questions && features.questionsDuringEventOnly && (
            <Note icon={<MessageCircle className="h-3.5 w-3.5" />}>
              {t('wizard.preview.questionsLater')}
            </Note>
          )}
        </>
      }
    >
      <PhoneFrame className="mx-auto w-full max-w-[15rem]">
        <AppBar title={values.title?.trim() || eventTitle} />
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-2.5">
          <div className="relative overflow-hidden rounded-lg">
            <ItemPhoto kind={kind.item} item={0} className="aspect-[4/3]" />
            {features.discounts && (
              <span
                key={percent}
                className="absolute right-1.5 top-1.5 rounded-md bg-tag px-1.5 py-0.5 text-[0.65rem] font-bold text-tag-foreground animate-in zoom-in-50 duration-300"
              >
                {t('wizard.preview.discount', { percent })}
              </span>
            )}
          </div>
          <span className="w-fit rounded-full border px-1.5 text-[0.55rem] text-muted-foreground">
            {t(`eventTypes.${kind.id}.title`)}
          </span>
          <p className="text-xs font-bold leading-tight">{item.title}</p>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            {features.discounts ? (
              <>
                <span className="text-lg font-extrabold tabular-nums">
                  {formatPrice(discounted)} €
                </span>
                <span className="text-[0.65rem] text-muted-foreground line-through">
                  {formatPrice(item.price)} €
                </span>
              </>
            ) : (
              <span className="text-lg font-extrabold tabular-nums">
                {formatPrice(item.price)} €
              </span>
            )}
            {features.minimumPrice && (
              <span className="rounded border border-primary/40 px-1 text-[0.55rem] font-semibold text-primary animate-in fade-in duration-300">
                {t('wizard.preview.negotiable')}
              </span>
            )}
          </div>

          <p className="flex items-center gap-1 text-[0.55rem] text-muted-foreground">
            <MapPin className="h-2.5 w-2.5 shrink-0" />
            <span className="truncate">
              {values.location?.trim()
                ? formatEventPlace({ location: values.location, ...values.address })
                : t('wizard.preview.placeOpen')}
            </span>
          </p>

          {offers && (
            <div className="space-y-1 rounded-lg border bg-card p-1.5 animate-in fade-in slide-in-from-bottom-2 duration-300">
              <p className="text-[0.6rem] font-semibold">{t('wizard.preview.offerTitle')}</p>
              <div className="flex gap-1">
                <span className="flex-1 rounded border bg-background px-1.5 py-0.5 text-[0.6rem] tabular-nums">
                  {formatPrice(offer)} €
                </span>
                <span className="flex items-center gap-0.5 rounded bg-primary px-1.5 text-[0.55rem] font-bold text-primary-foreground">
                  <Send className="h-2.5 w-2.5" /> {t('wizard.preview.offerSend')}
                </span>
              </div>
            </div>
          )}

          {questions && (
            <div className="space-y-1 rounded-lg border bg-card p-1.5 animate-in fade-in slide-in-from-bottom-2 duration-300">
              <p className="flex items-center gap-1 text-[0.6rem] font-semibold">
                <MessageCircle className="h-2.5 w-2.5 shrink-0" />{' '}
                {t('wizard.preview.questionsTitle')}
              </p>
              <p className="text-[0.55rem]">{t('wizard.preview.question')}</p>
              <p className="rounded bg-muted px-1 py-0.5 text-[0.55rem] text-muted-foreground">
                ↳ {t('wizard.preview.answer')}
              </p>
            </div>
          )}
        </div>
      </PhoneFrame>
    </PreviewCanvas>
  );
}

const EXAMPLE_SORT_CODE = 66_647;

/** The label in the chosen format, exactly as the PDF prints it. */
function LabelPreview({
  small,
  title,
  price,
  mark,
}: {
  small: boolean;
  title: string;
  price?: number;
  mark: LabelMark;
}) {
  return (
    <div className="flex flex-col items-center">
      <span className="h-4 w-px bg-foreground/50" />
      <PrintedLabel
        key={small ? 'small' : 'large'}
        format={small ? 'small' : 'standard'}
        label={{
          title,
          price,
          sortCode: mark === 'universal' ? EXAMPLE_SORT_CODE : undefined,
          sellerNumber: mark === 'sellerNumber' ? 17 : undefined,
        }}
        className={cn(
          'rounded-sm shadow-lg ring-1 ring-black/10 animate-in zoom-in-95 duration-300',
          small ? 'w-56' : 'w-40'
        )}
      />
    </div>
  );
}

/** The label of an example item as the form has it now: size, mark and price. */
function useLabelExample(type?: EventType) {
  const { features = {} } = useWizardValues();
  const { items } = useExamples(type);
  return {
    small: features.labelFormat === 'small',
    title: items[0].title,
    // With discounts the starting price is printed, the desk takes them off (#327)
    price: features.priceOnLabel ? items[0].price : undefined,
    mark: resolveEventFeatures({ features: features as StoredEventFeatures }).labelMark,
  };
}

/** In the settings: the label beside what decides its look. */
export function LabelSettingsPreview({ className }: { className?: string }) {
  const { t } = useTranslation('organizer');
  const example = useLabelExample(findEventType(useWizardValues().features?.eventType));
  return (
    <PreviewCanvas caption={t('wizard.preview.labelCaption')} className={className}>
      <LabelPreview {...example} />
      <p className="mt-3 text-center text-sm text-muted-foreground">
        {t(example.small ? 'wizard.preview.labelSmall' : 'wizard.preview.labelLarge')}
      </p>
    </PreviewCanvas>
  );
}

/** Step "items": label, photo or not, limit and required fields. */
export function ItemsPreview({ type }: { type?: EventType }) {
  const { t } = useTranslation('organizer');
  const values = useWizardValues();
  const features = values.features ?? {};
  const { kind, items } = useExamples(type);
  const categoryList = useQuery(api.categories.getAllCategories);
  const requirable = useRequirableFields();
  const chosenIds = (categoryList ?? [])
    .map((category) => category._id as string)
    .filter((id) => values.categories?.includes(id));
  const chosen = eventCategoryNames(chosenIds, categoryList) ?? [];
  const required = requirable
    .filter((field) => features.requiredFields?.includes(field.key))
    .map((field) => categoryFieldText(field, 'label') ?? field.label);
  const limit = given(features.maxItemsPerSeller);
  const total = given(features.maxItemsTotal);
  const label = useLabelExample(type);
  const { small, mark } = label;

  return (
    <PreviewCanvas
      caption={t('wizard.preview.sellerView')}
      notes={
        <>
          <Note icon={<Tag className="h-3.5 w-3.5" />}>
            {small ? t('wizard.preview.labelSmall') : t('wizard.preview.labelLarge')}
            {label.price === undefined && <> · {t('wizard.preview.labelPriceHidden')}</>}
          </Note>
          {mark === 'universal' && (
            <Note icon={<Tag className="h-3.5 w-3.5" />}>{t('wizard.preview.labelUniversal')}</Note>
          )}
          {mark === 'sellerNumber' && (
            <Note icon={<Tag className="h-3.5 w-3.5" />}>{t('wizard.preview.labelNumbered')}</Note>
          )}
          {mark === 'none' && (
            <Note icon={<Tag className="h-3.5 w-3.5" />}>{t('wizard.preview.labelReusable')}</Note>
          )}
          <Note icon={<Tag className="h-3.5 w-3.5" />}>
            {chosen.length > 0
              ? t('wizard.preview.categories', { categories: chosen.join(', ') })
              : t('wizard.preview.noCategories')}
          </Note>
          <Note icon={<Camera className="h-3.5 w-3.5" />}>
            {features.photosOptional
              ? t('wizard.preview.photosOptionalNote')
              : t('wizard.preview.photoRequired')}
          </Note>
          <Note icon={<Package className="h-3.5 w-3.5" />}>
            {limit ? t('wizard.preview.maxItems', { count: limit }) : t('wizard.preview.unlimited')}
          </Note>
          {total && (
            <Note icon={<Warehouse className="h-3.5 w-3.5" />}>
              {t('wizard.preview.maxItemsTotal', { count: total })}
            </Note>
          )}
          {required.length > 0 && (
            <Note icon={<ClipboardCheck className="h-3.5 w-3.5" />}>
              {t('wizard.preview.requiredFields', { fields: required.join(', ') })}
            </Note>
          )}
        </>
      }
    >
      <div className="flex flex-col items-center gap-4">
        <div className="grid w-full grid-cols-2 gap-3">
          {[0, 1].map((index) => {
            const withPhoto = index === 0 || !features.photosOptional;
            return (
              <div key={index} className="overflow-hidden rounded-lg border bg-card shadow-sm">
                {withPhoto ? (
                  <ItemPhoto kind={kind.item} item={index as 0 | 1} className="aspect-[4/3]" />
                ) : (
                  <div className="flex aspect-[4/3] flex-col items-center justify-center gap-1 bg-muted text-muted-foreground animate-in fade-in duration-300">
                    <Package className="h-6 w-6" />
                    <span className="text-[0.6rem]">{t('wizard.preview.photoOptional')}</span>
                  </div>
                )}
                <div className="p-2">
                  <p className="line-clamp-1 text-[0.65rem] font-semibold">{items[index].title}</p>
                  <p className="text-xs font-bold tabular-nums">
                    {formatPrice(items[index].price)} €
                  </p>
                </div>
              </div>
            );
          })}
        </div>
        <LabelPreview {...label} />
      </div>
    </PreviewCanvas>
  );
}

/** Step "fees": one item worked out as a bar, plus the example sellers see. */
export function FeesPreview({ type }: { type?: EventType }) {
  const { t } = useTranslation('organizer');
  const values = useWizardValues();
  const { items } = useExamples(type);
  const price = items[0].price;
  const commission = Math.min(Math.max(given(values.commission) ?? 0, 0), 100);
  const intakeFee = Math.max(given(values.features?.intakeFee) ?? 0, 0);
  const cap = given(values.features?.maxFeesPerSeller);
  const least = given(values.features?.minCommission);
  const fullCommission = commissionOf(price, commission, Math.max(least ?? 0, 0));
  const kept = cap === undefined ? fullCommission : Math.min(fullCommission, Math.max(cap, 0));
  const sellerGets = Math.max(price - kept, 0);
  const sellerShare = price > 0 ? (sellerGets / price) * 100 : 100;
  // The worked example sellers also see in the conditions, for the chosen kind of bazaar
  const { example } = describeSellerFees(
    feesFromForm({
      ...values,
      features: { ...values.features, eventType: values.features?.eventType || type?.id },
    })
  );

  return (
    <PreviewCanvas caption={t('wizard.preview.sellerView')}>
      <div className="space-y-3 rounded-xl border bg-card p-4 shadow-sm">
        <p className="text-sm font-semibold">
          {t('wizard.preview.feeItem', { price: `${formatPrice(price)} €` })}
        </p>
        {/* Text in the colour that reads on each part, also in the dark theme. A narrow part
            has none, phones would break it; the sums are below as well */}
        <div className="flex h-8 overflow-hidden whitespace-nowrap rounded-lg text-xs font-bold">
          <div
            className="flex items-center justify-center bg-success text-white transition-all duration-500 dark:text-background"
            style={{ width: `${sellerShare}%` }}
          >
            {sellerShare > 25 && `${formatPrice(sellerGets)} €`}
          </div>
          {kept > 0 && (
            <div className="flex flex-1 items-center justify-center bg-primary text-primary-foreground transition-all duration-500">
              {100 - sellerShare > 25 && `${formatPrice(kept)} €`}
            </div>
          )}
        </div>
        <dl className="space-y-1 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-success" />
            <dt className="flex-1">{t('wizard.preview.sellerGets')}</dt>
            <dd className="font-semibold tabular-nums">{formatPrice(sellerGets)} €</dd>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-primary" />
            <dt className="flex-1">{t('wizard.preview.bazaarKeeps')}</dt>
            <dd className="font-semibold tabular-nums">{formatPrice(kept)} €</dd>
          </div>
        </dl>
        {!!least && least > 0 && (
          <p className="text-xs text-muted-foreground animate-in fade-in duration-300">
            {t('wizard.preview.leastCommission', { fee: `${formatPrice(least)} €` })}
          </p>
        )}
        {intakeFee > 0 && (
          <p className="text-xs text-muted-foreground animate-in fade-in duration-300">
            {t(INTAKE_FEE_TEXT[values.features?.intakeFeeMode ?? 'accepted'], {
              fee: `${formatPrice(intakeFee)} €`,
            })}
          </p>
        )}
        {cap !== undefined && (
          <p className="flex items-center gap-1.5 text-xs font-medium text-success-soft-foreground animate-in fade-in duration-300">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            {t('wizard.preview.feeCap', { fee: `${formatPrice(cap)} €` })}
          </p>
        )}
        {kept === 0 && intakeFee === 0 && (
          <p className="text-xs text-success-soft-foreground">{t('wizard.preview.free')}</p>
        )}
        {/* Own fees for groups of sellers (#302) */}
        {(values.features?.feeGroups ?? []).filter(feeGroupLabel).map((group) => (
          <p
            key={group.id}
            className="flex items-center gap-1.5 text-xs text-muted-foreground animate-in fade-in duration-300"
          >
            <Users className="h-3.5 w-3.5 shrink-0" />
            {t('wizard.preview.feeGroup', {
              label: feeGroupLabel(group),
              advantages: formGroupAdvantages(values, group),
            })}
          </p>
        ))}
      </div>
      {example && (
        <div className="mt-4 space-y-1 rounded-xl border bg-card p-4 text-xs shadow-sm animate-in fade-in duration-300">
          <p className="font-semibold">{t('wizard.preview.example')}</p>
          <p className="text-muted-foreground">{example.text}</p>
          {example.least && <p className="text-muted-foreground">{example.least}</p>}
          {example.groups.map((group) => (
            <p key={group} className="text-muted-foreground">
              {group}
            </p>
          ))}
        </div>
      )}
    </PreviewCanvas>
  );
}

/** Step "registration": the bazaar in the list of the start page. */
export function ListingPreview({ type }: { type?: EventType }) {
  const { t } = useTranslation('organizer');
  const values = useWizardValues();
  const features = values.features ?? {};
  const { eventTitle } = useExamples(type);
  const limit = given(values.vendorLimit);
  const visibility = values.visibility ?? 'public';
  const chips: { icon: ReactNode; text: string }[] = [
    {
      icon: visibility === 'public' ? <Globe className="h-3 w-3" /> : <Lock className="h-3 w-3" />,
      text: t(`wizard.preview.${visibility as 'public' | 'logged-in' | 'approved'}`),
    },
  ];
  if (values.accessCode?.trim()) {
    chips.push({ icon: <KeyRound className="h-3 w-3" />, text: t('wizard.preview.accessCode') });
  }
  if (limit) {
    chips.push({
      icon: <Users className="h-3 w-3" />,
      text: t('wizard.preview.spots', { count: limit }),
    });
  }
  const region = features.regionOnly ? postalRegion(features) : undefined;
  if (region) {
    chips.push({
      icon: <MapPin className="h-3 w-3" />,
      text: t('region.short', { codes: formatRegion(region, 3) }),
    });
  }
  if (features.applications) {
    chips.push({
      icon: <Inbox className="h-3 w-3" />,
      text: t('wizard.preview.applications'),
    });
  }
  if (features.privateSellersOnly) {
    chips.push({
      icon: <ShieldCheck className="h-3 w-3" />,
      text: t('wizard.preview.privateOnly'),
    });
  }
  if (features.fixedSellerData) {
    chips.push({
      icon: <ClipboardCheck className="h-3 w-3" />,
      text: t('wizard.preview.fixedData'),
    });
  }

  return (
    <PreviewCanvas caption={t('wizard.preview.listing')}>
      <div className="overflow-hidden rounded-xl border bg-card shadow-md">
        <CoverPicture values={values} className="aspect-[21/9] w-full" />
        <div className="space-y-2 p-4">
          <p className="font-semibold">{values.title?.trim() || eventTitle}</p>
          <PlaceAndDate values={values} />
          <div className="flex flex-wrap gap-1.5">
            {chips.map((chip) => (
              <Badge
                key={chip.text}
                variant="secondary"
                className="gap-1 font-normal animate-in fade-in zoom-in-95 duration-300"
              >
                {chip.icon}
                {chip.text}
              </Badge>
            ))}
          </div>
          <div className="pt-1">
            <span className="inline-flex rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">
              {t('wizard.preview.join')}
            </span>
          </div>
        </div>
      </div>
    </PreviewCanvas>
  );
}

function PlaceAndDate({ values, light = false }: { values: WizardValues; light?: boolean }) {
  const { t } = useTranslation('organizer');
  const start = values.startDate ? new Date(values.startDate).getTime() : NaN;
  const end = values.endDate ? new Date(values.endDate).getTime() : NaN;
  const date = Number.isFinite(start)
    ? formatDateRangeDE(start, Number.isFinite(end) ? end : start)
    : t('wizard.preview.dateOpen');
  const place = values.location?.trim()
    ? formatEventPlace({ location: values.location, ...values.address })
    : t('wizard.preview.placeOpen');
  return (
    <div
      className={cn(
        'flex flex-col gap-1 text-xs',
        light ? 'text-white/90' : 'text-muted-foreground'
      )}
    >
      <span className="flex items-center gap-1.5">
        <Calendar className="h-3.5 w-3.5 shrink-0" /> {date}
      </span>
      <span className="flex items-center gap-1.5">
        <MapPin className="h-3.5 w-3.5 shrink-0" /> {place}
      </span>
    </div>
  );
}

/** Top of the bazaar page: picture, title, date and place. */
function HeroPreview({ type, values }: { type?: EventType; values: WizardValues }) {
  const { eventTitle } = useExamples(type);
  // The width is set: otherwise the minimum height and the ratio make it wider than a column
  return (
    <div className="relative aspect-[16/9] min-h-44 w-full overflow-hidden rounded-xl sm:aspect-[21/9]">
      <CoverPicture values={values} className="absolute inset-0 h-full w-full" />
      <div className="absolute inset-0 flex items-end bg-gradient-to-t from-black/80 via-black/30 to-transparent p-4">
        <div className="space-y-1.5">
          <p className="text-lg font-bold leading-tight text-white">
            {values.title?.trim() || eventTitle}
          </p>
          <PlaceAndDate values={values} light />
        </div>
      </div>
    </div>
  );
}

/**
 * Steps "basics" and "details": the top of the bazaar page, the description as it will
 * read and, while writing it, the contact box.
 */
export function PlacePreview({
  type,
  withContact,
}: {
  type?: EventType;
  /** Only in the step where the contact is written */
  withContact?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const values = useWizardValues();
  return (
    <PreviewCanvas caption={t('wizard.preview.listing')}>
      <div className="space-y-3 rounded-xl border bg-card p-3 shadow-md">
        <HeroPreview type={type} values={values} />
        <div className="max-h-48 overflow-hidden px-1 text-sm [mask-image:linear-gradient(to_bottom,black_75%,transparent)]">
          {values.description?.trim() ? (
            <SafeMarkdown content={values.description} className={MARKDOWN} />
          ) : (
            <p className="text-muted-foreground">{t('wizard.preview.descriptionOpen')}</p>
          )}
        </div>
        {withContact && (
          <EventContactCard
            contact={values.contactInfo}
            empty={t('wizard.preview.contactOpen')}
            compact
          />
        )}
      </div>
    </PreviewCanvas>
  );
}

/** Step "logistics": drop-off, bazaar and pickup on a timeline. */
export function LogisticsPreview() {
  const { t, i18n } = useTranslation('organizer');
  const values = useWizardValues();
  const logistics = values.sellerLogistics ?? {};
  const direct = !!values.features?.directSale;
  const span = (from?: string, to?: string) => {
    const start = formatLocal(from, i18n.language);
    const end = formatLocal(to, i18n.language);
    if (!start) return t('wizard.preview.open');
    return end ? `${start} – ${end.split(', ').pop()}` : start;
  };
  const steps = [
    {
      icon: <Truck className="h-4 w-4" />,
      label: t(direct ? 'wizard.preview.setup' : 'wizard.preview.dropoff'),
      when: span(logistics.dropoffStart, logistics.dropoffEnd),
    },
    {
      icon: <Tag className="h-4 w-4" />,
      label: t('wizard.preview.sale'),
      when: span(values.startDate, values.endDate),
    },
    {
      icon: <Package className="h-4 w-4" />,
      label: t(direct ? 'wizard.preview.teardown' : 'wizard.preview.pickup'),
      when: span(logistics.pickupStart, logistics.pickupEnd),
    },
  ];
  return (
    <PreviewCanvas caption={t('wizard.preview.sellerView')}>
      <ol className="relative space-y-5 rounded-xl border bg-card p-4 shadow-sm">
        <span className="absolute bottom-8 left-[1.85rem] top-8 w-px bg-border" aria-hidden />
        {steps.map((step) => (
          <li key={step.label} className="relative flex items-center gap-3">
            <span className="z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary ring-4 ring-card">
              {step.icon}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{step.label}</span>
              <span
                className={cn(
                  'block text-xs',
                  step.when === t('wizard.preview.open')
                    ? 'italic text-muted-foreground'
                    : 'text-foreground'
                )}
              >
                {step.when}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </PreviewCanvas>
  );
}

/** The plan on the bazaar page; until there is one a sketch shows what it is for. */
function MapPreview({ values }: { values: WizardValues }) {
  const { t } = useTranslation('organizer');
  const own = useFileUrl(values.eventMapImageFile);
  return (
    <section className="space-y-3">
      <div>
        <h3 className="font-semibold">{t('wizard.pictures.map')}</h3>
        {!own && <p className="text-xs text-muted-foreground">{t('wizard.preview.mapExample')}</p>}
      </div>
      <div className="overflow-hidden rounded-lg border">
        {own ? <img src={own} alt="" className="h-auto w-full" /> : <ExampleMap />}
      </div>
    </section>
  );
}

/** A sketch of a hall with rows of tables; only an example, it is never saved. */
function ExampleMap() {
  const { t } = useTranslation('organizer');
  return (
    <svg viewBox="0 0 400 180" className="block w-full bg-stone-50 text-zinc-700" aria-hidden>
      <rect
        x="10"
        y="10"
        width="380"
        height="160"
        rx="4"
        fill="#fff"
        stroke="currentColor"
        strokeWidth="2"
      />
      {[0, 1, 2].map((row) => (
        <g key={row}>
          <rect
            x={40 + row * 110}
            y="34"
            width="70"
            height="88"
            rx="3"
            fill="#dbeafe"
            stroke="#2563eb"
          />
          <text x={75 + row * 110} y="82" textAnchor="middle" fontSize="11" fill="#1e3a8a">
            {t('wizard.preview.mapRow', { row: row + 1 })}
          </text>
        </g>
      ))}
      <rect x="290" y="134" width="84" height="26" rx="3" fill="#fef3c7" stroke="#d97706" />
      <text x="332" y="151" textAnchor="middle" fontSize="11" fill="#92400e">
        {t('wizard.preview.mapCashDesk')}
      </text>
      <rect x="170" y="160" width="60" height="20" fill="#fff" />
      <text x="200" y="164" textAnchor="middle" fontSize="11" fill="currentColor">
        {t('wizard.preview.mapEntrance')}
      </text>
    </svg>
  );
}

/** Last step: the bazaar page in a browser window, with example offers and conditions. */
export function EventPagePreview({
  type,
  conditions,
}: {
  type?: EventType;
  conditions: SellerConditionsEvent;
}) {
  const { t } = useTranslation('organizer');
  const values = useWizardValues();
  const features = values.features ?? {};
  const { kind, items } = useExamples(type);
  const percent = Math.min(given(features.maxDiscountPercent) ?? 20, MAX_DISCOUNT_PERCENT);

  return (
    <div className="overflow-hidden rounded-2xl border bg-background shadow-xl">
      <div className="flex items-center gap-2 border-b bg-muted/60 px-3 py-2">
        <span className="flex gap-1" aria-hidden>
          <span className="h-2.5 w-2.5 rounded-full bg-destructive" />
          <span className="h-2.5 w-2.5 rounded-full bg-tag" />
          <span className="h-2.5 w-2.5 rounded-full bg-success" />
        </span>
        <span className="flex-1 truncate rounded-md bg-background px-2 py-0.5 text-center text-[0.65rem] text-muted-foreground">
          {t('wizard.preview.browserUrl')}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
          <Eye className="h-3.5 w-3.5" />
          {t('wizard.preview.label')}
        </span>
      </div>
      <div className="space-y-6 p-4 sm:p-6">
        <HeroPreview type={type} values={values} />
        <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
          <div className="space-y-6">
            <div className="text-sm">
              {values.description?.trim() ? (
                <SafeMarkdown content={values.description} className={MARKDOWN} />
              ) : (
                <p className="text-muted-foreground">{t('wizard.preview.descriptionOpen')}</p>
              )}
            </div>
            <section className="space-y-3">
              <div>
                <h3 className="font-semibold">{t('wizard.preview.offersTitle')}</h3>
                <p className="text-xs text-muted-foreground">{t('wizard.preview.offersHint')}</p>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {items.map((item, index) => {
                  // The last example shows a discount, when sellers may give one
                  const discount = features.discounts && index === items.length - 1;
                  const price = discount
                    ? Math.round(item.price * (1 - percent / 100) * 100) / 100
                    : item.price;
                  return (
                    <div key={item.title} className="overflow-hidden rounded-lg border bg-card">
                      <div className="relative">
                        <ItemPhoto
                          kind={kind.item}
                          item={index as 0 | 1 | 2}
                          className="aspect-[4/3]"
                        />
                        {discount && (
                          <span className="absolute right-1.5 top-1.5 rounded bg-tag px-1 text-[0.6rem] font-bold text-tag-foreground">
                            {t('wizard.preview.discount', { percent })}
                          </span>
                        )}
                      </div>
                      <div className="space-y-0.5 p-2">
                        <p className="line-clamp-1 text-xs font-semibold">{item.title}</p>
                        <p className="whitespace-nowrap text-sm font-bold tabular-nums">
                          {formatPrice(price)} €
                          {features.minimumPrice && !discount && (
                            <span className="ml-1 text-[0.6rem] font-semibold text-primary">
                              VB
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
            <MapPreview values={values} />
          </div>
          <aside className="space-y-4">
            <div className="rounded-xl border bg-card p-4 shadow-sm">
              <span className="block rounded-md bg-primary py-2 text-center text-sm font-semibold text-primary-foreground">
                {t('wizard.preview.join')}
              </span>
            </div>
            <SellerConditions
              className="rounded-xl border bg-card p-4 text-sm shadow-sm"
              event={conditions}
              compact
            />
            <EventContactCard
              contact={values.contactInfo}
              empty={t('wizard.preview.contactOpen')}
              compact
              className="shadow-sm"
            />
          </aside>
        </div>
      </div>
    </div>
  );
}
