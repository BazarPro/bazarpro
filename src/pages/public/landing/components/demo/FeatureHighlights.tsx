import {
  BadgePercent,
  Check,
  CloudUpload,
  Handshake,
  Sparkles,
  Wifi,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn, formatPrice } from '../../../../../lib/utils';
import { useInView, usePrefersReducedMotion } from '../../hooks/useLandingMotion';
import { usePhaseLoop } from '../../hooks/usePhaseLoop';
import { HangTag, PhoneFrame } from './Illustrations';

/*
 * The four features that set BazarPro apart, each a tile with a small looping demo.
 * The demos step through phases (usePhaseLoop) and run only while in view; with reduced
 * motion they rest in their last, complete phase. Decorative: title and text say it all.
 */

/** With a no-break space: the € never wraps to a line of its own */
const euro = (value: number) => `${formatPrice(value)}\u00a0€`;

/** Fades and lifts an element in once `show` is true; stays in its place before. */
function Reveal({
  show,
  children,
  className,
}: {
  show: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'transition-all duration-500 ease-out motion-reduce:transition-none',
        show ? 'translate-y-0 opacity-100' : 'translate-y-1.5 opacity-0',
        className
      )}
    >
      {children}
    </div>
  );
}

/** A finger tap on a button: pressed while `pressed`. */
function tapClass(pressed: boolean) {
  return cn(
    'transition-all duration-200 motion-reduce:transition-none',
    pressed && 'scale-95 ring-4 ring-primary/30'
  );
}

// --- Offline checkout -------------------------------------------------------------------

/** online → offline → three sales stored on the phone → online again → all booked */
const OFFLINE_PHASES = [600, 1100, 900, 900, 1100, 1200, 2800];
const OFFLINE_SALES = [19, 7.5, 45];

function OfflineDemo({ running }: { running: boolean }) {
  const { t } = useTranslation('landing');
  const phase = usePhaseLoop(OFFLINE_PHASES, running);
  const offline = phase >= 1 && phase <= 4;
  const syncing = phase === 5;
  const synced = phase === 6;
  const sales = phase >= 6 ? 3 : Math.max(0, Math.min(3, phase - 1));
  const status = synced
    ? t('features.highlights.offline.demo.synced')
    : syncing
      ? t('features.highlights.offline.demo.syncing')
      : offline && sales > 0
        ? t('features.highlights.offline.demo.stored', { count: sales })
        : offline
          ? t('features.highlights.offline.demo.keepsSelling')
          : t('features.highlights.offline.demo.ready');
  const total = OFFLINE_SALES.slice(0, sales).reduce((sum, amount) => sum + amount, 0);

  return (
    <div className="flex w-full max-w-lg items-center justify-center gap-4 sm:gap-6">
      <PhoneFrame short className="w-[46%] max-w-44 shrink-0 sm:w-40">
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
              <Reveal
                show={index < sales}
                className="flex items-center justify-between gap-1 rounded-lg border bg-card px-2 py-1.5"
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
                    synced
                      ? 'bg-success-soft text-success-soft-foreground'
                      : 'bg-muted text-muted-foreground'
                  )}
                >
                  {synced ? (
                    <Check className="size-2.5" />
                  ) : (
                    <CloudUpload className={cn('size-2.5', syncing && 'animate-pulse')} />
                  )}
                </span>
              </Reveal>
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
          {sales > 0 && !synced && (
            <span className="landing-pop absolute -right-2 -top-2 flex size-6 items-center justify-center rounded-full bg-foreground text-xs font-bold text-background tabular-nums">
              {sales}
            </span>
          )}
        </span>
        <p
          key={status}
          className="landing-fade-up min-h-10 text-balance text-sm font-semibold leading-snug"
        >
          {status}
        </p>
      </div>
    </div>
  );
}

// --- Wizard with templates --------------------------------------------------------------

const WIZARD_TYPES = ['kidsBazaar', 'skiBazaar', 'bikeExchange'] as const;
const WIZARD_PHASES = [2800, 2800, 2800];

function WizardDemo({ running }: { running: boolean }) {
  const { t } = useTranslation(['landing', 'organizer']);
  const phase = usePhaseLoop(WIZARD_PHASES, running);
  // The last phase is the resting one: the kids' bazaar, the most common
  const selected = WIZARD_TYPES[(phase + 1) % WIZARD_TYPES.length];
  const highlights = t(`organizer:eventTypes.${selected}.highlights`, {
    returnObjects: true,
  }) as string[];

  return (
    <div className="w-full max-w-xs space-y-3">
      <p className="text-center text-xs font-semibold text-muted-foreground">
        {t('features.highlights.wizard.demo.pick')}
      </p>
      <div className="flex flex-wrap justify-center gap-1.5">
        {WIZARD_TYPES.map((type) => (
          <span
            // Remounted when picked, so the tap plays
            key={type === selected ? `${type}-picked` : type}
            className={cn(
              'rounded-full border px-2.5 py-1 text-xs font-semibold',
              type === selected && 'landing-tap',
              type === selected
                ? 'border-primary bg-primary text-primary-foreground shadow-md'
                : 'bg-card text-muted-foreground'
            )}
          >
            {t(`organizer:eventTypes.${type}.title`)}
          </span>
        ))}
      </div>
      <ul key={selected} className="space-y-2 rounded-2xl border bg-card p-4 shadow-lg">
        {highlights.map((highlight, index) => (
          <li
            key={highlight}
            className="landing-fade-up flex items-center gap-2 text-sm"
            style={{ animationDelay: `${index * 250}ms` }}
          >
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
              <Check className="size-3" />
            </span>
            {highlight}
          </li>
        ))}
      </ul>
    </div>
  );
}

// --- Discounts without a new label ------------------------------------------------------

/** 20 € on the tag → the seller taps −50 % → the checkout charges 10 €, same label */
const DISCOUNT_PHASES = [1300, 600, 2800];

function DiscountDemo({ running }: { running: boolean }) {
  const { t } = useTranslation('landing');
  const phase = usePhaseLoop(DISCOUNT_PHASES, running);
  const tapped = phase === 1;
  const discounted = phase === 2;
  return (
    <div className="flex w-full max-w-xs items-start justify-center gap-4">
      <div className="flex flex-col items-center gap-2">
        <HangTag className="w-20" title={t('features.highlights.discount.demo.item')} price={20} />
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[0.65rem] font-semibold text-muted-foreground">
          <Check className="size-3 shrink-0" /> {t('features.highlights.discount.demo.sameLabel')}
        </span>
      </div>
      <div className="mt-3 w-40 space-y-2 rounded-2xl border bg-card p-3 shadow-lg">
        <p className="truncate text-xs text-muted-foreground">
          {t('features.highlights.discount.demo.item')}
        </p>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span
            className={cn(
              'whitespace-nowrap font-extrabold tabular-nums transition-all duration-300',
              discounted ? 'text-sm text-muted-foreground line-through' : 'text-xl'
            )}
          >
            {euro(20)}
          </span>
          {discounted && (
            <span className="landing-pop whitespace-nowrap text-xl font-extrabold tabular-nums text-primary">
              {euro(10)}
            </span>
          )}
        </div>
        <span
          className={cn(
            'block rounded-lg py-1.5 text-center text-xs font-bold',
            discounted ? 'bg-muted text-muted-foreground' : 'bg-primary text-primary-foreground',
            tapClass(tapped)
          )}
        >
          {discounted
            ? t('features.highlights.discount.demo.active')
            : t('features.highlights.discount.demo.action')}
        </span>
      </div>
    </div>
  );
}

// --- Price offers -----------------------------------------------------------------------

/** A visitor offers 15 € for the 20 € item → the seller accepts → valid at the checkout */
const OFFER_PHASES = [700, 1400, 700, 3000];

function OfferDemo({ running }: { running: boolean }) {
  const { t } = useTranslation('landing');
  const phase = usePhaseLoop(OFFER_PHASES, running);
  return (
    <div className="grid w-full max-w-2xl items-center gap-3 sm:grid-cols-3 sm:gap-4">
      {/* The visitor asks */}
      <Reveal show={phase >= 1}>
        <div className="max-w-[16rem] rounded-2xl rounded-bl-sm border bg-card p-3 shadow-lg sm:max-w-none">
          <p className="text-[0.65rem] font-semibold text-muted-foreground">
            {t('features.highlights.offer.demo.visitor')}
          </p>
          <p className="text-sm font-semibold">
            {t('features.highlights.offer.demo.offer', { price: euro(15) })}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('features.highlights.offer.demo.item', { price: euro(20) })}
          </p>
        </div>
      </Reveal>
      {/* The seller decides with one tap */}
      <Reveal show={phase >= 1}>
        <div className="mx-auto max-w-[16rem] space-y-2 rounded-2xl border bg-card p-3 shadow-lg sm:max-w-none">
          <p className="text-[0.65rem] font-semibold text-muted-foreground">
            {t('features.highlights.offer.demo.inbox')}
          </p>
          <p className="text-lg font-extrabold tabular-nums">{euro(15)}</p>
          {phase < 3 ? (
            <div className="grid grid-cols-2 gap-1.5">
              <span
                className={cn(
                  'rounded-lg bg-primary py-1.5 text-center text-xs font-bold text-primary-foreground',
                  tapClass(phase === 2)
                )}
              >
                {t('features.highlights.offer.demo.accept')}
              </span>
              <span className="rounded-lg bg-muted py-1.5 text-center text-xs font-bold text-muted-foreground">
                {t('features.highlights.offer.demo.decline')}
              </span>
            </div>
          ) : (
            <p className="landing-pop flex items-center justify-center gap-1 rounded-lg bg-success-soft py-1.5 text-xs font-bold text-success-soft-foreground">
              <Check className="size-3.5" /> {t('features.highlights.offer.demo.accepted')}
            </p>
          )}
        </div>
      </Reveal>
      {/* And the checkout charges the new price */}
      <Reveal show={phase >= 3}>
        <div className="ml-auto max-w-[16rem] rounded-2xl rounded-br-sm bg-success-soft p-3 text-success-soft-foreground shadow-lg sm:max-w-none">
          <p className="text-xs font-semibold">{t('features.highlights.offer.demo.checkout')}</p>
          <p className="text-2xl font-extrabold tabular-nums">{euro(15)}</p>
        </div>
      </Reveal>
    </div>
  );
}

// --- The tiles --------------------------------------------------------------------------

interface Highlight {
  id: 'offline' | 'wizard' | 'discount' | 'offer';
  icon: LucideIcon;
  Demo: (props: { running: boolean }) => ReactNode;
  /** Wide tiles span two of three columns on large screens */
  wide?: boolean;
}

const HIGHLIGHTS: Highlight[] = [
  { id: 'offline', icon: WifiOff, Demo: OfflineDemo, wide: true },
  { id: 'wizard', icon: Sparkles, Demo: WizardDemo },
  { id: 'discount', icon: BadgePercent, Demo: DiscountDemo },
  { id: 'offer', icon: Handshake, Demo: OfferDemo, wide: true },
];

function HighlightTile({ highlight }: { highlight: Highlight }) {
  const { t } = useTranslation('landing');
  const { ref, inView } = useInView<HTMLLIElement>(0.4);
  const reducedMotion = usePrefersReducedMotion();
  const { Demo, icon: Icon, id } = highlight;
  return (
    <li
      ref={ref}
      className={cn(
        'flex flex-col overflow-hidden rounded-[2rem] border bg-card shadow-sm',
        highlight.wide && 'lg:col-span-2'
      )}
    >
      <div
        aria-hidden="true"
        className="flex min-h-60 flex-1 items-center justify-center bg-gradient-to-br from-primary/10 via-muted/40 to-transparent p-5 sm:min-h-64"
      >
        <Demo running={inView && !reducedMotion} />
      </div>
      <div className="space-y-1.5 p-6">
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Icon className="size-4" />
          </span>
          {t(`features.highlights.${id}.title`)}
        </h3>
        <p className="text-pretty text-muted-foreground">{t(`features.highlights.${id}.text`)}</p>
      </div>
    </li>
  );
}

/** The highlight tiles: wide and narrow ones in turn, a bento grid on large screens. */
export function FeatureHighlights() {
  return (
    <ul className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-3">
      {HIGHLIGHTS.map((highlight) => (
        <HighlightTile key={highlight.id} highlight={highlight} />
      ))}
    </ul>
  );
}
