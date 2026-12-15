import { ArrowUpRight, Calculator, CreditCard, Wifi, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { docsUrl } from '@app/lib/links';
import type { ReactNode } from 'react';
import { CardPaymentScene } from '../../landing/components/demo/CardPaymentScene';
import { SectionHeading } from '@app/components/marketing/MarketingHero';

const STEPS: { icon: LucideIcon; id: 'terminal' | 'sumup' | 'settlement' }[] = [
  { icon: CreditCard, id: 'terminal' },
  { icon: Wifi, id: 'sumup' },
  { icon: Calculator, id: 'settlement' },
];

/** Setting up SumUp, in order: texts at featuresPage.cardPayment.setup.steps.<id> */
const SETUP = ['account', 'connect', 'reader'] as const;

/** The guide to card payments in the documentation */
export const CARD_PAYMENT_GUIDE = '/veranstalter/kartenzahlung/';

/** Id of the section, for links to it, e.g. from the start page */
export const CARD_PAYMENT_ANCHOR = 'card-payment';

export function CardPaymentSection({ payment = <CardPaymentScene /> }: { payment?: ReactNode }) {
  const { t, i18n } = useTranslation('company');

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
          {payment}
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

        {/* Setting up SumUp in short, the rest in the documentation */}
        <details className="mt-8 rounded-2xl border bg-card p-5 shadow-xs">
          <summary className="cursor-pointer font-bold">
            {t('featuresPage.cardPayment.setup.title')}
          </summary>
          <ol className="mt-5 grid gap-5 md:grid-cols-3">
            {SETUP.map((id, index) => (
              <li key={id} className="flex gap-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary font-display text-sm font-extrabold text-primary-foreground">
                  {index + 1}
                </span>
                <p className="text-pretty text-sm text-muted-foreground">
                  {t(`featuresPage.cardPayment.setup.steps.${id}`)}
                </p>
              </li>
            ))}
          </ol>
          <a
            href={docsUrl(i18n.resolvedLanguage, CARD_PAYMENT_GUIDE)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            {t('featuresPage.cardPayment.setup.guide')}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </details>
      </div>
    </section>
  );
}
