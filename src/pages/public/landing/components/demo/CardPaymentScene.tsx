import { Monitor, Check, ChevronLeft, ChevronRight, Nfc, RotateCcw, Wifi } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn, formatPrice } from '../../../../../lib/utils';
import {
  PaymentMethodToggle,
  StepHeading,
  StepNumber,
} from '../../../../../components/events/CheckoutControls';
import { Button } from '../../../../../components/ui/button';
import { Checkbox } from '../../../../../components/ui/checkbox';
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
  const { t: checkout } = useTranslation('organizer');
  const [received, setReceived] = useState(false);
  const [method, setMethod] = useState<'cash' | 'card'>('card');
  const [phase, setPhase] = useState<Phase>('cart');
  const card = method === 'card';
  const steps: readonly Phase[] = card ? phases : ['cart', 'paid'];
  const index = steps.indexOf(phase);
  const amount = `${formatPrice(total)}\u00a0€`;
  const paid = phase === 'paid';
  function go(step: Phase) {
    setReceived(false);
    setPhase(step);
  }
  const next = () => go(steps[(index + 1) % steps.length]);
  const action = paid
    ? t('features.reset')
    : !card
      ? checkout('checkout.complete')
      : phase === 'reader'
        ? t('features.highlights.payment.tap')
        : checkout('checkout.sumup.charge');
  return (
    <div
      role="group"
      aria-label={t('cardPayment.title')}
      className="payment-demo mx-auto w-full max-w-[26rem] min-w-0"
    >
      {card && (
        <button
          type="button"
          className="payment-stage"
          aria-label={t('cardPayment.demo.device', { action })}
          onClick={next}
        >
          <Terminal amount={amount} phase={phase} />
        </button>
      )}
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 text-card-foreground shadow-lg sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StepHeading step={2} active={!card && !received && !paid}>
            {checkout('checkout.steps.money')}
          </StepHeading>
          <PaymentMethodToggle
            value={method}
            onChange={(value) => {
              if (value !== method) {
                setMethod(value);
                go('cart');
              }
            }}
            disabled={false}
          />
        </div>
        <div className="flex items-baseline justify-between gap-1">
          <span>{checkout('checkout.sum', { count: 3 })}</span>
          <span className="font-display text-2xl font-extrabold tabular-nums">{amount}</span>
        </div>
        <div aria-live="polite">
          {paid ? (
            <div className="landing-fade-up flex items-center gap-2 rounded-lg bg-success-soft px-3 py-2 text-sm font-bold text-success-soft-foreground">
              <Check className="size-4" />
              {card ? t('features.highlights.payment.paid') : t('cardPayment.demo.cashPaid')}
            </div>
          ) : card ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <Monitor className="size-4 shrink-0 text-muted-foreground" />
              <span className="font-medium">
                {phase === 'reader'
                  ? t('features.highlights.payment.reader')
                  : t('cardPayment.demo.reader')}
              </span>
              {phase === 'cart' && (
                <span className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="size-2 rounded-full bg-success" />
                  {t('cardPayment.demo.online')}
                </span>
              )}
            </div>
          ) : (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 font-semibold">
              <Checkbox checked={received} onCheckedChange={(v) => setReceived(v === true)} />
              {checkout('checkout.received', { total: formatPrice(total) })}
            </label>
          )}
        </div>
        <Button
          type="button"
          size="lg"
          className="h-auto min-h-12 whitespace-normal text-base"
          disabled={!card && !received && !paid}
          onClick={next}
        >
          {paid ? (
            <RotateCcw className="size-4" />
          ) : phase === 'reader' ? (
            <Nfc className="size-4" />
          ) : (
            <StepNumber step={3} active={card || received} onPrimary />
          )}
          {action}
        </Button>
      </div>
      {card && (
        <div className="mt-2 flex items-center justify-between">
          <button
            type="button"
            className="tour-control"
            aria-label={t('process.previous')}
            onClick={() => go(steps[(index + steps.length - 1) % steps.length])}
          >
            <ChevronLeft />
          </button>
          <div className="flex gap-2">
            {steps.map((step, i) => (
              <button
                type="button"
                key={step}
                onClick={() => go(step)}
                aria-label={t('process.stepLabel', {
                  number: i + 1,
                  title: t(`features.highlights.payment.${step}`),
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
      )}
    </div>
  );
}
