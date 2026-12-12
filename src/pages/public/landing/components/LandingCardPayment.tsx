import { ArrowRight, Calculator, CreditCard, Smartphone, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../../components/ui/button';
import { MarketingLink } from '../../../../components/marketing/MarketingLink';
import { useMarketing } from '../../../../components/marketing/marketingEnv';
import { CARD_PAYMENT_ANCHOR } from '../../company/components/CardPaymentSection';
import { CardPaymentScene } from './demo/CardPaymentScene';

const POINTS: { icon: LucideIcon; id: 'sumup' | 'terminal' | 'settlement' }[] = [
  { icon: Smartphone, id: 'sumup' },
  { icon: CreditCard, id: 'terminal' },
  { icon: Calculator, id: 'settlement' },
];

/** Card payment at the cash desk in short, with the phone sending the amount to a terminal. */
export function LandingCardPayment() {
  const { t } = useTranslation('landing');
  const { page } = useMarketing();
  return (
    <section className="marketing-reveal pb-14 sm:pb-20">
      <div className="container mx-auto max-w-6xl px-4">
        <div className="grid grid-cols-1 items-center gap-10 overflow-hidden rounded-[2rem] border bg-gradient-to-bl from-primary/10 via-card to-card p-6 sm:p-10 lg:grid-cols-2 lg:gap-14">
          <CardPaymentScene />
          <div className="space-y-4">
            <p className="text-sm font-semibold uppercase tracking-wider text-primary">
              {t('cardPayment.eyebrow')}
            </p>
            <h2 className="text-balance text-3xl font-bold tracking-tight sm:text-4xl">
              {t('cardPayment.title')}
            </h2>
            <p className="text-pretty text-lg text-muted-foreground">{t('cardPayment.text')}</p>
            <ul className="space-y-3 pt-1">
              {POINTS.map(({ icon: Icon, id }) => (
                <li key={id} className="flex gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="text-pretty pt-1 text-sm text-muted-foreground">
                    {t(`cardPayment.points.${id}`)}
                  </span>
                </li>
              ))}
            </ul>
            <Button asChild size="lg" className="group h-auto min-h-11 whitespace-normal">
              <MarketingLink to={`${page('/features')}#${CARD_PAYMENT_ANCHOR}`}>
                {t('cardPayment.cta')}
                <ArrowRight className="transition-transform group-hover:translate-x-1" />
              </MarketingLink>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
