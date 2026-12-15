import { panelTitle } from '@app/components/marketing/headings';
import type { ReactNode } from 'react';
import { SortingGame } from './SortingGame';
import { ExampleLabel } from '../../landing/components/demo/ExampleLabel';
import { ArrowRight, Printer, Recycle, ScanEye, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { labelItems } from '../../landing/components/demo/labelItems';
import { docsUrl } from '@app/lib/links';
import { SectionHeading } from '@app/components/marketing/MarketingHero';

const STEPS: { icon: LucideIcon; id: 'sort' | 'reuse' | 'print' }[] = [
  { icon: ScanEye, id: 'sort' },
  { icon: Recycle, id: 'reuse' },
  { icon: Printer, id: 'print' },
];

/** Explains universal labels with labels as they are printed, in every theme on white. */
export function UniversalLabelSection({ game = <SortingGame /> }: { game?: ReactNode }) {
  const { t, i18n } = useTranslation('company');
  return (
    <section id="universal-labels" className="scroll-mt-20 pb-20 sm:pb-24">
      <div className="container mx-auto max-w-5xl px-4">
        <SectionHeading
          eyebrow={t('featuresPage.universalLabel.eyebrow')}
          title={t('featuresPage.universalLabel.title')}
        >
          {t('featuresPage.universalLabel.text')}
        </SectionHeading>
        <div className="grid items-center gap-8 md:grid-cols-2 md:gap-12">
          <div
            role="img"
            aria-label={t('featuresPage.universalLabel.example')}
            className="mx-auto grid w-full max-w-xs gap-3"
          >
            {/* As printed, the layout of the PDF: QR code, sorting mark, title, size and price */}
            {labelItems.map((example) => (
              <ExampleLabel key={example.item} example={example} />
            ))}
          </div>
          <div className="space-y-4">
            {STEPS.map(({ icon: Icon, id }) => (
              <div key={id} className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="mb-1 font-semibold">
                    {t(`featuresPage.universalLabel.steps.${id}.title`)}
                  </h3>
                  <p className="text-pretty text-sm text-muted-foreground">
                    {t(`featuresPage.universalLabel.steps.${id}.text`)}
                  </p>
                </div>
              </div>
            ))}
            <details className="rounded-xl border bg-card p-4 text-sm">
              <summary className="cursor-pointer font-semibold">
                {t('labelsPage.anatomy.eyebrow')}
              </summary>
              <dl className="mt-3 space-y-2">
                {(['pile', 'letter', 'basket'] as const).map((part) => (
                  <div key={part}>
                    <dt className="font-bold">{t(`labelsPage.anatomy.${part}.title`)}</dt>
                    <dd className="text-muted-foreground">
                      {t(`labelsPage.anatomy.${part}.text`)}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-muted-foreground">{t('labelsPage.anatomy.twice')}</p>
            </details>
            <a
              href={docsUrl(i18n.resolvedLanguage, '/veranstalter/universal-etiketten/')}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm font-semibold text-primary underline-offset-4 hover:underline"
            >
              {t('featuresPage.universalLabel.guide')}
              <ArrowRight className="h-4 w-4" />
            </a>
          </div>
        </div>
        <div id="sortieren" className="mt-10 scroll-mt-24">
          <h3 className={`text-center ${panelTitle}`}>{t('labelsPage.game.title')}</h3>
          <p className="mb-5 mt-2 text-center text-muted-foreground">{t('labelsPage.game.text')}</p>
          {game}
        </div>
      </div>
    </section>
  );
}
