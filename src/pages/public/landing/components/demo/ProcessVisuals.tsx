import { Banknote, Check, MapPin, PackageOpen, Printer, ScanLine } from 'lucide-react';
import { QrCode } from '../../../../../components/ui/QrCode';
import type { CSSProperties, ReactNode } from 'react';
import { cn, formatPrice } from '../../../../../lib/utils';
import { AppBar, BikePhoto, BikeWithTag, HangTag, PhoneFrame } from './Illustrations';
import { useTranslation } from 'react-i18next';

/*
 * Scenes for "So funktioniert der Verkauf": one old bike from photo to pickup.
 * They are remounted when their step becomes active, so the one-shot animations
 * replay. Decorative; the step texts describe what happens. Status names match
 * the app, so they come from the records namespace.
 */

function delay(ms: number): CSSProperties {
  return { animationDelay: `${ms}ms` };
}

/** Texts shared by the scenes. */
function useScene() {
  const { t } = useTranslation(['landing', 'records', 'account']);
  const item = {
    title: t('landing:demo.bike'),
    price: `${formatPrice(45)} €`,
  };
  return { t, item };
}

type Tone = 'primary' | 'success' | 'muted';

function StatusChip({
  tone,
  children,
  className,
  style,
}: {
  tone: Tone;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const tones: Record<Tone, string> = {
    primary: 'bg-primary/15 text-primary',
    success: 'bg-success-soft text-success-soft-foreground',
    muted: 'bg-muted text-muted-foreground',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.65rem] font-semibold [&>svg]:shrink-0',
        tones[tone],
        className
      )}
      style={style}
    >
      {children}
    </span>
  );
}

/** Same phone width in all scenes (iPhone proportions come from PhoneFrame). */
// Wider on phones, where the scene has the whole width; the screen is shorter there
const PHONE = 'w-[47%] max-w-44 shrink-0 sm:w-40 sm:max-w-none';

export function PhotoScene() {
  const { t, item } = useScene();
  return (
    <div className="flex w-full max-w-md items-center gap-3 sm:gap-4">
      <PhoneFrame short className={PHONE} screenClassName="bg-zinc-900 text-white">
        <div className="relative flex-1">
          <BikePhoto className="h-full pt-12" />
          {[
            'left-3 top-6 border-l-2 border-t-2',
            'right-3 top-6 border-r-2 border-t-2',
            'bottom-3 left-3 border-b-2 border-l-2',
            'bottom-3 right-3 border-b-2 border-r-2',
          ].map((corner) => (
            <span key={corner} className={`absolute h-4 w-4 border-white ${corner}`} />
          ))}
          <span
            className="landing-flash pointer-events-none absolute inset-0 bg-white"
            style={delay(700)}
          />
        </div>
        <div className="flex justify-center py-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-white/80">
            <span className="h-6 w-6 rounded-full bg-white" />
          </span>
        </div>
      </PhoneFrame>

      <div
        className="landing-fade-up min-w-0 flex-1 space-y-2.5 rounded-2xl border bg-card p-3 shadow-xl"
        style={delay(1200)}
      >
        <div className="overflow-hidden rounded-xl">
          <BikePhoto className="px-5 pt-3" />
        </div>
        <div>
          <p className="text-sm font-bold leading-tight">{item.title}</p>
          <p className="text-lg font-extrabold tabular-nums">{item.price}</p>
          <p className="text-xs text-muted-foreground">{t('landing:scenes.condition')}</p>
        </div>
        <StatusChip tone="muted" className="landing-pop" style={delay(2000)}>
          <Check className="h-3 w-3" /> {t('records:status.announced.title')}
        </StatusChip>
      </div>
    </div>
  );
}

export function TagScene() {
  const { t, item } = useScene();
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-4">
      <div className="flex w-full items-center gap-3 rounded-2xl border bg-card p-3 shadow-lg">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
          <Printer className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-sm font-semibold">{t('landing:scenes.printLabels')}</p>
          <div className="h-1.5 rounded-full bg-muted">
            <div className="landing-grow-x h-full rounded-full bg-tag" />
          </div>
        </div>
      </div>
      <BikeWithTag
        // Room below: the label hangs from the handlebar past the wheels
        className="mb-16 w-[90%] sm:mb-28"
        tag={
          <div className="landing-attach origin-top" style={delay(900)}>
            <HangTag className="w-24 sm:w-28" title={item.title} price={45} />
          </div>
        }
      />
    </div>
  );
}

export function CheckInScene() {
  const { t, item } = useScene();
  return (
    <div className="flex w-full max-w-md items-center gap-2 sm:gap-3">
      <div className="min-w-0 flex-1">
        <BikeWithTag
          tag={
            <HangTag
              title={item.title}
              price={45}
              overlay={
                <span
                  className="landing-scan-loop pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-tag shadow-[0_0_8px_2px_color-mix(in_oklab,var(--tag)_80%,transparent)]"
                  style={{ ['--landing-scan-distance' as string]: 'calc(4.5rem * 0.627)' }}
                />
              }
            />
          }
        />
      </div>
      <PhoneFrame short className="w-[48%] max-w-44 shrink-0 sm:w-36">
        <AppBar title={t('landing:process.steps.checkIn.title')} />
        <div className="space-y-2 p-2">
          <div className="overflow-hidden rounded-lg">
            <BikePhoto className="px-3 pt-2" />
          </div>
          <p className="truncate text-[0.6rem] font-semibold">{item.title}</p>
          <p className="text-[0.55rem] text-muted-foreground">
            {t('landing:scenes.seller', { number: 12 })}
          </p>
          <div className="flex flex-col items-start gap-1">
            <StatusChip tone="muted" className="landing-strike" style={delay(1100)}>
              {t('records:status.announced.title')}
            </StatusChip>
            <StatusChip tone="primary" className="landing-pop" style={delay(1300)}>
              <Check className="h-3 w-3" /> {t('records:status.available.title')}
            </StatusChip>
          </div>
        </div>
      </PhoneFrame>
    </div>
  );
}

export function SellScene() {
  const { t, item } = useScene();
  return (
    <div className="relative flex w-full max-w-md items-start justify-center gap-3 pb-14 sm:gap-4">
      <div className="w-[48%] space-y-2 sm:w-40">
        <p className="text-center text-xs font-semibold text-muted-foreground">
          {t('landing:scenes.visitorScans')}
        </p>
        <PhoneFrame short className="w-full">
          <AppBar title={t('landing:scenes.product')} />
          <div className="space-y-1.5 p-2 pb-3">
            <div className="landing-fade-up overflow-hidden rounded-lg" style={delay(300)}>
              <BikePhoto className="px-4 pt-2" />
            </div>
            <div className="landing-fade-up space-y-1" style={delay(600)}>
              <p className="text-[0.65rem] font-bold leading-tight">{item.title}</p>
              <p className="text-base font-extrabold tabular-nums">{item.price}</p>
              <p className="flex items-center gap-1 text-[0.6rem] text-muted-foreground">
                <MapPin className="h-3 w-3 shrink-0" /> {t('landing:scenes.location')}
              </p>
            </div>
          </div>
        </PhoneFrame>
      </div>
      <div className="w-[48%] space-y-2 sm:w-40">
        <p className="text-center text-xs font-semibold text-muted-foreground">
          {t('landing:scenes.checkoutScans')}
        </p>
        <div className="landing-fade-up" style={delay(1100)}>
          <PhoneFrame short className="w-full">
            <AppBar title={t('landing:demo.checkout')} />
            <div className="space-y-2 p-2 pb-3">
              <div className="rounded-lg border bg-card p-1.5">
                <p className="truncate text-[0.6rem] text-muted-foreground">{item.title}</p>
                <p className="text-sm font-bold tabular-nums">{item.price}</p>
              </div>
              <div
                className="landing-tap rounded-lg bg-primary py-1.5 text-center text-[0.65rem] font-bold text-primary-foreground"
                style={delay(1900)}
              >
                {t('landing:demo.sell')}
              </div>
              <p
                className="landing-fade-up flex items-center gap-1 text-[0.6rem] text-success-soft-foreground"
                style={delay(2300)}
              >
                <Check className="h-3 w-3 shrink-0" /> {t('landing:scenes.booked')}
              </p>
            </div>
          </PhoneFrame>
        </div>
      </div>
      {/* At the same moment on the seller's phone at home */}
      <div
        className="landing-fade-up absolute inset-x-2 bottom-0 flex items-center gap-2.5 rounded-2xl border bg-card/95 p-2.5 shadow-xl backdrop-blur sm:inset-x-6"
        style={delay(2900)}
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-success-soft text-success-soft-foreground">
          <Check className="size-4" />
        </span>
        <span className="min-w-0 text-xs leading-snug">
          <span className="block font-semibold">{t('landing:scenes.soldPush')}</span>
          <span className="block text-muted-foreground">
            {item.title} · {item.price}
          </span>
        </span>
      </div>
    </div>
  );
}

/** The bike's money, line by line: 45 € sold, 10 % commission, 40,50 € for the seller */
const BIKE_PRICE = 45;
const COMMISSION = 0.1;
const BIKE_PAYOUT = BIKE_PRICE * (1 - COMMISSION);

export function SettlementScene() {
  const { t, item } = useScene();
  const others: [number, number][] = [
    [7, 88.2],
    [31, 23.4],
  ];
  return (
    <div className="w-full max-w-sm space-y-3">
      <div className="rounded-3xl border bg-card p-5 shadow-xl">
        <div className="mb-3">
          <p className="text-xs text-muted-foreground">{t('landing:scenes.settlement')}</p>
          <p className="font-semibold">{t('landing:scenes.seller', { number: 12 })}</p>
        </div>
        <dl className="space-y-2 text-sm">
          <div className="landing-fade-up flex justify-between gap-2" style={delay(200)}>
            <dt className="min-w-0 truncate">{item.title}</dt>
            <dd className="tabular-nums">{item.price}</dd>
          </div>
          <div
            className="landing-fade-up flex justify-between gap-2 text-muted-foreground"
            style={delay(700)}
          >
            <dt>{t('landing:scenes.commission', { percent: COMMISSION * 100 })}</dt>
            <dd className="tabular-nums">−{formatPrice(BIKE_PRICE * COMMISSION)} €</dd>
          </div>
          <div
            className="landing-fade-up flex items-baseline justify-between gap-2 border-t pt-2"
            style={delay(1200)}
          >
            <dt className="font-semibold">{t('landing:scenes.payout')}</dt>
            <dd
              className="landing-pop text-2xl font-extrabold tabular-nums text-success-soft-foreground"
              style={delay(1300)}
            >
              {formatPrice(BIKE_PAYOUT)} €
            </dd>
          </div>
        </dl>
      </div>
      {/* Everyone else is settled just the same, at the same moment */}
      {others.map(([number, payout], index) => (
        <div
          key={number}
          className="landing-fade-up flex items-center justify-between gap-2 rounded-2xl border bg-card/70 px-4 py-2 text-sm"
          style={delay(1700 + index * 200)}
        >
          <span className="text-muted-foreground">{t('landing:scenes.seller', { number })}</span>
          <span className="flex items-center gap-1.5 font-semibold tabular-nums">
            {formatPrice(payout)} €
            <Check className="h-3.5 w-3.5 text-success-soft-foreground" />
          </span>
        </div>
      ))}
    </div>
  );
}

export function PickupScene() {
  const { t } = useScene();
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-4 min-[420px]:flex-row min-[420px]:gap-3 sm:gap-4">
      <PhoneFrame short className={PHONE}>
        <AppBar title={t('landing:scenes.mySettlement')} />
        <div className="space-y-2 p-2.5 pb-3">
          <div className="landing-fade-up rounded-lg border bg-card p-2" style={delay(200)}>
            <p className="text-[0.6rem] text-muted-foreground">{t('landing:scenes.payout')}</p>
            <p className="text-base font-extrabold tabular-nums">{formatPrice(BIKE_PAYOUT)} €</p>
            {/* The thread from the settlement: the bike's price less the commission */}
            <p className="text-[0.5rem] text-muted-foreground tabular-nums">
              {t('landing:scenes.payoutLine', {
                price: `${formatPrice(BIKE_PRICE)} €`,
                commission: `${formatPrice(BIKE_PRICE * COMMISSION)} €`,
              })}
            </p>
          </div>
          <div
            className="landing-fade-up flex flex-col items-center gap-1 rounded-lg bg-white p-2 text-zinc-900"
            style={delay(800)}
          >
            <QrCode value="https://bazarpro.de" className="h-[52px] w-[52px]" />
            <p className="text-[0.55rem] font-semibold">{t('account:digitalId.title')}</p>
          </div>
        </div>
      </PhoneFrame>
      <div className="w-full min-w-0 flex-1 space-y-3">
        <div
          className="landing-fade-up flex items-center gap-2 rounded-2xl border bg-card p-2.5 shadow-lg sm:gap-3 sm:p-3"
          style={delay(1300)}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl sm:h-10 sm:w-10 bg-success-soft text-success-soft-foreground">
            <Banknote className="h-5 w-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold">{t('landing:scenes.collectMoney')}</p>
            <StatusChip tone="success" className="landing-pop" style={delay(1700)}>
              <Check className="h-3 w-3" /> {t('records:payout.paid.title')}
            </StatusChip>
          </div>
        </div>
        <div
          className="landing-fade-up flex items-center gap-2 rounded-2xl border bg-card p-2.5 shadow-lg sm:gap-3 sm:p-3"
          style={delay(1900)}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl sm:h-10 sm:w-10 bg-primary/15 text-primary">
            <PackageOpen className="h-5 w-5" />
          </span>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold">{t('landing:scenes.collectItems')}</p>
            <StatusChip tone="muted" className="landing-pop" style={delay(2300)}>
              <Check className="h-3 w-3" /> {t('landing:scenes.nothingLeft')}
            </StatusChip>
          </div>
        </div>
        <p
          className="landing-fade-up flex items-start gap-1.5 text-xs text-muted-foreground"
          style={delay(2600)}
        >
          <ScanLine className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {t('landing:scenes.scanHint')}
        </p>
      </div>
    </div>
  );
}
