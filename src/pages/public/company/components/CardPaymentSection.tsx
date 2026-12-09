import { Banknote, Calculator, CreditCard, Monitor, Wifi, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn, formatPrice } from '../../../../lib/utils';
import { SectionHeading } from './MarketingHero';

const STEPS: { icon: LucideIcon; id: 'terminal' | 'sumup' | 'settlement' }[] = [
  { icon: CreditCard, id: 'terminal' },
  { icon: Wifi, id: 'sumup' },
  { icon: Calculator, id: 'settlement' },
];

/** Id of the section, for links to it, e.g. from the start page */
export const CARD_PAYMENT_ANCHOR = 'card-payment';

/** The total of the example cart */
const EXAMPLE_TOTAL = 23;

/**
 * How card payments work at the cash desk: the desk as it looks with "card" chosen, and
 * the three ways it fits in, from any terminal to SumUp and the settlement.
 */
export function CardPaymentSection() {
  const { t } = useTranslation(['company', 'organizer']);

  return (
    <section id={CARD_PAYMENT_ANCHOR} className="scroll-mt-20 pb-20 sm:pb-24">
      <div className="container mx-auto max-w-5xl px-4">
        <SectionHeading
          eyebrow={t('featuresPage.cardPayment.eyebrow')}
          title={t('featuresPage.cardPayment.title')}
        >
          {t('featuresPage.cardPayment.text')}
        </SectionHeading>
        <div className="grid items-center gap-8 md:grid-cols-2 md:gap-12">
          <DeskExample />
          <div className="space-y-6">
            {STEPS.map(({ icon: Icon, id }) => (
              <div key={id} className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="mb-1 font-semibold">
                    {t(`featuresPage.cardPayment.steps.${id}.title`)}
                  </h3>
                  <p className="text-pretty text-sm text-muted-foreground">
                    {t(`featuresPage.cardPayment.steps.${id}.text`)}
                  </p>
                </div>
              </div>
            ))}
            <p className="text-pretty text-sm text-muted-foreground">
              {t('featuresPage.cardPayment.fees')}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Step 2 of the cash desk with "card" chosen, drawn like the real one; only a picture. */
function DeskExample() {
  const { t } = useTranslation(['company', 'organizer']);
  return (
    <div
      role="img"
      aria-label={t('featuresPage.cardPayment.example')}
      className="mx-auto w-full max-w-sm space-y-3 rounded-xl border bg-card p-4 shadow-md"
    >
      <div aria-hidden="true" className="contents">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="flex items-center gap-2.5 text-base font-bold">
            <span className="flex size-7 items-center justify-center rounded-full border-2 border-input font-display text-sm font-extrabold text-muted-foreground">
              2
            </span>
            {t('organizer:checkout.steps.money')}
          </span>
          <span className="inline-flex h-9 items-center rounded-full border bg-muted/60 p-0.5">
            {(['cash', 'card'] as const).map((method) => {
              const Icon = method === 'cash' ? Banknote : CreditCard;
              return (
                <span
                  key={method}
                  className={cn(
                    'flex h-full items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-muted-foreground',
                    method === 'card' && 'bg-background text-foreground shadow-sm'
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {t(`organizer:checkout.${method}`)}
                </span>
              );
            })}
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span>{t('featuresPage.cardPayment.exampleSum')}</span>
          <span className="font-display text-2xl font-extrabold tabular-nums">
            {formatPrice(EXAMPLE_TOTAL)} €
          </span>
        </div>
        <div className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
          <Monitor className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate font-medium">
            {t('featuresPage.cardPayment.exampleReader')}
          </span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-2 rounded-full bg-success" />
            {t('featuresPage.cardPayment.exampleOnline')}
          </span>
        </div>
        <div className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-primary px-4 text-base font-medium text-primary-foreground">
          <span className="flex size-7 items-center justify-center rounded-full bg-tag font-display text-sm font-extrabold text-tag-foreground ring-2 ring-foreground ring-offset-1 ring-offset-transparent">
            3
          </span>
          {t('organizer:checkout.sumup.charge')}
        </div>
      </div>
    </div>
  );
}
