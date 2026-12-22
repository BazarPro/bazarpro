import { useMemo } from 'react';
import { ArrowRight, Check, FileSpreadsheet, Minus } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { MarketingHero, SectionHeading } from '@app/components/marketing/MarketingHero';
import { MarketingLink } from '@app/components/marketing/MarketingLink';
import { useMarketing } from '@app/components/marketing/marketingEnv';
import { START_PATHS } from '@app/lib/startTargets';
import { COMPARISON_PAGE, SWITCH_PAGE } from '@app/shared/localizedRoutes';
import { primaryAction, secondaryAction } from '../actions';
import { LandingCTA } from '../landing/components/LandingCTA';
import { marketingFaq } from '../marketingHeads';
import { FaqList } from './components/FaqList';

const STEPS = ['export', 'create', 'import', 'invite'] as const;

/** What a list from another tool brings along, and what starts anew */
const COMES_ALONG = ['numbers', 'people', 'withoutEmail', 'feeGroups'] as const;
const STARTS_NEW = ['items', 'accounts', 'settlements'] as const;

/** What makes the bazaars after the first one less work */
const NEXT_TIME = ['copy', 'regulars', 'labels'] as const;

const EXAMPLE = [
  { number: 101, name: 'Anna Bauer', status: 'joined' },
  { number: 102, name: 'Ben Schulz', status: 'invited' },
  { number: 103, name: 'Carla Hoffmann', status: 'invited' },
] as const;

/** How a team moves from another program or a spreadsheet to BazarPro (`/umstieg`). */
export function SwitchContent() {
  const { t, i18n } = useTranslation(['company', 'landing']);
  const { page, app } = useMarketing();

  // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts follow the language
  const faq = useMemo(() => marketingFaq(SWITCH_PAGE, i18n), [i18n, t]);

  return (
    <>
      <main className="flex-grow">
        <MarketingHero
          eyebrow={t('switching.eyebrow')}
          title={
            <Trans
              i18nKey="switching.title"
              ns="company"
              components={{ highlight: <span className="text-primary" /> }}
            />
          }
          aside={<ImportExample />}
          actions={
            <>
              <MarketingLink className={primaryAction} to={app(START_PATHS.organizer)}>
                {t('switching.start')}
                <ArrowRight className="size-5 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
              </MarketingLink>
              <MarketingLink className={secondaryAction} to={page(COMPARISON_PAGE)}>
                {t('switching.toComparison')}
              </MarketingLink>
            </>
          }
        >
          {t('switching.intro')}
          <span className="mt-4 block text-sm font-semibold text-primary">
            {t('bazaarPages.free')}
          </span>
        </MarketingHero>

        <section className="py-14 sm:pb-20">
          <div className="container mx-auto max-w-5xl px-4">
            <SectionHeading
              eyebrow={t('switching.stepsEyebrow')}
              title={t('switching.stepsTitle')}
            />
            <ol className="grid gap-6 sm:grid-cols-2 sm:gap-9">
              {STEPS.map((step, index) => (
                <li key={step} className="flex gap-4">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary font-display font-extrabold text-primary-foreground">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="mb-1 text-lg font-bold">{t(`switching.steps.${step}.title`)}</h3>
                    <p className="text-pretty leading-relaxed text-muted-foreground">
                      {t(`switching.steps.${step}.text`)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="bg-muted/30 py-14 sm:py-20">
          <div className="container mx-auto max-w-5xl px-4">
            <SectionHeading eyebrow={t('switching.dataEyebrow')} title={t('switching.dataTitle')} />
            <div className="grid items-start gap-4 md:grid-cols-2">
              <DataList title={t('switching.comesAlong')} ids={COMES_ALONG} good />
              <DataList title={t('switching.startsNew')} ids={STARTS_NEW} />
            </div>
          </div>
        </section>

        <section className="py-14 sm:py-20">
          <div className="container mx-auto max-w-6xl px-4">
            <SectionHeading eyebrow={t('switching.nextEyebrow')} title={t('switching.nextTitle')} />
            <ul className="grid gap-4 md:grid-cols-3">
              {NEXT_TIME.map((id) => (
                <li key={id} className="rounded-[1.5rem] border bg-card p-6 shadow-xs sm:p-7">
                  <h3 className="text-lg font-bold">{t(`switching.next.${id}.title`)}</h3>
                  <p className="mt-1 text-pretty leading-relaxed text-muted-foreground">
                    {t(`switching.next.${id}.text`)}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="bg-muted/30 py-14 sm:py-20">
          <div className="container mx-auto px-4">
            <SectionHeading
              eyebrow={t('bazaarPages.faqEyebrow')}
              title={t('bazaarPages.faqTitle')}
            />
            <FaqList entries={faq} />
          </div>
        </section>
      </main>

      <LandingCTA />
    </>
  );
}

/** A spreadsheet on top, the list it becomes below. */
function ImportExample() {
  const { t } = useTranslation('company');
  return (
    <figure
      aria-label={t('switching.example.label')}
      className="overflow-hidden rounded-[2rem] border bg-card text-left shadow-sm"
    >
      <div className="flex items-center gap-3 border-b px-6 py-5">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <FileSpreadsheet className="size-5" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-semibold">{t('switching.example.file')}</span>
          <span className="block text-sm text-muted-foreground">
            {t('switching.example.recognized')}
          </span>
        </span>
      </div>
      <ul className="divide-y">
        {EXAMPLE.map(({ number, name, status }) => (
          <li key={number} className="flex items-center gap-3 px-6 py-4">
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold tabular-nums">
              {t('switching.example.number', { number })}
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
            <span
              className={
                status === 'joined'
                  ? 'rounded-full bg-success-soft px-2.5 py-0.5 text-sm font-medium text-success-soft-foreground'
                  : 'rounded-full bg-primary/10 px-2.5 py-0.5 text-sm font-medium text-primary'
              }
            >
              {t(`switching.example.${status}`)}
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

function DataList({
  title,
  ids,
  good = false,
}: {
  title: string;
  ids: readonly ((typeof COMES_ALONG)[number] | (typeof STARTS_NEW)[number])[];
  good?: boolean;
}) {
  const { t } = useTranslation('company');
  const Icon = good ? Check : Minus;
  return (
    <div className="rounded-[1.5rem] border bg-card p-6 shadow-xs sm:p-7">
      <h3 className="text-lg font-bold">{title}</h3>
      <ul className="mt-4 space-y-4">
        {ids.map((id) => (
          <li key={id} className="flex gap-3">
            <span
              className={
                good
                  ? 'flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary'
                  : 'flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground'
              }
            >
              <Icon className="size-4" strokeWidth={3} aria-hidden="true" />
            </span>
            <span>
              <span className="block font-semibold">{t(`switching.data.${id}.title`)}</span>
              <span className="block text-sm text-pretty leading-relaxed text-muted-foreground">
                {t(`switching.data.${id}.text`)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
