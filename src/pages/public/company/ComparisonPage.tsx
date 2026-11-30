import { ArrowRight, Check, Coins, Layers, Minus, Server, ShieldCheck, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Footer } from '../../../components/layout/Footer';
import { Seo } from '../../../components/seo/Seo';
import { Button } from '../../../components/ui/button';
import { useLocalizedPath } from '../../../i18n/useLocale';
import { faqPage, softwareApplication } from '../../../lib/structuredData';
import { BAZAAR_TYPE_PAGES, COMPARISON_PAGE } from '../../../shared/localizedRoutes';
import { EVENT_TYPES } from '../../../lib/eventTypes';
import { LandingCTA } from '../landing/components/LandingCTA';
import { FaqList } from './components/FaqList';
import { MarketingHero, SectionHeading } from './components/MarketingHero';
import { OpenSourceSection } from './components/OpenSourceSection';
import { useStartActions } from './components/useStartActions';

/**
 * The other providers as their websites describe them, as of November 2026 (see
 * company.comparison.source). Update the date there when changing a value here.
 */
const PRODUCTS = [
  { id: 'bazarpro', name: 'BazarPro' },
  { id: 'basarlino', name: 'basarlino', url: 'https://basarlino.de/preise' },
  {
    id: 'easybasar',
    name: 'easyBasar',
    url: 'https://www.easybasar.de/shop-sorglos-einkaufen/preise',
  },
  { id: 'mukibasar', name: 'MukiBasar', url: 'https://www.mukibasar.de/price/' },
] as const;

/** yes / no / not stated on the provider's website, with an optional note (comparison.cells.<note>) */
type Cell = { value: 'yes' | 'no' | 'unknown'; note?: string } | { text: string };

const ROWS: { id: string; cells: [Cell, Cell, Cell, Cell] }[] = [
  {
    id: 'price',
    cells: [
      { text: 'bazarproPrice' },
      { text: 'basarlinoPrice' },
      { text: 'easybasarPrice' },
      { text: 'mukibasarPrice' },
    ],
  },
  {
    id: 'openSource',
    cells: [
      { value: 'yes', note: 'mit' },
      { value: 'unknown' },
      { value: 'unknown' },
      { value: 'unknown' },
    ],
  },
  {
    id: 'selfHost',
    cells: [
      { value: 'yes', note: 'docker' },
      { value: 'unknown' },
      { value: 'unknown' },
      { value: 'unknown' },
    ],
  },
  {
    id: 'labels',
    cells: [{ value: 'yes' }, { value: 'yes' }, { value: 'yes' }, { value: 'yes' }],
  },
  {
    id: 'phoneCheckout',
    cells: [
      { value: 'yes', note: 'browserOrApp' },
      { value: 'yes', note: 'app' },
      { value: 'yes' },
      { value: 'yes' },
    ],
  },
  {
    id: 'offline',
    cells: [
      { value: 'yes', note: 'app' },
      { value: 'yes' },
      { value: 'unknown' },
      { value: 'yes' },
    ],
  },
  {
    id: 'settlement',
    cells: [{ value: 'yes' }, { value: 'yes' }, { value: 'yes' }, { value: 'yes' }],
  },
  {
    id: 'cardPayment',
    cells: [
      { value: 'no' },
      { value: 'yes', note: 'sumup' },
      { value: 'unknown' },
      { value: 'unknown' },
    ],
  },
  {
    id: 'bikeProof',
    cells: [{ value: 'yes' }, { value: 'unknown' }, { value: 'unknown' }, { value: 'unknown' }],
  },
  {
    id: 'germanServers',
    cells: [
      { value: 'yes' },
      { value: 'unknown' },
      { value: 'yes' },
      { value: 'yes', note: 'frankfurt' },
    ],
  },
];

const STRENGTHS = ['basarlino', 'easybasar', 'mukibasar'] as const;

const WHY: { id: string; icon: LucideIcon }[] = [
  { id: 'free', icon: Coins },
  { id: 'open', icon: ShieldCheck },
  { id: 'kinds', icon: Layers },
  { id: 'data', icon: Server },
];

const FAQ = ['alternative', 'switch', 'catch', 'cards'] as const;

/** BazarPro next to other bazaar software: a fair table, strengths of the others, FAQ. */
export function ComparisonPage() {
  const { t } = useTranslation(['company', 'organizer', 'landing']);
  const { isAuthenticated, goToOrganizer, goToSeller } = useStartActions();
  const localized = useLocalizedPath();

  const faq = useMemo(
    () =>
      FAQ.map((id) => ({
        question: t(`comparison.faq.${id}.question` as never),
        answer: t(`comparison.faq.${id}.answer` as never),
      })),
    [t]
  );
  const jsonLd = useMemo(() => [softwareApplication(), faqPage(faq)], [faq]);

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-background">
      <Seo
        title={t('comparison.seoTitle')}
        description={t('comparison.seoDescription')}
        canonical={COMPARISON_PAGE}
        jsonLd={jsonLd}
      />
      <main className="flex-grow">
        <MarketingHero
          eyebrow={t('comparison.eyebrow')}
          title={
            <Trans
              i18nKey="comparison.title"
              ns="company"
              components={{ highlight: <span className="text-primary" /> }}
            />
          }
          actions={
            <Button
              size="lg"
              className="group h-12 px-6 text-base font-semibold"
              onClick={goToOrganizer}
            >
              {isAuthenticated ? t('landing:actions.myEvents') : t('start')}
              <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
            </Button>
          }
        >
          {t('comparison.intro')}
        </MarketingHero>

        <section className="pb-20 sm:pb-24">
          <div className="container mx-auto max-w-6xl px-4">
            {/* Scrolls on its own on phones, the page itself stays put */}
            <div className="overflow-x-auto rounded-[1.5rem] border bg-card shadow-xs">
              <table className="w-full min-w-[44rem] border-collapse text-left text-sm">
                <caption className="sr-only">{t('comparison.tableCaption')}</caption>
                <thead>
                  <tr className="border-b">
                    <th
                      scope="col"
                      className="sticky left-0 z-10 bg-card p-4 font-semibold text-muted-foreground"
                    >
                      {t('comparison.feature')}
                    </th>
                    {PRODUCTS.map((product) => (
                      <th
                        key={product.id}
                        scope="col"
                        className={
                          product.id === 'bazarpro'
                            ? 'bg-primary/10 p-4 text-base font-bold text-primary'
                            : 'p-4 text-base font-bold'
                        }
                      >
                        {'url' in product ? (
                          <a
                            href={product.url}
                            target="_blank"
                            rel="nofollow noopener noreferrer"
                            className="underline-offset-4 hover:underline"
                          >
                            {product.name}
                          </a>
                        ) : (
                          product.name
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map((row) => (
                    <tr key={row.id} className="border-b last:border-b-0">
                      <th
                        scope="row"
                        className="sticky left-0 z-10 w-36 bg-card sm:w-48 p-4 align-top font-medium"
                      >
                        {t(`comparison.rows.${row.id}` as never)}
                      </th>
                      {row.cells.map((cell, index) => (
                        <td
                          key={PRODUCTS[index].id}
                          className={index === 0 ? 'bg-primary/10 p-4 align-top' : 'p-4 align-top'}
                        >
                          <CellContent cell={cell} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 space-y-1 text-xs text-pretty text-muted-foreground">
              <p>{t('comparison.legend')}</p>
              <p>
                <Trans
                  i18nKey="comparison.source"
                  ns="company"
                  components={{
                    contact: (
                      <Link to={localized('/contact')} className="underline hover:text-primary" />
                    ),
                  }}
                />
              </p>
            </div>
          </div>
        </section>

        {/* Worked example: what goes to the software provider */}
        <section className="bg-muted/40 py-20 sm:py-24">
          <div className="container mx-auto max-w-3xl px-4">
            <SectionHeading
              eyebrow={t('comparison.example.eyebrow')}
              title={t('comparison.example.title')}
            >
              {t('comparison.example.text')}
            </SectionHeading>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-[1.5rem] border bg-card p-6 shadow-xs">
                <p className="font-semibold">basarlino</p>
                <p className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
                  {t('comparison.example.basarlinoTotal')}
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  {t('comparison.example.basarlino')}
                </p>
              </div>
              <div className="rounded-[1.5rem] border-2 border-primary bg-card p-6 shadow-md">
                <p className="font-semibold text-primary">BazarPro</p>
                <p className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">0 €</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  {t('comparison.example.bazarpro')}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="py-20 sm:py-24">
          <div className="container mx-auto max-w-6xl px-4">
            <SectionHeading
              eyebrow={t('comparison.why.eyebrow')}
              title={t('comparison.why.title')}
            />
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {WHY.map(({ id, icon: Icon }) => (
                <li key={id} className="rounded-[1.5rem] border bg-card p-6 shadow-xs">
                  <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="mb-2 font-bold">{t(`comparison.why.${id}.title` as never)}</h3>
                  <p className="text-pretty text-sm leading-relaxed text-muted-foreground">
                    {t(`comparison.why.${id}.text` as never)}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-8 flex flex-wrap justify-center gap-x-4 gap-y-2 text-sm">
              {EVENT_TYPES.map((kind) => (
                <Link
                  key={kind.id}
                  to={localized(BAZAAR_TYPE_PAGES[kind.id])}
                  className="inline-flex items-center gap-1 font-semibold text-primary underline-offset-4 hover:underline"
                >
                  {t(`organizer:eventTypes.${kind.id}.title` as never)}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              ))}
            </p>
          </div>
        </section>

        <section className="bg-muted/40 py-20 sm:py-24">
          <div className="container mx-auto max-w-5xl px-4">
            <SectionHeading
              eyebrow={t('comparison.strengths.eyebrow')}
              title={t('comparison.strengths.title')}
            >
              {t('comparison.strengths.text')}
            </SectionHeading>
            <ul className="grid gap-4 md:grid-cols-3">
              {STRENGTHS.map((id) => (
                <li key={id} className="rounded-[1.5rem] border bg-card p-6 shadow-xs">
                  <h3 className="mb-2 font-bold">
                    {PRODUCTS.find((product) => product.id === id)!.name}
                  </h3>
                  <p className="text-pretty text-sm leading-relaxed text-muted-foreground">
                    {t(`comparison.strengths.${id}` as never)}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="py-20 sm:py-24">
          <div className="container mx-auto px-4">
            <SectionHeading
              eyebrow={t('bazaarPages.faqEyebrow')}
              title={t('bazaarPages.faqTitle')}
            />
            <FaqList entries={faq} />
          </div>
        </section>

        <OpenSourceSection />
      </main>

      <LandingCTA
        isAuthenticated={!!isAuthenticated}
        onOrganizerClick={goToOrganizer}
        onSellerClick={goToSeller}
      />
      <Footer />
    </div>
  );
}

function CellContent({ cell }: { cell: Cell }) {
  const { t } = useTranslation('company');
  if ('text' in cell)
    return <span className="font-medium">{t(`comparison.cells.${cell.text}` as never)}</span>;
  const { value, note } = cell;
  const Icon = value === 'yes' ? Check : value === 'no' ? X : Minus;
  return (
    <span className="flex items-start gap-2">
      <Icon
        aria-hidden="true"
        className={
          value === 'yes'
            ? 'mt-0.5 h-4 w-4 shrink-0 text-primary'
            : 'mt-0.5 h-4 w-4 shrink-0 text-muted-foreground'
        }
      />
      <span className={value === 'unknown' ? 'text-muted-foreground' : undefined}>
        {t(`comparison.${value}` as never)}
        {note && (
          <span className="text-muted-foreground"> · {t(`comparison.cells.${note}` as never)}</span>
        )}
      </span>
    </span>
  );
}
