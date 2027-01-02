import { LabelSettingsPreview } from './wizard/WizardPreviews';
import { Notice } from '../../../../components/ui/notice';
import { FormSection, FORM_ROWS } from '../../../../components/ui/form-section';
import { NativeSelect } from '../../../../components/ui/native-select';
import { EVENT_TYPES } from '../../../../lib/eventTypes';
import { FieldError } from '../../../../components/ui/field-error';
import { useRef, type ReactNode } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { Checkbox } from '../../../../components/ui/checkbox';
import { AmountInput } from '../../../../components/ui/amount-input';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import { useQuery } from '../../../../lib/api/react';
import { api } from '../../../../lib/api/functions';
import {
  INTAKE_FEE_MODES,
  MAX_DISCOUNT_PERCENT,
  MAX_DONATION_PURPOSE,
  ROUNDING_STEPS,
  type IntakeFeeMode,
  type ProofSettings,
} from '../../../../shared/eventFeatures';
import { formatPrice } from '../../../../lib/utils';
import { getCategoryFields } from '../../../../shared/categoryFields';
import { chosenTree, expandCategories } from '../../../../shared/categoryTree';
import { CategoryLimits } from './CategoryLimits';
import { CategoryTreePicker } from './CategoryTreePicker';
import { ReservationTimesNotice } from './ReservationTimesNotice';
import { useRequirableFields } from '../../../../hooks/useCategoryFields';
import { feeLockHint, feeLockShort } from '../../../../lib/feeLock';
import type { FeeLock } from '../../../../lib/sellerFees';
import { categoryFieldText } from '../../../../i18n/categoryFields';
import { useTranslation } from 'react-i18next';
import type { Id } from '../../../../lib/api/types';
import { SumUpConnectionSettings } from './SumUpConnectionSettings';
import {
  BadgeEuro,
  CalendarCheck,
  Coins,
  CreditCard,
  Globe,
  FileCheck,
  Gift,
  HandCoins,
  HandHeart,
  Handshake,
  ImageOff,
  Inbox,
  Landmark,
  Lock,
  MessageCircleQuestion,
  PackagePlus,
  Percent,
  Printer,
  ShieldCheck,
  ShoppingBag,
  Tags,
  UserCheck,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { InfoTip, LabelWithInfo } from '../../../../components/ui/info-tip';
import { Switch } from '../../../../components/ui/switch';
import { cn } from '../../../../lib/utils';

type FeatureKey =
  | 'discounts'
  | 'priceOffers'
  | 'minimumPrice'
  | 'questions'
  | 'photosOptional'
  | 'donations'
  | 'volunteerPlan'
  | 'timeSlots'
  | 'publicCatalog'
  | 'priceOnLabel'
  | 'printHelp'
  | 'privateSellersOnly'
  | 'fixedSellerData'
  | 'directSale'
  | 'reservations'
  | 'registrationOpen'
  | 'applications'
  | 'itemRegistrationOpen'
  | 'cardPayments'
  | 'bankTransfer'
  | 'roundsPayouts';

const FEATURE_ICONS: Record<FeatureKey, LucideIcon> = {
  discounts: Percent,
  priceOffers: BadgeEuro,
  minimumPrice: Handshake,
  questions: MessageCircleQuestion,
  photosOptional: ImageOff,
  donations: Gift,
  volunteerPlan: HandHeart,
  timeSlots: CalendarCheck,
  publicCatalog: Globe,
  priceOnLabel: Printer,
  printHelp: Tags,
  privateSellersOnly: UserCheck,
  fixedSellerData: ShieldCheck,
  directSale: HandCoins,
  reservations: ShoppingBag,
  registrationOpen: UserPlus,
  applications: Inbox,
  itemRegistrationOpen: PackagePlus,
  cardPayments: CreditCard,
  bankTransfer: Landmark,
  roundsPayouts: Coins,
};

/**
 * One setting with a switch: icon, title and the switch in a row, the explanation behind an
 * (i). What the switch opens up (e.g. the highest discount) appears below while it is on.
 */
function SwitchRow({
  id,
  icon: Icon,
  title,
  description,
  checked,
  onCheckedChange,
  disabledHint,
  children,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Set while another switch rules this one out; shows unchecked with this reason */
  disabledHint?: string;
  children?: ReactNode;
}) {
  const disabled = !!disabledHint;
  const enabled = !disabled && checked;

  return (
    <div className={disabled ? 'opacity-60' : undefined}>
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className={cn(
            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
            enabled ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
        {/* Inline: a title in two lines keeps its (i) right after the last word */}
        <div className="min-w-0 flex-1 leading-snug">
          <Label
            htmlFor={id}
            className={cn(
              'inline leading-snug',
              disabled ? 'font-medium' : 'cursor-pointer font-medium'
            )}
          >
            {title}
          </Label>{' '}
          <InfoTip className="-my-1">{description}</InfoTip>
        </div>
        <Switch id={id} checked={enabled} disabled={disabled} onCheckedChange={onCheckedChange} />
      </div>
      {disabledHint && <p className="mt-1 pl-11 text-xs text-muted-foreground">{disabledHint}</p>}
      {enabled && children && (
        <div className="mt-3 space-y-4 pl-11 animate-in fade-in slide-in-from-top-1 duration-200">
          {children}
        </div>
      )}
    </div>
  );
}

/** The switch of one feature of the bazaar. */
export function FeatureToggle({
  name,
  ...props
}: {
  name: FeatureKey;
  title: string;
  description: ReactNode;
  disabledHint?: string;
  children?: ReactNode;
}) {
  const { control } = useFormContext();
  return (
    <Controller
      name={`features.${name}`}
      control={control}
      render={({ field }) => (
        <SwitchRow
          id={`feature-${name}`}
          icon={FEATURE_ICONS[name]}
          checked={!!field.value}
          onCheckedChange={field.onChange}
          {...props}
        />
      )}
    />
  );
}

/** A smaller choice inside a switched-on feature: title, explanation and its switch. */
export function SwitchField({
  name,
  title,
  description,
}: {
  name: string;
  title: string;
  description: string;
}) {
  const { control } = useFormContext();
  const id = `field-${name.replace(/\W/g, '-')}`;
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1 leading-snug">
        <Label htmlFor={id} className="inline cursor-pointer font-normal leading-snug">
          {title}
        </Label>{' '}
        <InfoTip className="-my-1">{description}</InfoTip>
      </div>
      <Controller
        name={name}
        control={control}
        render={({ field }) => (
          <Switch id={id} checked={!!field.value} onCheckedChange={field.onChange} />
        )}
      />
    </div>
  );
}

/**
 * Category fields every item must have, e.g. the frame number for the police list of a
 * bike bazaar. Offers the fields of the chosen categories; fields required before stay.
 */
function RequiredFieldsPicker() {
  const { t } = useTranslation('organizer');
  const { control, watch } = useFormContext();
  const categoryList = useQuery(api.categories.getAllCategories);
  const requirable = useRequirableFields();
  // A chosen main category stands for its sub-categories, which may have other fields
  const chosenCategories = expandCategories(
    (watch('categories') as string[] | undefined) ?? [],
    categoryList
  );
  const required = (watch('features.requiredFields') as string[] | undefined) ?? [];
  const available = new Set(
    chosenCategories.flatMap((id) => getCategoryFields(id, categoryList).map((f) => f.key))
  );
  const fields = requirable.filter(
    (field) => available.has(field.key) || required.includes(field.key)
  );

  // Nothing to require for the chosen categories: no empty row
  if (fields.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1">
        <p className="text-sm font-medium">{t('features.requiredFields')}</p>
        <InfoTip>{t('features.requiredFieldsText')}</InfoTip>
      </div>
      {
        <Controller
          name="features.requiredFields"
          control={control}
          render={({ field }) => {
            const value = (field.value as string[] | undefined) ?? [];
            return (
              <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                {fields.map((categoryField) => {
                  const id = `required-${categoryField.key}`;
                  return (
                    <div key={categoryField.key} className="flex items-center gap-2">
                      <Checkbox
                        id={id}
                        checked={value.includes(categoryField.key)}
                        onCheckedChange={(checked: boolean | string) =>
                          field.onChange(
                            checked
                              ? [...value, categoryField.key]
                              : value.filter((key) => key !== categoryField.key)
                          )
                        }
                      />
                      <Label htmlFor={id} className="cursor-pointer font-normal">
                        {categoryFieldText(categoryField, 'label') ?? categoryField.label}
                      </Label>
                    </div>
                  );
                })}
              </div>
            );
          }}
        />
      }
    </div>
  );
}

/**
 * From when sellers may give discounts. It has to lie within the event, so it can only be
 * picked once the event's dates are set; the wizard therefore asks for it after them.
 */
function DiscountStartField() {
  const { t } = useTranslation('organizer');
  const {
    register,
    watch,
    formState: { errors },
  } = useFormContext();
  const start = watch('startDate') as string | undefined;
  const end = watch('endDate') as string | undefined;
  const datesSet = !!start && !!end;
  const error = (errors.features as { discountStartsAt?: { message?: string } } | undefined)
    ?.discountStartsAt;
  return (
    <div className="space-y-2">
      <LabelWithInfo htmlFor="discountStartsAt" info={t('features.discountFromHint')}>
        {t('features.discountFrom')}
      </LabelWithInfo>
      <Input
        id="discountStartsAt"
        type="datetime-local"
        disabled={!datesSet}
        min={start || undefined}
        max={end || undefined}
        {...register('features.discountStartsAt')}
      />
      {!datesSet && (
        <p className="text-xs text-muted-foreground">{t('features.discountFromNeedsDates')}</p>
      )}
      {error && <FieldError>{error.message}</FieldError>}
    </div>
  );
}

/**
 * Both fields are optional. The item deadline also limits this window.
 */
function RegistrationWindowFields() {
  const { t } = useTranslation('organizer');
  const {
    register,
    formState: { errors },
  } = useFormContext();
  const windowErrors = errors.features as
    | Partial<Record<'registrationStartsAt' | 'registrationEndsAt', { message?: string }>>
    | undefined;
  const error = windowErrors?.registrationStartsAt ?? windowErrors?.registrationEndsAt;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <LabelWithInfo htmlFor="registrationStartsAt" info={t('features.registrationWindowHint')}>
            {t('features.registrationFrom')}
          </LabelWithInfo>
          <Input
            id="registrationStartsAt"
            type="datetime-local"
            aria-invalid={!!windowErrors?.registrationStartsAt}
            {...register('features.registrationStartsAt')}
          />
        </div>
        <div className="space-y-2">
          <LabelWithInfo htmlFor="registrationEndsAt">
            {t('features.registrationUntil')}
          </LabelWithInfo>
          <Input
            id="registrationEndsAt"
            type="datetime-local"
            aria-invalid={!!windowErrors?.registrationEndsAt}
            {...register('features.registrationEndsAt')}
          />
        </div>
      </div>
      {error && <FieldError>{error.message}</FieldError>}
    </div>
  );
}

/** From when until when visitors reserve items, and how long they are kept; all optional. */
function ReservationTimeFields() {
  const { t } = useTranslation('organizer');
  const {
    register,
    formState: { errors },
  } = useFormContext();
  const error = (errors.features as { reservationsEndAt?: { message?: string } } | undefined)
    ?.reservationsEndAt;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {(['reservationsStartAt', 'reservationsEndAt', 'reservationsPickupUntil'] as const).map(
          (key) => (
            <div key={key} className="space-y-2">
              <LabelWithInfo htmlFor={key} info={t(`features.${key}Hint`)}>
                {t(`features.${key}`)}
              </LabelWithInfo>
              <Input
                id={key}
                type="datetime-local"
                aria-invalid={!!error}
                {...register(`features.${key}`)}
              />
            </div>
          )
        )}
      </div>
      {error && <FieldError>{error.message}</FieldError>}
      <ReservationTimesNotice className="pt-2" />
    </div>
  );
}

/** A fee in €, read-only while the bazaar runs. */
function EuroField({
  name,
  label,
  info,
  placeholder,
  feeLock,
  error,
}: {
  name: 'minCommission' | 'intakeFee' | 'maxFeesPerSeller';
  label: string;
  info: string;
  placeholder: string;
  feeLock: FeeLock;
  error?: string;
}) {
  const running = feeLock === 'running';
  return (
    <div className="space-y-2">
      <LabelWithInfo htmlFor={name} info={info}>
        {label}
      </LabelWithInfo>
      <div className="relative max-w-40">
        <AmountInput
          id={name}
          name={`features.${name}`}
          className="pr-8"
          placeholder={placeholder}
          readOnly={running}
          aria-readonly={running}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          €
        </span>
      </div>
      {feeLock && (
        <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          <Lock className="size-3" aria-hidden />
          {feeLockShort(feeLock)}
        </p>
      )}
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}

/** To which amounts and which way payouts in cash are rounded. */
function RoundingFields() {
  const { t } = useTranslation('organizer');
  const { register } = useFormContext();
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor="roundingMode">{t('features.roundingMode')}</Label>
        <NativeSelect id="roundingMode" {...register('features.roundingMode')}>
          <option value="nearest">{t('features.roundingNearest')}</option>
          <option value="down">{t('features.roundingDown')}</option>
          <option value="up">{t('features.roundingUp')}</option>
        </NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="roundingStep">{t('features.roundingStep')}</Label>
        <NativeSelect id="roundingStep" {...register('features.roundingStep')}>
          {ROUNDING_STEPS.map((step) => (
            <option key={step} value={String(step)}>
              {formatPrice(step)} €
            </option>
          ))}
        </NativeSelect>
      </div>
    </div>
  );
}

const MODE_LABELS = {
  accepted: 'features.intakeFeeModeAccepted',
  sold: 'features.intakeFeeModeSold',
  prepaid: 'features.intakeFeeModePrepaid',
} as const;
/** Who registered may only get it cheaper or later: the backend checks the same */
const MODE_BURDEN: Record<IntakeFeeMode, number> = { sold: 0, accepted: 1, prepaid: 2 };

/** For which items the fee per item is due and when; only once there is such a fee. */
function IntakeFeeModeField({ feeLock }: { feeLock: FeeLock }) {
  const { t } = useTranslation('organizer');
  const {
    register,
    watch,
    formState: { defaultValues },
  } = useFormContext();
  const groups = (watch('features.feeGroups') as { intakeFee?: number }[] | undefined) ?? [];
  const has = (fee: unknown) => typeof fee === 'number' && fee > 0;
  if (!has(watch('features.intakeFee')) && !groups.some((group) => has(group.intakeFee))) {
    return null;
  }
  const stored = (defaultValues?.features as { intakeFeeMode?: IntakeFeeMode } | undefined)
    ?.intakeFeeMode;
  return (
    <div className="space-y-2">
      <LabelWithInfo htmlFor="intakeFeeMode" info={t('features.intakeFeeModeHint')}>
        {t('features.intakeFeeMode')}
      </LabelWithInfo>
      <NativeSelect id="intakeFeeMode" className="max-w-sm" {...register('features.intakeFeeMode')}>
        {INTAKE_FEE_MODES.map((mode) => (
          <option
            key={mode}
            value={mode}
            disabled={
              !!feeLock &&
              !!stored &&
              mode !== stored &&
              (feeLock === 'running' || MODE_BURDEN[mode] > MODE_BURDEN[stored])
            }
          >
            {t(MODE_LABELS[mode])}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

/** Groups of switches; the creation wizard shows one group per step. */
export type FeaturePart = 'sale' | 'items' | 'registration' | 'fees';
const ALL_PARTS: FeaturePart[] = ['sale', 'items', 'registration', 'fees'];

/**
 * Proofs of purchase: whether, for which items and with which details. Comes after the
 * categories of the bazaar, as only those can be chosen here.
 */
function ProofSettingsEditor() {
  const { t } = useTranslation('organizer');
  const { watch, register, control } = useFormContext();
  const list = useQuery(api.categories.getAllCategories);
  const mode = watch('features.purchaseProofs.mode') as ProofSettings['mode'] | undefined;
  // Switched off and on again, the choice made before comes back
  const lastMode = useRef<ProofSettings['mode']>('request');
  if (mode && mode !== 'off') lastMode.current = mode;
  const categories = chosenTree((watch('categories') as string[] | undefined) ?? [], list ?? []);
  return (
    <Controller
      control={control}
      name="features.purchaseProofs.mode"
      render={({ field }) => (
        <SwitchRow
          id="purchase-proofs"
          icon={FileCheck}
          title={t('purchaseProof.title')}
          description={t('purchaseProof.info')}
          checked={!!mode && mode !== 'off'}
          onCheckedChange={(on) => field.onChange(on ? lastMode.current : 'off')}
        >
          <Notice variant="warning">{t('purchaseProof.notice')}</Notice>
          <div className="space-y-2">
            <LabelWithInfo htmlFor="purchase-proof-mode" info={t('purchaseProof.modeInfo')}>
              {t('purchaseProof.mode')}
            </LabelWithInfo>
            <NativeSelect id="purchase-proof-mode" {...register('features.purchaseProofs.mode')}>
              {(['request', 'suggest', 'all'] as const).map((m) => (
                <option key={m} value={m}>
                  {t(`purchaseProof.${m}`)}
                </option>
              ))}
            </NativeSelect>
          </div>
          {mode === 'suggest' && (
            <>
              <div className="space-y-2">
                <LabelWithInfo
                  htmlFor="purchase-proof-minimum"
                  info={t('purchaseProof.minimumInfo')}
                >
                  {t('purchaseProof.minimum')}
                </LabelWithInfo>
                <div className="relative max-w-40">
                  <AmountInput
                    id="purchase-proof-minimum"
                    name="features.purchaseProofs.minimum"
                    empty={null}
                    className="pr-8"
                    placeholder={t('features.none')}
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                    €
                  </span>
                </div>
              </div>
              <Controller
                control={control}
                name="features.purchaseProofs.categories"
                render={({ field: chosen }) => (
                  <CategoryTreePicker
                    idPrefix="proof"
                    label={t('purchaseProof.categories')}
                    info={t('purchaseProof.categoriesInfo')}
                    categoryList={categories}
                    value={chosen.value ?? []}
                    onChange={chosen.onChange}
                  />
                )}
              />
            </>
          )}
          <SwitchField
            name="features.purchaseProofs.address"
            title={t('purchaseProof.address')}
            description={t('purchaseProof.addressInfo')}
          />
          <SwitchField
            name="features.purchaseProofs.contact"
            title={t('purchaseProof.contact')}
            description={t('purchaseProof.contactInfo')}
          />
        </SwitchRow>
      )}
    />
  );
}

/** Organizer chooses which buyer and seller features this event offers. */
export function EditEventFeatures({
  feeLock = null,
  parts = ALL_PARTS,
  showHeader = true,
  bare = false,
  feeExampleKind = false,
  labelPreview = false,
  advanced = 'include',
  eventId,
}: {
  feeLock?: FeeLock;
  /** The kind of bazaar for the worked example of the conditions (#303); the wizard asks first */
  feeExampleKind?: boolean;
  /** The label as it is printed, below its settings; the wizard has it beside the form */
  labelPreview?: boolean;
  /** An event that is already there: its SumUp account can be connected */
  eventId?: Id<'events'>;
  parts?: FeaturePart[];
  showHeader?: boolean;
  /** Without its own card, e.g. the intake fee next to the commission */
  bare?: boolean;
  /**
   * Settings most bazaars leave alone (fee cap, reservations, private sellers): the wizard
   * shows them apart, folded (`exclude` here, `only` there)
   */
  advanced?: 'include' | 'exclude' | 'only';
}) {
  const { t } = useTranslation('organizer');
  const {
    register,
    watch,
    formState: { errors },
  } = useFormContext();
  const discounts = watch('features.discounts') as boolean;
  const priceOnLabel = watch('features.priceOnLabel') as boolean;
  const labelMark = watch('features.labelMark') as string;
  const publicCatalog = watch('features.publicCatalog') as boolean;
  const directSale = watch('features.directSale') as boolean;
  const registrationOpen = watch('features.registrationOpen') as boolean;
  const itemRegistrationOpen = watch('features.itemRegistrationOpen') as boolean;
  const needsCatalog = publicCatalog === false ? t('features.needsCatalog') : undefined;
  const featureErrors = errors.features as
    | Partial<
        Record<
          | 'maxDiscountPercent'
          | 'minCommission'
          | 'intakeFee'
          | 'maxItemsPerSeller'
          | 'maxItemsTotal'
          | 'donationPurpose'
          | 'maxFeesPerSeller',
          { message?: string }
        >
      >
    | undefined;

  const show = (part: FeaturePart) => parts.includes(part);
  const basic = advanced !== 'only';
  const expert = advanced !== 'exclude';

  const content = (
    <>
      {show('sale') && (
        <>
          {basic && (
            <>
              <FeatureToggle
                name="directSale"
                title={t('features.directSale')}
                description={t('features.directSaleText')}
              />

              <FeatureToggle
                name="publicCatalog"
                title={t('features.publicCatalog')}
                description={t('features.publicCatalogText')}
              />

              <FeatureToggle
                name="discounts"
                title={t('features.discounts')}
                description={t('features.discountsText')}
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <DiscountStartField />
                  <div className="space-y-2">
                    <LabelWithInfo htmlFor="maxDiscountPercent">
                      {t('features.maxDiscount')}
                    </LabelWithInfo>
                    <Input
                      id="maxDiscountPercent"
                      type="number"
                      min={1}
                      max={MAX_DISCOUNT_PERCENT}
                      {...register('features.maxDiscountPercent', { valueAsNumber: true })}
                    />
                    {featureErrors?.maxDiscountPercent && (
                      <FieldError>{featureErrors.maxDiscountPercent.message}</FieldError>
                    )}
                  </div>
                </div>
              </FeatureToggle>
              {/* The field is hidden once the discounts are off, its error must not be */}
              {!discounts && featureErrors?.maxDiscountPercent && (
                <FieldError>{featureErrors.maxDiscountPercent.message}</FieldError>
              )}
            </>
          )}
          {expert && (
            <>
              <FeatureToggle
                name="priceOffers"
                title={t('features.offers')}
                description={`${t('features.offersText')} ${t('features.payOnSite')}`}
                disabledHint={needsCatalog}
              />

              <FeatureToggle
                name="minimumPrice"
                title={t('features.minimum')}
                description={t('features.minimumText')}
              />

              <FeatureToggle
                name="questions"
                title={t('features.questions')}
                description={t('features.questionsText')}
                disabledHint={needsCatalog}
              >
                <SwitchField
                  name="features.questionsDuringEventOnly"
                  title={t('features.questionsDuringEvent')}
                  description={t('features.questionsDuringEventText')}
                />
              </FeatureToggle>

              <FeatureToggle
                name="reservations"
                title={t('features.reservations')}
                description={t('features.reservationsText')}
                disabledHint={
                  needsCatalog ?? (directSale ? t('features.notWithDirectSale') : undefined)
                }
              >
                <ReservationTimeFields />
              </FeatureToggle>
            </>
          )}
          {basic && (
            <FeatureToggle
              name="cardPayments"
              title={t('features.cardPayments')}
              description={t('features.cardPaymentsText')}
            >
              {eventId && <SumUpConnectionSettings eventId={eventId} />}
            </FeatureToggle>
          )}
          {expert && (
            <FeatureToggle
              name="bankTransfer"
              title={t('features.bankTransfer')}
              description={t('features.bankTransferText')}
              disabledHint={directSale ? t('features.bankTransferDirect') : undefined}
            />
          )}
          {expert && (
            <FeatureToggle
              name="roundsPayouts"
              title={t('features.rounding')}
              description={t('features.roundingText')}
              disabledHint={directSale ? t('features.bankTransferDirect') : undefined}
            >
              <RoundingFields />
            </FeatureToggle>
          )}
        </>
      )}

      {show('items') && (
        <>
          {basic && (
            <FeatureToggle
              name="photosOptional"
              title={t('features.photosOptional')}
              description={t('features.photosOptionalText')}
            />
          )}
          {expert && (
            <FeatureToggle
              name="donations"
              title={t('features.donations')}
              description={t('features.donationsText')}
            >
              <div className="space-y-2">
                <LabelWithInfo htmlFor="donationPurpose" info={t('features.donationPurposeHint')}>
                  {t('features.donationPurpose')}
                </LabelWithInfo>
                <Input
                  id="donationPurpose"
                  maxLength={MAX_DONATION_PURPOSE}
                  placeholder={t('features.donationPurposePlaceholder')}
                  aria-invalid={!!featureErrors?.donationPurpose}
                  {...register('features.donationPurpose')}
                />
                {featureErrors?.donationPurpose && (
                  <FieldError>{featureErrors.donationPurpose.message}</FieldError>
                )}
              </div>
            </FeatureToggle>
          )}
          {basic && (
            <div className="space-y-2">
              <FeatureToggle
                name="itemRegistrationOpen"
                title={t('features.itemRegistrationOpen')}
                description={t('features.itemRegistrationOpenText')}
              >
                <div className="max-w-xs space-y-2">
                  <LabelWithInfo
                    htmlFor="itemRegistrationEndsAt"
                    info={t('features.itemRegistrationUntilHint')}
                  >
                    {t('features.itemRegistrationUntil')}
                  </LabelWithInfo>
                  <Input
                    id="itemRegistrationEndsAt"
                    type="datetime-local"
                    {...register('features.itemRegistrationEndsAt')}
                  />
                </div>
              </FeatureToggle>
              {!itemRegistrationOpen && <Notice>{t('features.itemRegistrationClosedHint')}</Notice>}
            </div>
          )}
          {expert && <RequiredFieldsPicker />}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {basic && (
              <div className="min-w-0 space-y-2">
                <LabelWithInfo
                  htmlFor="maxItemsPerSeller"
                  info={`${t('features.maxItemsHint')} ${feeLock ? t('features.maxItemsLocked') : t('features.maxItemsLater')}`}
                >
                  {t('features.maxItems')}
                </LabelWithInfo>
                <Input
                  id="maxItemsPerSeller"
                  type="number"
                  min={1}
                  className="max-w-40"
                  placeholder={t('features.unlimited')}
                  {...register('features.maxItemsPerSeller', { valueAsNumber: true })}
                />
                {featureErrors?.maxItemsPerSeller && (
                  <FieldError>{featureErrors.maxItemsPerSeller.message}</FieldError>
                )}
              </div>
            )}
            {expert && (
              <>
                <div className="min-w-0 space-y-2">
                  <LabelWithInfo htmlFor="maxItemsTotal" info={t('features.maxItemsTotalHint')}>
                    {t('features.maxItemsTotal')}
                  </LabelWithInfo>
                  <Input
                    id="maxItemsTotal"
                    type="number"
                    min={1}
                    className="max-w-40"
                    placeholder={t('features.unlimited')}
                    {...register('features.maxItemsTotal', { valueAsNumber: true })}
                  />
                  {featureErrors?.maxItemsTotal && (
                    <FieldError>{featureErrors.maxItemsTotal.message}</FieldError>
                  )}
                </div>
                <div className="min-w-0 sm:col-span-2">
                  <CategoryLimits feeLock={feeLock} />
                </div>
              </>
            )}
          </div>
          {basic && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="min-w-0 space-y-2">
                  <LabelWithInfo htmlFor="labelFormat" info={t('features.labelsHint')}>
                    {t('features.labels')}
                  </LabelWithInfo>
                  <NativeSelect id="labelFormat" {...register('features.labelFormat')}>
                    <option value="standard">{t('features.labelsLarge')}</option>
                    <option value="small">{t('features.labelsSmall')}</option>
                  </NativeSelect>
                </div>
                <div className="min-w-0 space-y-2">
                  <LabelWithInfo
                    htmlFor="labelMark"
                    info={t(
                      labelMark === 'none'
                        ? 'features.labelMarkNoneHint'
                        : labelMark === 'sellerNumber'
                          ? 'features.labelMarkSellerNumberHint'
                          : 'features.labelMarkUniversalHint'
                    )}
                  >
                    {t('features.labelMark')}
                  </LabelWithInfo>
                  <NativeSelect id="labelMark" {...register('features.labelMark')}>
                    <option value="universal">{t('features.labelMarkUniversal')}</option>
                    <option value="sellerNumber">{t('features.labelMarkSellerNumber')}</option>
                    <option value="none">{t('features.labelMarkNone')}</option>
                  </NativeSelect>
                </div>
                {labelMark === 'sellerNumber' && (
                  <Notice variant="warning" className="sm:col-span-2">
                    {t('features.labelMarkSellerNumberWarning')}
                  </Notice>
                )}
              </div>

              {/* The notice belongs to its switch: one row, no line between them */}
              <div className="space-y-3">
                <FeatureToggle
                  name="priceOnLabel"
                  title={t('features.priceOnLabel')}
                  description={t('features.priceOnLabelText')}
                />
                {priceOnLabel && discounts && (
                  <Notice variant="warning">{t('features.priceOnLabelDiscounts')}</Notice>
                )}
                {labelPreview && <LabelSettingsPreview />}
              </div>

              <FeatureToggle
                name="printHelp"
                title={t('features.printHelp')}
                description={t('features.printHelpText')}
              />
            </>
          )}
          {expert && <ProofSettingsEditor />}
        </>
      )}

      {show('registration') && (
        <>
          {basic && (
            // The hint belongs to its switch: one row, no line between them
            <div className="space-y-2">
              <FeatureToggle
                name="registrationOpen"
                title={t('features.registrationOpen')}
                description={t('features.registrationOpenText')}
              >
                <RegistrationWindowFields />
              </FeatureToggle>
              {!(registrationOpen && itemRegistrationOpen) && (
                <Notice>
                  {t(
                    registrationOpen
                      ? 'features.registrationItemsClosedHint'
                      : 'features.registrationClosedHint'
                  )}
                </Notice>
              )}
            </div>
          )}
          {basic && (
            <FeatureToggle
              name="applications"
              title={t('features.applications')}
              description={t('features.applicationsText')}
            />
          )}
          {basic && (
            <FeatureToggle
              name="volunteerPlan"
              title={t('features.volunteerPlan')}
              description={t('features.volunteerPlanText')}
            />
          )}

          {expert && (
            <>
              <FeatureToggle
                name="privateSellersOnly"
                title={t('features.privateSellers')}
                description={t('features.privateSellersText')}
              />

              <FeatureToggle
                name="fixedSellerData"
                title={t('features.fixedData')}
                description={t('features.fixedDataText')}
              />
            </>
          )}
        </>
      )}

      {show('fees') && (
        <>
          {basic && (
            <EuroField
              name="minCommission"
              label={t('features.minCommission')}
              info={`${t('features.minCommissionHint')} ${feeLock ? feeLockHint(feeLock) : t('features.minCommissionLater')}`}
              placeholder={t('features.none')}
              feeLock={feeLock}
              error={featureErrors?.minCommission?.message}
            />
          )}
          {basic && (
            <EuroField
              name="intakeFee"
              label={t('features.intakeFee')}
              info={feeLock ? feeLockHint(feeLock) : t('features.intakeFeeHint')}
              placeholder={t('features.none')}
              feeLock={feeLock}
              error={featureErrors?.intakeFee?.message}
            />
          )}
          {basic && <IntakeFeeModeField feeLock={feeLock} />}
          {expert && (
            <EuroField
              name="maxFeesPerSeller"
              label={t('features.maxFees')}
              info={`${t('features.maxFeesHint')} ${feeLock ? feeLockHint(feeLock) : t('features.maxFeesLater')}`}
              placeholder={t('features.noCap')}
              // Amounts in cents are allowed, like the backend takes them
              feeLock={feeLock}
              error={featureErrors?.maxFeesPerSeller?.message}
            />
          )}
          {basic && feeExampleKind && (
            <div className="min-w-0 space-y-2">
              <LabelWithInfo htmlFor="eventType" info={t('features.feeExampleHint')}>
                {t('features.feeExample')}
              </LabelWithInfo>
              <NativeSelect id="eventType" {...register('features.eventType')}>
                <option value="">{t('features.feeExampleNeutral')}</option>
                {EVENT_TYPES.map((type) => (
                  <option key={type.id} value={type.id}>
                    {t(`eventTypes.${type.id}.title`)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
        </>
      )}
    </>
  );
  if (bare) return content;
  return (
    <FormSection
      title={showHeader ? t('features.title') : undefined}
      description={showHeader ? t('features.intro') : undefined}
      contentClassName={FORM_ROWS}
    >
      {content}
    </FormSection>
  );
}
