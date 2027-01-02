import { leadText, sectionTitle } from '@app/components/marketing/headings';
import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@app/components/ui/button';
import { blueButton } from '../../../lib/siteButton';
import { MarketingLink } from '@app/components/marketing/MarketingLink';
import { useMarketing } from '@app/components/marketing/marketingEnv';
import { CARD_PAYMENT_ANCHOR } from '../../company/components/CardPaymentSection';
import { CardPaymentScene } from './demo/CardPaymentScene';

/** Card payment at the cash desk in short, with the phone sending the amount to a terminal. */
export function LandingCardPayment({ payment = <CardPaymentScene /> }: { payment?: ReactNode }) {
  const { t } = useTranslation('landing');
  const { page } = useMarketing();
  return (
    <section className="marketing-reveal flex flex-col gap-7 rounded-[2rem] border bg-gradient-to-bl from-primary/10 via-card to-card p-3 sm:p-9">
      {payment}
      <div className="space-y-4 px-2 pb-3 sm:p-0">
        <p className="text-sm font-semibold uppercase tracking-wider text-primary">
          {t('cardPayment.eyebrow')}
        </p>
        <h2 className={sectionTitle}>{t('cardPayment.title')}</h2>
        <p className={leadText}>{t('cardPayment.text')}</p>
        <Button
          asChild
          size="lg"
          className={`group h-auto min-h-11 whitespace-normal ${blueButton}`}
        >
          <MarketingLink to={`${page('/features')}#${CARD_PAYMENT_ANCHOR}`}>
            {t('cardPayment.cta')}
            <ArrowRight className="transition-transform group-hover:translate-x-1" />
          </MarketingLink>
        </Button>
      </div>
    </section>
  );
}
