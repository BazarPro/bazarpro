import {
  Banknote,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Nfc,
  RotateCcw,
  Wifi,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn, formatPrice } from '../../../../../lib/utils';
import { MarketItem } from '../../../../../components/illustrations/MarketScene';
import './payment.css';

const total = 23;
const phases = ['cart', 'reader', 'paid'] as const;
type Phase = (typeof phases)[number];

function Terminal({ phase, amount }: { phase: Phase; amount: string }) {
  const { t } = useTranslation('landing');
  return (
    <div className="payment-art" data-stage={phase} aria-hidden="true">
      <div className="payment-reader">
        <div className="flex items-center justify-between px-2 py-1 text-[10px] font-bold text-white">
          <span>SumUp Solo</span>
          <Wifi className="size-3" />
        </div>
        <div className="payment-display" key={phase}>
          {phase === 'paid' ? (
            <>
              <span className="payment-check">
                <Check strokeWidth={3} className="size-6" />
              </span>
              <strong>{t('cardPayment.demo.paid')}</strong>
            </>
          ) : (
            <>
              <span className="text-lg font-extrabold tracking-tight">
                {phase === 'cart' ? t('cardPayment.demo.ready') : amount}
              </span>
              <Nfc className="size-6 text-blue-600" />
            </>
          )}
        </div>
        <div className="mx-auto mt-2 h-1 w-12 rounded-full bg-slate-950 ring-1 ring-white/15" />
      </div>
      <div className="payment-plastic">
        <div className="flex items-center gap-2">
          <span className="payment-chip" />
          <Nfc className="size-4" />
        </div>
        <div className="mt-auto flex items-center justify-between">
          <span className="text-xs tracking-widest">•••• 0428</span>
          <span className="size-4 rounded-full bg-amber-300 shadow-[-9px_0_0_#ff795e]" />
        </div>
      </div>
    </div>
  );
}

/** Local walkthrough only. The real checkout and reader are never contacted. */
export function CardPaymentScene() {
  const { t } = useTranslation('landing');
  const [method, setMethod] = useState<'cash' | 'card'>('card');
  const [phase, setPhase] = useState<Phase>('cart');
  const card = method === 'card';
  const steps: readonly Phase[] = card ? phases : ['cart', 'paid'];
  const index = steps.indexOf(phase);
  const amount = `${formatPrice(total)}\u00a0€`;
  const next = () => setPhase(steps[(index + 1) % steps.length]);
  const status =
    phase === 'cart'
      ? t('features.highlights.payment.cart')
      : phase === 'reader'
        ? t('features.highlights.payment.reader')
        : card
          ? t('features.highlights.payment.paid')
          : t('cardPayment.demo.cashPaid');
  const action =
    phase === 'paid'
      ? t('features.reset')
      : !card
        ? t('cardPayment.demo.takeCash')
        : phase === 'reader'
          ? t('features.highlights.payment.tap')
          : t('features.highlights.payment.send');
  return (
    <div
      role="group"
      aria-label={t('cardPayment.title')}
      className="payment-demo mx-auto w-full max-w-[25rem] overflow-hidden rounded-[1.75rem] border bg-card text-card-foreground shadow-sm"
    >
      <div className="flex items-center justify-center gap-1 px-3 pt-4">
        {(['cash', 'card'] as const).map((option) => {
          const Icon = option === 'card' ? CreditCard : Banknote;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={option === method}
              onClick={() => {
                if (option !== method) {
                  setMethod(option);
                  setPhase('cart');
                }
              }}
              className="flex cursor-pointer items-center gap-2 rounded-full px-5 py-2 text-sm font-bold text-muted-foreground transition-colors hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
            >
              <Icon className="size-4" />
              {t(`cardPayment.demo.${option}`)}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="payment-stage"
        aria-label={t('cardPayment.demo.device', { action })}
        onClick={next}
      >
        {card ? (
          <Terminal amount={amount} phase={phase} />
        ) : (
          <div key={phase} className="landing-fade-up flex items-center justify-center">
            {phase === 'paid' ? (
              <span className="payment-check">
                <Check />
              </span>
            ) : (
              <Banknote className="size-24 -rotate-12 text-emerald-600" strokeWidth={1.4} />
            )}
          </div>
        )}
      </button>
      <div className="px-4 pb-4 sm:px-5">
        <div
          className="flex items-center justify-between gap-2 border-t py-3"
          aria-live="polite"
          aria-atomic="true"
        >
          <div className="flex min-w-0 items-center gap-2">
            {phase === 'cart' && (
              <div className="hidden shrink-0 -space-x-2 min-[450px]:flex" aria-hidden="true">
                {(['kids', 'clothing', 'helmet'] as const).map((item) => (
                  <MarketItem
                    key={item}
                    item={item}
                    className="size-7 rounded-full border bg-muted p-0.5"
                  />
                ))}
              </div>
            )}
            <span className="text-sm font-semibold">{status}</span>
          </div>
          <span className="whitespace-nowrap text-xl font-extrabold tabular-nums">{amount}</span>
        </div>
        <button
          type="button"
          className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-2 py-2 text-sm font-bold text-primary-foreground hover:bg-primary/90 motion-safe:transition-transform motion-safe:active:scale-[.97]"
          onClick={next}
        >
          {phase === 'paid' ? (
            <RotateCcw className="size-4" />
          ) : phase === 'reader' ? (
            <Nfc className="size-4" />
          ) : null}
          {action}
        </button>
        <div className="mt-2 flex items-center justify-between">
          <button
            type="button"
            className="tour-control"
            aria-label={t('process.previous')}
            onClick={() => setPhase(steps[(index + steps.length - 1) % steps.length])}
          >
            <ChevronLeft />
          </button>
          <div className="flex gap-2">
            {steps.map((step, i) => (
              <button
                type="button"
                key={step}
                onClick={() => setPhase(step)}
                aria-label={t('process.stepLabel', {
                  number: i + 1,
                  title:
                    !card && step === 'paid'
                      ? t('cardPayment.demo.cashPaid')
                      : t(`features.highlights.payment.${step}`),
                })}
                aria-current={phase === step ? 'step' : undefined}
                className={cn(
                  'grid size-9 cursor-pointer place-items-center rounded-full text-sm font-bold',
                  phase === step
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:bg-muted'
                )}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="tour-control"
            aria-label={t('process.next')}
            onClick={next}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
    </div>
  );
}
