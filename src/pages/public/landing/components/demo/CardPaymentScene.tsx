import { Banknote, CheckCircle2, CreditCard, Nfc } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn, formatPrice } from '../../../../../lib/utils';
import { AppBar, BikePhoto, PhoneFrame } from './Illustrations';

import { MarketItem } from '../../../../../components/illustrations/MarketScene';

const TOTAL = 53;

/**
 * A card payment at the cash desk, one 9s cycle (classes `landing-card-*` in landing.css):
 * the phone shows the cart with "card" chosen, the helper taps "charge by card", the amount
 * travels to the card terminal, a card is held to it, both say paid. Decorative
 * (aria-hidden); the base styles show the paid end state, e.g. with reduced motion.
 */
export function CardPaymentScene({ className }: { className?: string }) {
  const { t } = useTranslation('landing');
  const amount = `${formatPrice(TOTAL)} €`;

  return (
    <div aria-hidden="true" className={cn('relative mx-auto w-full max-w-md', className)}>
      <div className="absolute inset-x-2 bottom-2 top-10 -z-10 rounded-[2.5rem] bg-primary/[0.07] dark:bg-primary/10" />

      <div className="flex items-center">
        {/* The cash desk on the helper's phone */}
        <PhoneFrame className="aspect-[71.6/136] w-[44%] max-w-[9.75rem] shrink-0">
          <AppBar title={t('demo.checkout')} />
          <div className="flex flex-1 flex-col gap-1.5 p-2 pb-3">
            <CartLine
              thumb={
                <MarketItem
                  item="clothing"
                  className="size-7 shrink-0 rounded-md bg-rose-50 p-0.5"
                />
              }
              title={t('tour.clothing.item')}
              price={8}
            />
            <CartLine
              thumb={
                <div className="h-7 w-7 shrink-0 overflow-hidden rounded-md">
                  <BikePhoto className="h-full px-0.5 pb-1" />
                </div>
              }
              title={t('demo.bike')}
              price={45}
            />
            <div className="flex items-baseline justify-between px-1 pt-0.5">
              <span className="text-[0.55rem] text-muted-foreground">{t('demo.total')}</span>
              <span className="text-sm font-extrabold tabular-nums">{amount}</span>
            </div>

            {/* Cash or card, card chosen */}
            <div className="flex rounded-full border bg-muted/60 p-0.5 text-[0.55rem] font-semibold">
              <span className="flex flex-1 items-center justify-center gap-1 rounded-full py-0.5 text-muted-foreground">
                <Banknote className="h-2.5 w-2.5 shrink-0" />
                {t('cardPayment.demo.cash')}
              </span>
              <span className="flex flex-1 items-center justify-center gap-1 rounded-full bg-background py-0.5 shadow-sm">
                <CreditCard className="h-2.5 w-2.5 shrink-0" />
                {t('cardPayment.demo.card')}
              </span>
            </div>

            {/* The button: charge, then waiting for the card, then sold */}
            <div className="relative mt-auto">
              <div className="landing-card-tap rounded-lg bg-primary px-1 py-1.5 text-center text-[0.6rem] font-bold text-primary-foreground">
                {t('cardPayment.demo.charge')}
              </div>
              <div className="landing-card-wait absolute inset-0 flex items-center justify-center gap-1 rounded-lg border bg-card px-1 text-[0.6rem] font-semibold text-muted-foreground">
                <Nfc className="h-3 w-3 shrink-0 text-primary" />
                <span className="truncate">{t('cardPayment.demo.waiting')}</span>
              </div>
              <div className="landing-card-done absolute inset-0 flex items-center justify-center gap-1 rounded-lg bg-success px-1 text-[0.6rem] font-bold text-white">
                <CheckCircle2 className="h-3 w-3 shrink-0" />
                <span className="truncate">{t('cardPayment.demo.sold')}</span>
              </div>
            </div>
          </div>
        </PhoneFrame>

        {/* The way of the amount from the phone to the terminal */}
        <div className="relative h-8 min-w-0 flex-1">
          <span className="absolute inset-x-2 top-1/2 border-t-2 border-dashed border-primary/30" />
          <span className="landing-card-send absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-primary px-1.5 py-0.5 text-[0.55rem] font-bold tabular-nums text-primary-foreground shadow-md sm:text-[0.65rem]">
            {amount}
          </span>
        </div>

        <CardTerminal amount={amount} />
      </div>
    </div>
  );
}

function CartLine({ thumb, title, price }: { thumb: ReactNode; title: string; price: number }) {
  return (
    <div className="flex items-center gap-1.5 rounded-lg border bg-card p-1">
      {thumb}
      <div className="min-w-0">
        <p className="truncate text-[0.5rem] text-muted-foreground">{title}</p>
        <p className="text-[0.65rem] font-bold tabular-nums">{formatPrice(price)} €</p>
      </div>
    </div>
  );
}

/**
 * A card terminal of no particular brand, with a bank card held to it. The screen is ready,
 * then shows the amount, then paid.
 */
function CardTerminal({ amount }: { amount: string }) {
  const { t } = useTranslation('landing');
  return (
    <div className="relative w-[33%] max-w-[8rem] shrink-0 pb-6 pt-2">
      <div className="relative flex aspect-[5/8] flex-col rounded-[1.4rem] bg-zinc-900 p-[6px] shadow-2xl ring-1 ring-black/20 dark:bg-zinc-700 dark:ring-white/10">
        <div className="relative h-[62%] overflow-hidden rounded-[1rem] bg-background text-foreground">
          {/* Ready */}
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-1.5 text-center">
            <Nfc className="h-5 w-5 shrink-0 text-muted-foreground" />
            <span className="text-[0.55rem] font-semibold text-muted-foreground">
              {t('cardPayment.demo.ready')}
            </span>
          </div>
          {/* The amount from the phone */}
          <div className="landing-card-amount absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-background p-1.5 text-center">
            <span className="text-sm font-extrabold tabular-nums sm:text-base">{amount}</span>
            <span className="text-[0.5rem] leading-tight text-muted-foreground">
              {t('cardPayment.demo.present')}
            </span>
            <span className="landing-card-waves mt-0.5 text-primary">
              <Nfc className="h-4 w-4 shrink-0" />
            </span>
          </div>
          {/* Paid */}
          <div className="landing-card-paid absolute inset-0 flex flex-col items-center justify-center gap-1 bg-success p-1.5 text-center text-white">
            <CheckCircle2 className="h-6 w-6 shrink-0" />
            <span className="text-[0.6rem] font-bold">{t('cardPayment.demo.paid')}</span>
          </div>
        </div>
        {/* Below the screen: where the card goes */}
        <div className="flex flex-1 items-center justify-center text-zinc-500">
          <Nfc className="h-5 w-5 shrink-0" />
        </div>
      </div>

      {/* The buyer's card, held over the terminal */}
      <div className="landing-card-card absolute -right-4 bottom-0 w-[80%] rotate-[-10deg] sm:-right-6">
        {/* Like a real card: the chip on the left at half height, the contactless mark
            beside it, the number below */}
        <div className="relative aspect-[85.6/54] rounded-md bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-800 shadow-lg ring-1 ring-black/10">
          <span className="absolute left-[9%] top-[32%] h-[26%] w-[17%] rounded-[3px] bg-gradient-to-br from-amber-200 to-amber-400" />
          <Nfc className="absolute left-[30%] top-[34%] h-[22%] w-auto text-white/80" />
          <span className="absolute bottom-[16%] left-[9%] right-[30%] h-[7%] rounded-full bg-white/50" />
        </div>
      </div>
    </div>
  );
}
