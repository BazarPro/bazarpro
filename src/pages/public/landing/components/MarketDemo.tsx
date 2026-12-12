import {
  Baby,
  Bike,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  HandCoins,
  MessageCircle,
  MountainSnow,
  PackageCheck,
  Pause,
  Play,
  Printer,
  Shirt,
  Tag,
} from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { SortMarkBadge } from '../../../../components/sellers/SortMarkBadge';
import { MarketScene, type ItemKind } from '../../../../components/illustrations/MarketScene';
import { EVENT_TYPES } from '../../../../lib/eventTypes';
import { cn, formatPrice } from '../../../../lib/utils';
import { useInView, usePrefersReducedMotion } from '../hooks/useLandingMotion';
import { EXAMPLE_SORT_CODE, HangTag } from './demo/Illustrations';

const examples = {
  kids: { icon: Baby, anchor: 'left-[54%] top-[53%]', price: 10, size: undefined },
  clothing: { icon: Shirt, anchor: 'left-[48%] top-[35%]', price: 30, size: 'M' },
  ski: { icon: MountainSnow, anchor: 'left-[45%] top-[43%]', price: 90, size: '165 cm' },
  bike: { icon: Bike, anchor: 'left-[59%] top-[31%]', price: 140, size: undefined },
};
const steps = ['plan', 'label', 'intake', 'special', 'sell', 'payout'] as const;
const icons = [CalendarCheck, Printer, PackageCheck, MessageCircle, CircleCheck, HandCoins];
const STEP_MS = 5500;
const money = (value: number) => formatPrice(value, Number.isInteger(value) ? 0 : 2) + ' €';

/** One local example, using the fees and printed label format of the selected template. */
export function MarketDemo() {
  const { t } = useTranslation('landing');
  const [selection, setSelection] = useState<ItemKind>();
  const [rotation, setRotation] = useState(0);
  const template = selection
    ? EVENT_TYPES.find((type) => type.item === selection)!
    : EVENT_TYPES[rotation];
  const kind = template.item;
  const [index, setIndex] = useState(0);
  const [answered, setAnswered] = useState(false);
  const [accepted, setAccepted] = useState(true);
  const [playing, setPlaying] = useState<boolean>();
  const reduced = usePrefersReducedMotion();
  const { ref, inView } = useInView<HTMLDivElement>();
  const autoplay = playing ?? !reduced;
  const running = autoplay && inView;
  const step = steps[index];

  const { price, anchor, size } = examples[kind];
  const small = template.features.labelFormat === 'small';
  const deal = kind === 'bike' ? 120 : kind === 'clothing' ? price * 0.8 : price;
  const sale = accepted ? deal : price;
  const fee = template.features.intakeFee ?? 0;
  const commission = (sale * template.commission) / 100;
  const payout = sale - commission - fee;

  const label = (stage: (typeof steps)[number]) =>
    stage === 'special' ? t(`tour.${kind}.special`) : t(`tour.${stage}.title`);
  const item = t(`tour.${kind}.item`);
  const Icon = step === 'special' && small ? Tag : icons[index];
  const stamp = {
    plan: t(`tour.${kind}.name`),
    label: item,
    intake: t('tour.intake.stamp'),
    special: kind === 'ski' && answered ? t('tour.ski.reply') : t(`tour.${kind}.stamp`),
    sell: t('demo.sold'),
    payout: t('tour.settled'),
  }[step];
  const amount = step === 'sell' ? money(sale) : step === 'label' ? money(price) : null;
  function describeStep() {
    switch (step) {
      case 'special':
        return kind === 'ski' && answered ? t('tour.ski.replyText') : t(`tour.${kind}.text`);
      case 'label':
        return t(`tour.${kind}.label`);
      case 'payout':
        return t('tour.payout.text', {
          price: money(sale),
          percent: template.commission,
          fee: fee ? t('tour.fee', { amount: money(fee) }) : '',
          total: money(payout),
        });
      case 'sell':
        return t('tour.sell.text', { price: money(sale) });
      default:
        return t(`tour.${step}.text`);
    }
  }

  useEffect(() => {
    if (!running) return;
    const reply =
      kind === 'ski' && step === 'special'
        ? window.setTimeout(() => setAnswered(true), STEP_MS / 2)
        : undefined;
    const timer = window.setTimeout(() => {
      if (step === 'payout') {
        if (!selection) setRotation((current) => (current + 1) % EVENT_TYPES.length);
        setAccepted(true);
      }
      setAnswered(false);
      setIndex((index + 1) % steps.length);
    }, STEP_MS);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(reply);
    };
  }, [index, step, kind, selection, running]);

  function jump(next: number) {
    setPlaying(false);
    setAnswered(false);
    if (next === steps.length) setAccepted(true);
    setIndex((next + steps.length) % steps.length);
  }

  return (
    <div
      id="process-section"
      ref={ref}
      role="region"
      aria-label={t('tour.name')}
      className="market-demo mx-auto w-full min-w-0 max-w-[33rem] scroll-mt-24"
      data-paused={!running}
    >
      <div
        role="group"
        aria-label={t('tour.choose')}
        className="flex rounded-2xl border bg-card p-1 shadow-sm"
      >
        {EVENT_TYPES.map(({ item: id }) => {
          const KindIcon = examples[id].icon;
          return (
            <button
              type="button"
              key={id}
              aria-pressed={kind === id}
              onClick={() => {
                setSelection(id);
                if (kind === id) return;
                setAccepted(true);
                setAnswered(false);
                setIndex(0);
              }}
              className={cn(
                'flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-xs font-semibold transition-colors sm:flex-row sm:gap-1.5 sm:text-sm',
                kind === id
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted'
              )}
            >
              <KindIcon className="size-4 shrink-0" />
              {t(`tour.${id}.short`)}
            </button>
          );
        })}
      </div>

      <div aria-hidden="true" className="@container relative mx-auto my-2 w-[86%] max-w-[25rem]">
        <MarketScene key={kind} kind={kind} className="market-art" />
        {step === 'payout' && (
          <div className="landing-fade-up absolute right-0 top-[20%] w-[72%] rounded-2xl border bg-card p-[4cqw] text-[4cqw] tabular-nums shadow-xl">
            <div className="mb-[2cqw] flex justify-between border-b border-dashed pb-[2cqw] font-bold">
              <span>{item}</span>
              {money(sale)}
            </div>
            <div className="flex justify-between">
              <span>{t('scenes.commission', { percent: template.commission })}</span>−
              {money(commission)}
            </div>
            {fee > 0 && (
              <div className="flex justify-between">
                <span>{t('tour.intakeFee')}</span>−{money(fee)}
              </div>
            )}
            <div className="mt-[2cqw] flex justify-between border-t border-dashed pt-[2cqw] font-bold text-primary">
              <span>{t('scenes.payout')}</span>
              {money(payout)}
            </div>
          </div>
        )}
        {step === 'special' && kind === 'kids' && (
          <div className="landing-fade-up absolute right-0 top-[22%] w-[32%] rounded-xl bg-white p-[1cqw] shadow-lg">
            <SortMarkBadge code={EXAMPLE_SORT_CODE} className="w-full" />
          </div>
        )}
        {step !== 'plan' && step !== 'payout' && (
          <div
            className={cn(
              'market-tag absolute origin-top -translate-x-1/2',
              anchor,
              small ? 'w-[29%]' : 'w-[20%]'
            )}
          >
            <HangTag
              title={item}
              className="w-full"
              format={small ? 'small' : 'standard'}
              price={price}
              size={size}
              sortCode={small ? EXAMPLE_SORT_CODE : undefined}
              overlay={
                (step === 'intake' || step === 'sell') && (
                  <span className="market-scan absolute inset-x-0 top-0 h-0.5 bg-emerald-500 shadow-[0_0_6px_#10b981]" />
                )
              }
            />
          </div>
        )}
        <div
          key={kind + step + String(answered)}
          className={cn(
            'market-receipt absolute bottom-[2%] right-[-5%] flex max-w-[105%] items-center gap-[2cqw] rounded-[4cqw] border bg-card px-[3.5cqw] py-[2.4cqw] text-[4cqw] font-semibold shadow-xl shadow-slate-950/10',
            (step === 'sell' || step === 'intake') && 'market-scanned'
          )}
        >
          <Icon
            className={cn(
              'size-[8cqw] shrink-0 rounded-full p-[1.4cqw]',
              index >= 4 ? 'bg-emerald-100 text-emerald-700' : 'bg-primary/10 text-primary'
            )}
          />
          {stamp}
          {amount && <strong className="border-l pl-[3cqw] text-[5cqw]">{amount}</strong>}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={t(autoplay ? 'tour.pause' : 'tour.play')}
          className="tour-control"
          onClick={() => setPlaying(!autoplay)}
        >
          {autoplay ? <Pause /> : <Play />}
        </button>
        <div className="flex grow gap-1.5">
          {steps.map((stage, i) => (
            <button
              type="button"
              key={stage}
              onClick={() => jump(i)}
              aria-label={t('process.stepLabel', { number: i + 1, title: label(stage) })}
              title={label(stage)}
              aria-current={i === index ? 'step' : undefined}
              className="group flex h-10 flex-1 items-center"
            >
              <span
                className={cn(
                  'h-1.5 w-full overflow-hidden rounded-full bg-muted group-hover:bg-primary/30',
                  i === index && 'bg-primary/25',
                  i < index && 'bg-primary'
                )}
              >
                {i === index && (
                  <span
                    key={kind}
                    className={cn('block size-full bg-primary', running && 'landing-progress')}
                    style={{ '--landing-step-duration': STEP_MS + 'ms' } as CSSProperties}
                  />
                )}
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label={t('process.previous')}
          className="tour-control"
          onClick={() => jump(index - 1)}
        >
          <ChevronLeft />
        </button>
        <button
          type="button"
          aria-label={t('process.next')}
          className="tour-control"
          onClick={() => jump(index + 1)}
        >
          <ChevronRight />
        </button>
      </div>
      <div
        className="mt-1 min-h-48 sm:min-h-40 text-center"
        aria-live={autoplay ? 'off' : 'polite'}
        aria-atomic="true"
      >
        <h2 className="text-xl font-bold">
          <span className="mr-2 text-base tabular-nums text-primary">
            {index + 1} / {steps.length}
          </span>
          {label(step)}
        </h2>
        <p className="mx-auto mt-1 max-w-md text-pretty text-sm leading-relaxed text-muted-foreground">
          {describeStep()}
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {step === 'special' && deal !== price && (
            <button
              type="button"
              className="tour-action border bg-card"
              onClick={() => {
                setAccepted(false);
                jump(index + 1);
              }}
            >
              {t('tour.keep', { price: money(price) })}
            </button>
          )}
          <button
            type="button"
            className="tour-action bg-primary/10 text-primary hover:bg-primary/15"
            onClick={() => {
              if (step === 'special' && kind === 'ski' && !answered) {
                setPlaying(false);
                setAnswered(true);
                return;
              }
              if (step === 'special') setAccepted(true);
              jump(index + 1);
            }}
          >
            {step === 'special'
              ? kind === 'ski' && answered
                ? t('demo.sell')
                : t(`tour.${kind}.action`)
              : t(`tour.${step}.action`)}
            <ChevronRight className="size-4" />
          </button>
          {index < steps.indexOf('special') && (
            <button
              type="button"
              className="tour-action border bg-card hover:bg-muted"
              onClick={() => jump(steps.indexOf('special'))}
            >
              {t(`tour.${kind}.shortcut`)}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
