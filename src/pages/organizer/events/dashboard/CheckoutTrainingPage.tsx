import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Circle,
  GraduationCap,
  Printer,
  RotateCcw,
  ShoppingCart,
} from 'lucide-react';
import { PrintedLabel } from '../../../../components/products/PrintedLabel';
import { Button } from '../../../../components/ui/button';
import { Card, CardContent } from '../../../../components/ui/card';
import { PageSkeleton } from '../../../../components/ui/loading';
import { Notice } from '../../../../components/ui/notice';
import { PageHeader } from '../../../../components/ui/page-header';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import type { Id } from '../../../../lib/api/types';
import { labelUrl } from '../../../../lib/qrCode';
import { TRAINING_ITEMS, trainingLabel } from '../../../../lib/trainingLabels';
import { cn, formatPrice } from '../../../../lib/utils';
import { resolveEventFeatures } from '../../../../shared/eventFeatures';
import { CashDesk } from './checkout/CashDesk';
import type { Desk, SoldCart } from './checkout/desk';
import { useTrainingDesk } from './checkout/useTrainingDesk';

const STEPS = ['scan', 'duplicate', 'remove', 'pay'] as const;
type Step = (typeof STEPS)[number];

/** What a run ends with: the sale and which steps were part of it */
type Result = { sold: SoldCart; practised: ReadonlySet<Step> };

const CODES = TRAINING_ITEMS.map((item) => item.code);

/**
 * Practising at the cash desk before the bazaar opens (#442): a trial purchase with two
 * test labels on the usual desk, on a source that only has its memory (useTrainingDesk.ts).
 */
export function CheckoutTrainingPage() {
  const { t } = useTranslation('organizer');
  const { t: tErrors } = useTranslation('errors');
  const { eventId } = useParams<{ eventId: string }>();
  const { isLoading, can } = useEventAccess(eventId as Id<'events'>);
  const event = useQuery(api.events.getEvent, { id: eventId as Id<'events'> });
  const [run, setRun] = useState(0);
  const [result, setResult] = useState<Result | null>(null);

  if (isLoading || event === undefined) return <PageSkeleton />;
  if (!can('sale') || !event) {
    return <div className="p-8 text-center">{tErrors('helper.sale')}</div>;
  }
  const checkout = `/events/view/${eventId}/checkout`;
  const start = () => {
    setResult(null);
    setRun((current) => current + 1);
    window.scrollTo({ top: 0 });
  };

  if (result) {
    return (
      <TrainingResult
        result={result}
        directSale={resolveEventFeatures(event).directSale}
        checkout={checkout}
        onAgain={start}
      />
    );
  }
  if (run === 0) {
    return (
      <TrainingStart
        format={resolveEventFeatures(event).labelFormat}
        checkout={checkout}
        onStart={start}
      />
    );
  }
  return (
    <>
      <h1 className="sr-only">{t('training.title')}</h1>
      <TrainingRun
        key={run}
        eventId={eventId!}
        event={event}
        checkout={checkout}
        onDone={setResult}
      />
    </>
  );
}

/** What it is, and the labels it needs: printed, or on this screen for a second device. */
function TrainingStart({
  format,
  checkout,
  onStart,
}: {
  format: 'standard' | 'small';
  checkout: string;
  onStart: () => void;
}) {
  const { t } = useTranslation('organizer');
  const [printing, setPrinting] = useState(false);
  const labels = useMemo(
    () =>
      TRAINING_ITEMS.map((item) =>
        trainingLabel(
          item,
          t('training.labelTitle', { code: item.code, title: t(`training.item.${item.title}`) })
        )
      ),
    [t]
  );

  const print = async () => {
    setPrinting(true);
    try {
      const { downloadTrainingLabels } = await import('../../../../lib/trainingLabelsPdf');
      await downloadTrainingLabels(labels, format, `BazarPro-${t('training.file')}.pdf`);
    } catch {
      toast.error(t('training.printFailed'));
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="page-narrow space-y-6">
      <PageHeader
        trail={[{ label: t('menu.checkout', { ns: 'common' }), to: checkout }]}
        title={t('training.title')}
        description={t('training.intro')}
      />
      <Card>
        <CardContent className="space-y-4 pt-6">
          <h2 className="text-lg font-bold">{t('training.labels')}</h2>
          <div className="grid max-w-sm grid-cols-2 gap-3 sm:gap-4">
            {labels.map((label) => (
              <PrintedLabel
                key={label.productId}
                label={label}
                format="standard"
                qrValue={labelUrl(label.productId)}
                className="w-full rounded-lg border"
              />
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            {t('training.noPrinter', { codes: CODES.join(' / ') })}
          </p>
          <Button variant="outline" loading={printing} onClick={() => void print()}>
            {!printing && <Printer className="size-4" aria-hidden="true" />}
            {t('training.print')}
          </Button>
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        <Button size="lg" onClick={onStart}>
          <GraduationCap className="size-5" aria-hidden="true" />
          {t('training.begin')}
        </Button>
        <Button size="lg" variant="ghost" asChild>
          <Link to={checkout}>{t('training.toDesk')}</Link>
        </Button>
      </div>
    </div>
  );
}

/** One run: the desk, and above it which run this is and what to try next. */
function TrainingRun({
  eventId,
  event,
  checkout,
  onDone,
}: {
  eventId: string;
  event: Desk['event'];
  checkout: string;
  onDone: (result: Result) => void;
}) {
  const { t } = useTranslation('organizer');
  const [practised, setPractised] = useState<ReadonlySet<Step>>(new Set());
  const scanned = useRef(new Set<string>());

  const onStep = useCallback<NonNullable<Desk['onStep']>>((step, productId) => {
    if (step === 'scanned') scanned.current.add(productId);
    const done =
      step === 'duplicate'
        ? 'duplicate'
        : step === 'removed'
          ? 'remove'
          : scanned.current.size === TRAINING_ITEMS.length
            ? 'scan'
            : null;
    if (done) setPractised((current) => new Set(current).add(done));
  }, []);
  const desk = useTrainingDesk({
    eventId,
    event,
    onStep,
    onSold: (sold) =>
      onDone({
        sold,
        practised: (sold.change ?? 0) > 0 ? new Set(practised).add('pay') : practised,
      }),
  });

  const next = STEPS.find((step) => !practised.has(step)) ?? 'pay';
  return (
    <div className="page-wide space-y-2 lg:space-y-6">
      <Notice
        icon={GraduationCap}
        title={
          <span className="flex flex-wrap items-center justify-between gap-x-3">
            <span>
              {t('training.badge')} ·{' '}
              {t('training.step', { step: STEPS.indexOf(next) + 1, total: STEPS.length })}
            </span>
            <Link
              to={checkout}
              aria-label={t('training.leave')}
              className="font-semibold underline underline-offset-4"
            >
              {t('training.leaveShort')}
            </Link>
          </span>
        }
      >
        <span role="status">{t(`training.steps.${next}`, { codes: CODES.join(' / ') })}</span>
      </Notice>
      <CashDesk desk={desk} />
    </div>
  );
}

function TrainingResult({
  result: { sold, practised },
  directSale,
  checkout,
  onAgain,
}: {
  result: Result;
  directSale: boolean;
  checkout: string;
  onAgain: () => void;
}) {
  const { t } = useTranslation('organizer');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, []);
  const complete = STEPS.every((step) => practised.has(step));
  const amounts: [label: string, amount: number | null][] = [
    [t(directSale ? 'training.done.commission' : 'training.done.sum'), sold.taken],
    [t('training.done.given'), sold.given],
    [t('training.done.change'), sold.change !== null && sold.change >= 0 ? sold.change : null],
  ];

  return (
    <div className="page-narrow space-y-6">
      <h1
        ref={heading}
        tabIndex={-1}
        className="text-2xl font-semibold tracking-tight outline-none sm:text-3xl"
      >
        {t(complete ? 'training.done.title' : 'training.done.titlePartly')}
      </h1>
      <Card>
        <CardContent className="grid gap-6 pt-6 sm:grid-cols-2">
          <ul className="space-y-3">
            {STEPS.map((step) => {
              const done = practised.has(step);
              const Icon = done ? CheckCircle2 : Circle;
              return (
                <li key={step} className="flex items-center gap-2">
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      'size-5 shrink-0',
                      done ? 'text-success-soft-foreground' : 'text-muted-foreground'
                    )}
                  />
                  <span className={cn(!done && 'text-muted-foreground')}>
                    {t(`training.done.${step}`)}
                    {!done && ` (${t('training.done.open')})`}
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="space-y-2">
            <h2 className="font-bold">{t('training.done.summary')}</h2>
            <dl className="space-y-1 tabular-nums">
              {sold.lines.map((line) => (
                <div key={line.productId} className="flex justify-between gap-4">
                  <dt>{line.title}</dt>
                  <dd>{formatPrice(line.price)} €</dd>
                </div>
              ))}
              {amounts.map(
                ([label, amount], index) =>
                  amount !== null && (
                    <div
                      key={label}
                      className={cn(
                        'flex justify-between gap-4',
                        index === 0 && 'mt-2 border-t pt-2 font-bold'
                      )}
                    >
                      <dt>{label}</dt>
                      <dd>{formatPrice(amount)} €</dd>
                    </div>
                  )
              )}
            </dl>
            <p className="text-sm text-muted-foreground">{t('training.done.nothingBooked')}</p>
          </div>
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        <Button size="lg" variant={complete ? 'outline' : 'default'} onClick={onAgain}>
          <RotateCcw className="size-4" aria-hidden="true" />
          {t('training.done.again')}
        </Button>
        <Button size="lg" variant={complete ? 'default' : 'outline'} asChild>
          <Link to={checkout}>
            <ShoppingCart className="size-4" aria-hidden="true" />
            {t('training.toDesk')}
          </Link>
        </Button>
      </div>
    </div>
  );
}
