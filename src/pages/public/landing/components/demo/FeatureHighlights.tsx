import {
  BadgePercent,
  CreditCard,
  Tags,
  Nfc,
  Check,
  CloudUpload,
  Handshake,
  Sparkles,
  Wifi,
  WifiOff,
  RotateCcw,
  ArrowRight,
} from 'lucide-react';
import { PrintedLabel } from '../../../../../components/products/PrintedLabel';
import { GalleryControls } from '../GalleryControls';
import { useDemoGallery } from '../../hooks/useDemoGallery';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MarketItem } from '../../../../../components/illustrations/MarketScene';
import { MarketingLink } from '../../../../../components/marketing/MarketingLink';
import { useMarketing } from '../../../../../components/marketing/marketingEnv';
import { BAZAAR_TYPE_PAGES } from '../../../../../shared/localizedRoutes';
import { EVENT_TYPES } from '../../../../../lib/eventTypes';
import { cn, formatPrice } from '../../../../../lib/utils';
import { HangTag, PhoneFrame } from './Illustrations';

const euro = (value: number) => `${formatPrice(value)}\u00a0€`;
const action =
  'rounded-xl bg-primary px-4 py-3 text-sm font-bold text-primary-foreground cursor-pointer motion-safe:transition-transform motion-safe:hover:-translate-y-0.5 motion-safe:active:scale-95';
const choice =
  'cursor-pointer rounded-xl border bg-card px-2 py-2 text-sm font-semibold transition-colors hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary';

const OFFLINE_SALES = [19, 7.5, 45];

function OfflineDemo() {
  const { t } = useTranslation('landing');
  const [sales, setSales] = useState(0);
  const offline = sales <= OFFLINE_SALES.length;
  const status = !offline
    ? t('features.highlights.offline.demo.synced')
    : sales
      ? t('features.highlights.offline.demo.stored', { count: sales })
      : t('features.highlights.offline.demo.keepsSelling');
  const total = OFFLINE_SALES.slice(0, sales).reduce((sum, amount) => sum + amount, 0);

  return (
    <div className="flex w-full max-w-lg items-center justify-center gap-4 sm:gap-6">
      <PhoneFrame className="min-h-72 w-[46%] max-w-40 shrink-0">
        <div className="flex items-center justify-between gap-1 border-b px-2.5 py-1.5">
          <span className="truncate text-[0.6rem] font-bold">{t('demo.checkout')}</span>
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[0.5rem] font-bold',
              offline
                ? 'bg-destructive/15 text-destructive'
                : 'bg-success-soft text-success-soft-foreground'
            )}
          >
            {offline ? <WifiOff className="size-2.5" /> : <Wifi className="size-2.5" />}
            {offline
              ? t('features.highlights.offline.demo.offline')
              : t('features.highlights.offline.demo.online')}
          </span>
        </div>
        <ul className="space-y-1.5 p-2">
          {OFFLINE_SALES.map((amount, index) => (
            <li key={amount}>
              <div
                className={cn(
                  'flex items-center justify-between gap-1 rounded-lg border bg-card px-2 py-1.5',
                  index < sales ? 'landing-fade-up' : 'invisible'
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate text-[0.55rem] text-muted-foreground">
                    {t('features.highlights.offline.demo.sale', { number: index + 1 })}
                  </span>
                  <span className="block text-[0.7rem] font-bold tabular-nums">{euro(amount)}</span>
                </span>
                <span
                  className={cn(
                    'flex size-4 shrink-0 items-center justify-center rounded-full transition-colors duration-300',
                    !offline
                      ? 'bg-success-soft text-success-soft-foreground'
                      : 'bg-muted text-muted-foreground'
                  )}
                >
                  {!offline ? <Check className="size-2.5" /> : <CloudUpload className="size-2.5" />}
                </span>
              </div>
            </li>
          ))}
        </ul>
        <div className="mx-2 mb-2 mt-auto flex items-baseline justify-between border-t pt-1.5">
          <span className="text-[0.55rem] text-muted-foreground">{t('demo.total')}</span>
          <span className="text-sm font-extrabold tabular-nums">{euro(total)}</span>
        </div>
      </PhoneFrame>

      {/* What is going on, in big: the network sign and the state of the stored sales */}
      <div className="flex min-w-0 flex-1 flex-col items-center gap-3 text-center">
        <span
          // Sign and colour change together: no green ground under a crossed-out sign
          key={offline ? 'offline' : 'online'}
          className={cn(
            'landing-pop relative flex size-16 items-center justify-center rounded-3xl shadow-lg sm:size-20',
            offline
              ? 'bg-destructive/15 text-destructive'
              : 'bg-success-soft text-success-soft-foreground'
          )}
        >
          {offline ? (
            <WifiOff className="size-8 sm:size-10" />
          ) : (
            <Wifi className="size-8 sm:size-10" />
          )}
          {sales > 0 && offline && (
            <span className="landing-pop absolute -right-2 -top-2 flex size-6 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background tabular-nums">
              {sales}
            </span>
          )}
        </span>
        <p
          aria-live="polite"
          className="landing-fade-up min-h-10 text-balance text-sm font-semibold leading-snug"
        >
          {status}
        </p>
        <button type="button" className={action} onClick={() => setSales(offline ? sales + 1 : 0)}>
          {!offline
            ? t('features.reset')
            : sales === OFFLINE_SALES.length
              ? t('features.connect')
              : t('features.sell', { price: euro(OFFLINE_SALES[sales]) })}
        </button>
      </div>
    </div>
  );
}

function WizardDemo() {
  const { t } = useTranslation(['landing', 'organizer']);
  const { page } = useMarketing();
  const [type, setType] = useState(EVENT_TYPES[0]);
  const highlights = t(`organizer:eventTypes.${type.id}.highlights`, {
    returnObjects: true,
  }) as string[];
  return (
    <div className="w-full max-w-lg space-y-4">
      <div className="grid grid-cols-2 gap-2">
        {EVENT_TYPES.map((item) => (
          <button
            type="button"
            className={choice}
            key={item.id}
            aria-pressed={type === item}
            onClick={() => setType(item)}
          >
            {t(`organizer:eventTypes.${item.id}.title`)}
          </button>
        ))}
      </div>
      <div
        key={type.id}
        className="landing-fade-up flex flex-wrap items-center justify-center gap-4 rounded-2xl border bg-card p-4 shadow-sm"
      >
        <MarketItem item={type.item} className="landing-pop h-24 w-28" />
        <div className="min-w-0 flex-auto basis-48 space-y-2">
          {highlights.map((text, i) => (
            <p
              key={text}
              className="landing-fade-up flex items-center gap-2 text-sm"
              style={{ animationDelay: i * 90 + 'ms' }}
            >
              <Check className="size-4 shrink-0 text-primary" />
              {text}
            </p>
          ))}
          <MarketingLink
            to={page(BAZAAR_TYPE_PAGES[type.id])}
            className="inline-flex items-center gap-1 text-sm font-bold text-primary hover:underline"
          >
            {t('kinds.more')}
            <ArrowRight className="size-4" />
          </MarketingLink>
        </div>
      </div>
    </div>
  );
}

function DiscountDemo() {
  const { t } = useTranslation('landing');
  const [discount, setDiscount] = useState(25);
  return (
    <div className="w-full max-w-sm">
      <div
        className="relative mx-auto w-fit origin-top motion-safe:transition-transform"
        style={{ transform: `rotate(${(discount - 25) / 6}deg)` }}
      >
        <MarketItem item="clothing" className="h-36 w-44 sm:h-44 sm:w-56" />
        <HangTag
          className="market-tag absolute -right-3 top-4 w-16 origin-top rotate-12 drop-shadow-md"
          price={20}
          title={t('tour.clothing.item')}
        />
      </div>
      <div className="mt-3 rounded-2xl border bg-card p-5 shadow-md">
        <label className="block text-sm font-semibold">
          <span className="flex justify-between">
            {t('features.discount')}
            <span aria-hidden="true" className="font-bold text-primary">
              {discount} %
            </span>
          </span>
          <input
            type="range"
            aria-valuetext={discount + ' %'}
            min="0"
            max="50"
            step="5"
            value={discount}
            onChange={(event) => setDiscount(event.target.valueAsNumber)}
            className="my-2 h-6 w-full cursor-pointer accent-primary"
          />
        </label>
        <div className="flex items-center justify-between gap-2 border-t pt-3">
          <span className="text-sm font-bold">{t('features.highlights.offer.demo.checkout')}</span>
          <output className="text-2xl font-extrabold tabular-nums text-primary">
            {euro(20 * (1 - discount / 100))}
          </output>
        </div>
      </div>
    </div>
  );
}

function OfferDemo() {
  const { t } = useTranslation('landing');
  const [accepted, setAccepted] = useState<boolean>();
  return (
    <div className="w-full max-w-sm space-y-4">
      <div className="landing-fade-up mr-6 flex items-center gap-3 rounded-2xl rounded-bl-sm border bg-card p-4 shadow-sm">
        <MarketItem item="bike" className="w-20 shrink-0" />
        <div>
          <p className="text-xs text-muted-foreground">
            {t('features.highlights.offer.demo.item', { price: euro(20) })}
          </p>
          <p className="font-semibold">
            {t('features.highlights.offer.demo.offer', { price: euro(15) })}
          </p>
        </div>
      </div>
      <div
        className="landing-fade-up ml-6 rounded-2xl rounded-br-sm border bg-card p-4 shadow-sm"
        style={{ animationDelay: '120ms' }}
      >
        <p className="mb-2 text-sm font-bold">{t('features.highlights.offer.demo.inbox')}</p>
        <div className="grid grid-cols-2 gap-2">
          {[true, false].map((yes) => (
            <button
              key={String(yes)}
              type="button"
              className={choice}
              aria-pressed={accepted === yes}
              onClick={() => setAccepted(yes)}
            >
              {t(
                yes
                  ? 'features.highlights.offer.demo.accept'
                  : 'features.highlights.offer.demo.decline'
              )}
            </button>
          ))}
        </div>
      </div>
      <div
        aria-live="polite"
        className="flex min-h-14 items-center justify-between gap-2 rounded-2xl bg-card px-4 font-bold"
      >
        {t('features.highlights.offer.demo.checkout')}
        <span key={String(accepted)} className="landing-pop text-xl text-primary">
          {euro(accepted ? 15 : 20)}
        </span>
        <button
          type="button"
          onClick={() => setAccepted(undefined)}
          className="cursor-pointer rounded-full p-2 hover:bg-muted"
          aria-label={t('features.reset')}
        >
          <RotateCcw className="size-4" />
        </button>
      </div>
    </div>
  );
}

const labelItems = [
  { item: 'clothing', size: '104', price: 12 },
  { item: 'kids', size: '', price: 5 },
  { item: 'helmet', size: 'S', price: 8 },
] as const;

function LabelDemo() {
  const { t } = useTranslation('landing');
  const [index, setIndex] = useState(0);
  const { item, size, price } = labelItems[index];
  return (
    <div className="w-full max-w-xs text-center">
      <div key={item} className="landing-fade-up" aria-live="polite">
        <MarketItem item={item} className="mx-auto mb-4 h-28 w-36" />
        <PrintedLabel
          format="small"
          className="mx-auto w-full max-w-64 rounded-md shadow-lg ring-1 ring-black/10"
          label={{ title: t(`features.highlights.labels.${item}`), size, price, sortCode: 66647 }}
        />
      </div>
      <button
        type="button"
        className={cn(action, 'mt-6 inline-flex items-center gap-2')}
        onClick={() => setIndex((index + 1) % labelItems.length)}
      >
        {t('features.highlights.labels.next')}
        <ArrowRight className="size-4" />
      </button>
    </div>
  );
}

function PaymentDemo() {
  const { t } = useTranslation('landing');
  const [phase, setPhase] = useState<'cart' | 'reader' | 'paid'>('cart');
  const paid = phase === 'paid';
  return (
    <div className="w-full max-w-xs rounded-3xl border bg-card p-5 text-center shadow-lg sm:p-7">
      <div aria-live="polite">
        <div key={phase} className="landing-fade-up">
          {phase === 'cart' ? (
            <div className="flex h-24 items-center justify-center">
              {(['kids', 'clothing', 'helmet'] as const).map((item) => (
                <MarketItem key={item} item={item} className="h-full w-1/3" />
              ))}
            </div>
          ) : paid ? (
            <span className="landing-pop mx-auto grid size-24 place-items-center rounded-full bg-success-soft text-success-soft-foreground">
              <Check className="size-12" />
            </span>
          ) : (
            <div className="relative mx-auto h-24 w-40">
              <div className="absolute left-3 top-0 grid h-24 w-20 place-items-center rounded-2xl border-4 border-slate-800 bg-white text-slate-900 shadow-md">
                <Nfc className="size-8" />
              </div>
              <span className="landing-fade-up absolute bottom-0 right-0">
                <CreditCard
                  className="size-20 rotate-12 fill-primary text-primary-foreground drop-shadow-lg"
                  strokeWidth={1.2}
                />
              </span>
            </div>
          )}
          <p className="mt-4 text-sm font-semibold text-muted-foreground">
            {t(`features.highlights.payment.${phase}`)}
          </p>
        </div>
        <p className="my-3 text-4xl font-extrabold tabular-nums">{euro(23)}</p>
      </div>
      <button
        type="button"
        className={cn(action, 'w-full')}
        onClick={() => setPhase(phase === 'cart' ? 'reader' : paid ? 'cart' : 'paid')}
      >
        {t(
          phase === 'cart'
            ? 'features.highlights.payment.send'
            : paid
              ? 'features.reset'
              : 'features.highlights.payment.tap'
        )}
      </button>
    </div>
  );
}

const examples = [
  { id: 'discount', icon: BadgePercent, Demo: DiscountDemo },
  { id: 'offer', icon: Handshake, Demo: OfferDemo },
  { id: 'offline', icon: WifiOff, Demo: OfflineDemo },
  { id: 'labels', icon: Tags, Demo: LabelDemo },
  { id: 'payment', icon: CreditCard, Demo: PaymentDemo },
  { id: 'wizard', icon: Sparkles, Demo: WizardDemo },
] as const;

export function FeatureHighlights() {
  const { t } = useTranslation('landing');
  const gallery = useDemoGallery(examples.length);
  const { active, select } = gallery;
  const { id, Demo } = examples[active];
  return (
    <section {...gallery.swipe} aria-label={t('features.try')} className="mx-auto max-w-6xl px-4">
      <div className="grid overflow-hidden rounded-[2rem] border bg-card shadow-sm lg:grid-cols-[2fr_3fr]">
        <div className="p-4 sm:p-8 lg:p-10">
          <div className="grid grid-cols-2 gap-2">
            {examples.map(({ id, icon: Icon }, i) => (
              <button
                type="button"
                className={cn(
                  choice,
                  'flex min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-xs min-[370px]:flex-row sm:gap-2 sm:py-3 sm:text-sm lg:flex-col xl:flex-row'
                )}
                key={id}
                aria-pressed={i === active}
                onClick={() => select(i)}
              >
                <Icon className="size-4 shrink-0 sm:size-5" />
                {t(`features.highlights.${id}.short`)}
              </button>
            ))}
          </div>
          <div className="mt-4">
            <GalleryControls
              gallery={gallery}
              titles={examples.map((example) => t(`features.highlights.${example.id}.short`))}
            />
          </div>
          <div key={id} className="landing-fade-up mt-4 space-y-2" aria-live="polite">
            <h2 className="text-balance text-2xl font-extrabold tracking-tight sm:text-3xl">
              {t(`features.highlights.${id}.title`)}
            </h2>
            <p className="text-pretty leading-relaxed text-muted-foreground">
              {t(`features.highlights.${id}.text`)}
            </p>
            {(id === 'labels' || id === 'payment') && (
              <a
                href={id === 'labels' ? '#universal-labels' : '#card-payment'}
                className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"
              >
                {t('features.details')}
                <ArrowRight className="size-4" />
              </a>
            )}
          </div>
        </div>
        <div
          key={id}
          className="landing-fade-up flex min-h-96 items-center justify-center bg-gradient-to-br from-primary/10 via-muted/60 to-primary/5 p-4 sm:p-8"
        >
          <Demo />
        </div>
      </div>
    </section>
  );
}
