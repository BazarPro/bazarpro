import { ArrowDown, ArrowRight, Check, Minus, X } from 'lucide-react';
import { useMemo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ItemPhoto } from '../../../components/illustrations/ItemIllustrations';
import { Footer } from '../../../components/layout/Footer';
import { Seo } from '../../../components/seo/Seo';
import { Button } from '../../../components/ui/button';
import { useLocalizedPath } from '../../../i18n/useLocale';
import { EVENT_TYPES } from '../../../lib/eventTypes';
import { faqPage, softwareApplication } from '../../../lib/structuredData';
import { BAZAAR_TYPE_PAGES, COMPARISON_PAGE } from '../../../shared/localizedRoutes';
import { LandingCTA } from '../landing/components/LandingCTA';
import { FaqList } from './components/FaqList';
import { SectionHeading } from './components/MarketingHero';
import { useStartActions } from './components/useStartActions';

type ProductId = 'bazarpro' | 'basarlino' | 'easybasar' | 'unserbasar';

/**
 * The other providers as their websites describe them, as of December 2026 (see
 * company.comparison.source). Update the date there when changing a value here.
 */
const PRODUCTS: { id: ProductId; name: string; url?: string }[] = [
  { id: 'bazarpro', name: 'BazarPro' },
  { id: 'basarlino', name: 'basarlino', url: 'https://basarlino.de/preise' },
  {
    id: 'easybasar',
    name: 'easyBasar',
    url: 'https://www.easybasar.de/shop-sorglos-einkaufen/preise',
  },
  { id: 'unserbasar', name: 'UnserBasar', url: 'https://www.unserbasar.de/' },
];

/**
 * Software costs in the worked example (300 sellers, 80 € each), for the bar lengths.
 * basarlino 540 € + VAT; easyBasar 50 € + 0.5 % of 24,000 €; UnserBasar up to 300 numbers.
 */
const EXAMPLE_COSTS: Record<ProductId, number> = {
  basarlino: 642.6,
  easybasar: 170,
  unserbasar: 40,
  bazarpro: 0,
};

/** yes / no / not stated on the provider's website, with an optional note (comparison.cells.<note>) */
type Cell = { value: 'yes' | 'no' | 'unknown'; note?: string };
type Row = { id: string; cells: Record<ProductId, Cell> };

const yes: Cell = { value: 'yes' };
const unknown: Cell = { value: 'unknown' };

/** Only what tells them apart, plus one row for what they all do */
const ROWS: Row[] = [
  { id: 'basics', cells: { bazarpro: yes, basarlino: yes, easybasar: yes, unserbasar: yes } },
  {
    id: 'offline',
    cells: {
      bazarpro: { value: 'yes', note: 'app' },
      basarlino: yes,
      easybasar: unknown,
      unserbasar: { value: 'yes', note: 'pcOrAndroid' },
    },
  },
  {
    id: 'cardPayment',
    cells: {
      bazarpro: { value: 'no' },
      basarlino: { value: 'yes', note: 'sumup' },
      easybasar: unknown,
      unserbasar: unknown,
    },
  },
  {
    id: 'germanServers',
    cells: {
      bazarpro: yes,
      basarlino: { value: 'unknown', note: 'euOnly' },
      easybasar: yes,
      unserbasar: unknown,
    },
  },
  {
    id: 'selfHost',
    cells: { bazarpro: yes, basarlino: unknown, easybasar: unknown, unserbasar: unknown },
  },
];

const STRENGTHS: ProductId[] = ['basarlino', 'easybasar', 'unserbasar'];
const WHY = ['free', 'open', 'data'] as const;
const FAQ = ['alternative', 'app', 'devices', 'catch', 'cards'] as const;

/** BazarPro next to other bazaar software: prices, worked example, features, switching, FAQ. */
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
  const points = t('comparison.points', { returnObjects: true }) as string[];
  const switchSteps = t('comparison.switch.steps', { returnObjects: true }) as {
    title: string;
    text: string;
  }[];

  const toExample = () => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document
      .getElementById('rechenbeispiel')
      ?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <div className="flex min-h-screen flex-col overflow-x-clip bg-background">
      <Seo
        title={t('comparison.seoTitle')}
        description={t('comparison.seoDescription')}
        canonical={COMPARISON_PAGE}
        jsonLd={jsonLd}
      />
      <main className="flex-grow">
        {/* Hero: the message first, then all four prices at a glance */}
        <section className="relative isolate overflow-hidden">
          <div className="pointer-events-none absolute inset-0 -z-10">
            <div className="absolute -top-48 left-1/2 h-[32rem] w-[32rem] -translate-x-1/2 rounded-full bg-primary/10 blur-3xl" />
            <div className="absolute inset-0 bg-[radial-gradient(var(--border)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
          </div>
          <div className="container mx-auto max-w-5xl px-4 pb-16 pt-16 text-center sm:pb-24 sm:pt-24">
            <p className="text-sm font-semibold uppercase tracking-wider text-primary">
              {t('comparison.eyebrow')}
            </p>
            <h1 className="mx-auto mt-6 max-w-3xl text-balance text-4xl font-extrabold leading-[1.1] tracking-tight sm:text-5xl md:text-6xl">
              <Trans
                i18nKey="comparison.title"
                ns="company"
                components={{ highlight: <span className="text-primary" /> }}
              />
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-pretty text-lg text-muted-foreground sm:text-xl">
              {t('comparison.intro')}
            </p>
            <ul className="mt-6 flex flex-wrap justify-center gap-2">
              {points.map((point) => (
                <li
                  key={point}
                  className="flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primary"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  {point}
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Button
                size="lg"
                className="group h-12 px-6 text-base font-semibold"
                onClick={goToOrganizer}
              >
                {isAuthenticated ? t('landing:actions.myEvents') : t('start')}
                <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="h-12 px-6 text-base font-semibold"
                onClick={toExample}
              >
                <ArrowDown /> {t('comparison.toExample')}
              </Button>
            </div>

            <ul
              aria-label={t('comparison.scoreboardLabel')}
              className="mx-auto mt-14 grid max-w-4xl grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4"
            >
              {PRODUCTS.map(({ id, name }) => {
                const own = id === 'bazarpro';
                return (
                  <li
                    key={id}
                    className={
                      own
                        ? 'relative flex flex-col items-center rounded-2xl bg-primary p-5 text-primary-foreground shadow-xl shadow-primary/25 ring-4 ring-primary/20 sm:-translate-y-2'
                        : 'flex flex-col items-center rounded-2xl border bg-card p-5 shadow-xs'
                    }
                  >
                    <span
                      className={
                        own
                          ? 'text-sm font-semibold'
                          : 'text-sm font-semibold text-muted-foreground'
                      }
                    >
                      {name}
                    </span>
                    <span
                      className={
                        own
                          ? 'mt-1 font-display text-4xl font-extrabold tracking-tight sm:text-5xl'
                          : 'mt-2 font-display text-2xl font-extrabold tracking-tight sm:text-3xl'
                      }
                    >
                      {t(`comparison.short.${id}.price` as never)}
                    </span>
                    <span className={own ? 'text-sm opacity-90' : 'text-sm text-muted-foreground'}>
                      {t(`comparison.short.${id}.unit` as never)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        <CostExample />

        <section className="py-20 sm:py-24">
          <div className="container mx-auto max-w-6xl px-4">
            <SectionHeading
              eyebrow={t('comparison.tableEyebrow')}
              title={t('comparison.tableTitle')}
            />
            <Legend />
            <ComparisonTable />
            <ProductCards />
            <p className="mx-auto mt-6 max-w-prose text-center text-sm text-pretty text-muted-foreground">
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

            {/* Fair: what the others do well */}
            <div className="mt-14 rounded-[1.5rem] border bg-muted/40 p-6 sm:p-8">
              <h3 className="mb-5 font-bold">{t('comparison.strengths.title')}</h3>
              <ul className="grid gap-5 md:grid-cols-3">
                {STRENGTHS.map((id) => (
                  <li key={id}>
                    <p className="font-semibold">
                      {PRODUCTS.find((product) => product.id === id)!.name}
                    </p>
                    <p className="mt-1 text-sm text-pretty leading-relaxed text-muted-foreground">
                      {t(`comparison.strengths.${id}` as never)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="bg-muted/40 py-20 sm:py-24">
          <div className="container mx-auto max-w-5xl px-4">
            <SectionHeading
              eyebrow={t('comparison.switch.eyebrow')}
              title={t('comparison.switch.title')}
            />
            <ol className="grid gap-4 md:grid-cols-3">
              {switchSteps.map((step, index) => (
                <li key={step.title} className="rounded-[1.5rem] border bg-card p-6 shadow-xs">
                  <span className="flex size-10 items-center justify-center rounded-full bg-primary font-display text-lg font-extrabold text-primary-foreground">
                    {index + 1}
                  </span>
                  <h3 className="mt-4 text-lg font-bold">{step.title}</h3>
                  <p className="mt-1 text-pretty leading-relaxed text-muted-foreground">
                    {step.text}
                  </p>
                </li>
              ))}
            </ol>
            <p className="mx-auto mt-6 max-w-prose text-center text-sm text-pretty text-muted-foreground">
              {t('comparison.switch.note')}
            </p>
          </div>
        </section>

        <section className="py-20 sm:py-24">
          <div className="container mx-auto max-w-6xl px-4">
            <SectionHeading
              eyebrow={t('comparison.why.eyebrow')}
              title={t('comparison.why.title')}
            />
            <ul className="grid gap-4 md:grid-cols-3">
              {WHY.map((id) => (
                <li key={id} className="rounded-[1.5rem] border bg-card p-6 shadow-xs sm:p-7">
                  <p className="font-display text-5xl font-extrabold tracking-tight text-primary">
                    {t(`comparison.why.${id}.metric` as never)}
                  </p>
                  <h3 className="mt-4 text-lg font-bold">
                    {t(`comparison.why.${id}.title` as never)}
                  </h3>
                  <p className="mt-1 text-pretty leading-relaxed text-muted-foreground">
                    {t(`comparison.why.${id}.text` as never)}
                  </p>
                </li>
              ))}
            </ul>

            <div className="mt-14 text-center">
              <h3 className="text-xl font-bold">{t('comparison.why.kindsTitle')}</h3>
              <p className="mt-1 text-muted-foreground">{t('comparison.why.kindsText')}</p>
            </div>
            <ul className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
              {EVENT_TYPES.map((kind) => (
                <li key={kind.id}>
                  <Link
                    to={localized(BAZAAR_TYPE_PAGES[kind.id])}
                    className="group flex h-full flex-col overflow-hidden rounded-2xl border bg-card shadow-xs transition-shadow hover:shadow-md"
                  >
                    <ItemPhoto kind={kind.item} className="aspect-[16/10]" />
                    <span className="flex items-center justify-between gap-2 p-3 text-sm font-semibold sm:p-4">
                      {t(`organizer:eventTypes.${kind.id}.title` as never)}
                      <ArrowRight className="h-4 w-4 shrink-0 text-primary transition-transform group-hover:translate-x-1" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="bg-muted/40 py-20 sm:py-24">
          <div className="container mx-auto px-4">
            <SectionHeading
              eyebrow={t('bazaarPages.faqEyebrow')}
              title={t('bazaarPages.faqTitle')}
            />
            <FaqList entries={faq} />
          </div>
        </section>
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

/** What 300 sellers with 80 € each pay the software provider, as bars. */
function CostExample() {
  const { t } = useTranslation('company');
  const max = Math.max(...Object.values(EXAMPLE_COSTS));
  const order: ProductId[] = ['basarlino', 'easybasar', 'unserbasar', 'bazarpro'];
  return (
    <section id="rechenbeispiel" className="scroll-mt-20 bg-muted/40 py-20 sm:py-24">
      <div className="container mx-auto grid max-w-6xl items-center gap-10 px-4 md:grid-cols-[1fr_1.3fr] md:gap-14">
        <div className="space-y-4">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">
            {t('comparison.example.eyebrow')}
          </p>
          <h2 className="text-balance text-3xl font-bold tracking-tight sm:text-4xl">
            {t('comparison.example.title')}
          </h2>
          <p className="text-pretty text-lg text-muted-foreground">
            {t('comparison.example.text')}
          </p>
          <p className="text-pretty text-sm text-muted-foreground">
            {t('comparison.example.payer')}
          </p>
        </div>
        <figure className="rounded-[2rem] border bg-card p-6 shadow-sm sm:p-8">
          <ul aria-label={t('comparison.example.chartLabel')} className="space-y-6">
            {order.map((id) => {
              const own = id === 'bazarpro';
              const name = PRODUCTS.find((product) => product.id === id)!.name;
              return (
                <li key={id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className={own ? 'font-bold text-primary' : 'font-semibold'}>{name}</span>
                    <span
                      className={
                        own
                          ? 'font-display text-6xl font-extrabold tracking-tight text-primary'
                          : 'font-display text-xl font-extrabold tracking-tight text-muted-foreground'
                      }
                    >
                      {t(`comparison.example.${id}Amount` as never)}
                    </span>
                  </div>
                  <div
                    className="mt-2 h-3 overflow-hidden rounded-full bg-muted"
                    aria-hidden="true"
                  >
                    <div
                      className={
                        own
                          ? 'h-full w-2 rounded-full bg-primary'
                          : 'h-full rounded-full bg-muted-foreground/40'
                      }
                      style={own ? undefined : { width: `${(EXAMPLE_COSTS[id] / max) * 100}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {t(`comparison.example.${id}Note` as never)}
                  </p>
                </li>
              );
            })}
          </ul>
          <figcaption className="mt-6 border-t pt-4 text-xs text-pretty text-muted-foreground">
            {t('comparison.example.footnote')}
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

function Legend() {
  const { t } = useTranslation('company');
  return (
    <div className="mb-6 flex flex-col items-center gap-2 text-center text-sm text-muted-foreground">
      <p className="flex flex-wrap items-center justify-center gap-4">
        <span className="flex items-center gap-1.5">
          <ValueIcon value="yes" /> {t('comparison.yes')}
        </span>
        <span className="flex items-center gap-1.5">
          <ValueIcon value="no" /> {t('comparison.no')}
        </span>
        <span className="flex items-center gap-1.5">
          <ValueIcon value="unknown" /> {t('comparison.unknown')}
        </span>
      </p>
      <p className="max-w-prose text-pretty">{t('comparison.legendText')}</p>
    </div>
  );
}

/** From md on: the providers side by side, BazarPro framed as the first column. */
function ComparisonTable() {
  const { t } = useTranslation('company');
  const ownCell = 'bg-primary/10 p-4 align-top dark:bg-primary/15';
  return (
    <div className="hidden overflow-hidden rounded-[1.5rem] border bg-card shadow-xs md:block">
      <table className="w-full table-fixed border-collapse text-left text-sm">
        <caption className="sr-only">{t('comparison.tableCaption')}</caption>
        <colgroup>
          <col className="w-[24%]" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="p-4 align-bottom font-semibold text-muted-foreground">
              {t('comparison.feature')}
            </th>
            {PRODUCTS.map((product) => (
              <th
                key={product.id}
                scope="col"
                className={
                  product.id === 'bazarpro'
                    ? 'bg-primary p-4 align-bottom text-base font-bold text-primary-foreground'
                    : 'p-4 align-bottom text-base font-bold'
                }
              >
                {product.id === 'bazarpro' && (
                  <span className="mb-1 block w-fit rounded-full bg-primary-foreground/20 px-2 py-0.5 text-xs font-semibold">
                    {t('comparison.free')}
                  </span>
                )}
                <ProductName product={product} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="border-t">
            <th scope="row" className="p-4 align-top text-base font-semibold">
              {t('comparison.rows.price')}
            </th>
            {PRODUCTS.map((product) => (
              <td
                key={product.id}
                className={
                  product.id === 'bazarpro'
                    ? `${ownCell} font-display text-2xl font-extrabold text-primary`
                    : 'p-4 align-top font-semibold'
                }
              >
                {t(`comparison.cells.${product.id}Price` as never)}
              </td>
            ))}
          </tr>
          {ROWS.map((row) => (
            <tr key={row.id} className="border-t">
              <th scope="row" className="p-4 align-top font-medium">
                {t(`comparison.rows.${row.id}` as never)}
              </th>
              {PRODUCTS.map((product) => (
                <td
                  key={product.id}
                  className={product.id === 'bazarpro' ? ownCell : 'p-4 align-top'}
                >
                  <CellContent cell={row.cells[product.id]} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Below md: one card per provider, so every provider is seen without scrolling sideways. */
function ProductCards() {
  const { t } = useTranslation('company');
  return (
    <ul className="space-y-4 md:hidden">
      {PRODUCTS.map((product) => {
        const own = product.id === 'bazarpro';
        return (
          <li
            key={product.id}
            className={
              own
                ? 'overflow-hidden rounded-2xl border-2 border-primary bg-card shadow-md'
                : 'overflow-hidden rounded-2xl border bg-card shadow-xs'
            }
          >
            <div className={own ? 'bg-primary p-4 text-primary-foreground' : 'border-b p-4'}>
              <p className="flex items-center justify-between gap-2 text-lg font-bold">
                <ProductName product={product} />
                {own && (
                  <span className="rounded-full bg-primary-foreground/20 px-2 py-0.5 text-xs font-semibold">
                    {t('comparison.free')}
                  </span>
                )}
              </p>
              <p
                className={own ? 'mt-1 font-display text-3xl font-extrabold' : 'mt-1 font-semibold'}
              >
                {t(`comparison.cells.${product.id}Price` as never)}
              </p>
            </div>
            <dl className="divide-y">
              {ROWS.map((row) => (
                <div
                  key={row.id}
                  className="grid grid-cols-[1fr_auto] items-start gap-3 px-4 py-3 text-sm"
                >
                  <dt>{t(`comparison.rows.${row.id}` as never)}</dt>
                  <dd>
                    <CellContent cell={row.cells[product.id]} align="end" />
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        );
      })}
    </ul>
  );
}

function ProductName({ product }: { product: (typeof PRODUCTS)[number] }) {
  if (!product.url) return <>{product.name}</>;
  return (
    <a
      href={product.url}
      target="_blank"
      rel="nofollow noopener noreferrer"
      className="underline-offset-4 hover:underline"
    >
      {product.name}
    </a>
  );
}

function ValueIcon({ value }: { value: Cell['value'] }) {
  if (value === 'yes')
    return (
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
        <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
      </span>
    );
  if (value === 'no')
    return (
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <X className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
      </span>
    );
  return (
    <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground/70">
      <Minus className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

function CellContent({ cell, align = 'start' }: { cell: Cell; align?: 'start' | 'end' }) {
  const { t } = useTranslation('company');
  const { value, note } = cell;
  return (
    <span
      className={
        align === 'end' ? 'flex items-center justify-end gap-2' : 'flex items-center gap-2'
      }
    >
      <ValueIcon value={value} />
      {/* The dash alone says "not stated"; screen readers still hear it */}
      <span className={value === 'unknown' ? 'sr-only' : 'font-medium'}>
        {t(`comparison.${value}` as never)}
      </span>
      {note && (
        <span className="text-muted-foreground">{t(`comparison.cells.${note}` as never)}</span>
      )}
    </span>
  );
}
