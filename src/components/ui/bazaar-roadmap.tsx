import { Check } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/utils';
import type { NextStep } from './next-steps';

/**
 * The stops of a bazaar: done ones with a tick, the one due now in tag yellow, ones left
 * behind with a dashed edge, the rest outlined. Every stop leads to its page. On
 * phones only the stop due now shows its name, and a line below names what was left open.
 */
export function BazaarRoadmap({
  steps,
  label,
  nowLabel,
}: {
  steps: NextStep[];
  /** Heading above the stops, also the name of the navigation */
  label: string;
  /** For screen readers at the stop due now, e.g. "Jetzt dran" */
  nowLabel: string;
}) {
  const { t } = useTranslation('common');
  const currentIndex = steps.findIndex((step) => step.current);
  const width = 100 / steps.length;
  const isBehind = (step: NextStep, index: number) =>
    currentIndex >= 0 && index < currentIndex && !step.done && !step.lapsed;
  const behindNames = steps.filter(isBehind).map((step) => step.short ?? step.title);
  const headingId = useId();
  return (
    <nav aria-labelledby={headingId}>
      <h2 id={headingId} className="mb-4 px-1 text-base font-bold">
        {label}
      </h2>
      <ol
        className="relative grid"
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
      >
        {/* The line between the stops, through their middle: blue where both ends are done */}
        {steps.slice(1).map((step, index) => (
          <span
            key={step.id}
            aria-hidden="true"
            className={cn(
              'absolute top-[19px] h-0.5',
              steps[index].done && step.done ? 'bg-primary' : 'bg-border'
            )}
            style={{ left: `${width * (index + 0.5)}%`, width: `${width}%` }}
          />
        ))}
        {steps.map((step, index) => {
          const Icon = step.icon;
          const behind = isBehind(step, index);
          const content = (
            <>
              <span
                className={cn(
                  'relative z-10 mx-auto flex size-8 items-center justify-center rounded-full border-2 bg-card font-display text-sm font-extrabold transition-shadow',
                  // Hovering a stop that leads somewhere: the same halo around every circle
                  step.to && 'group-hover:ring-4',
                  step.done &&
                    'border-primary bg-primary text-primary-foreground group-hover:ring-primary/20',
                  step.current &&
                    'border-tag bg-tag text-tag-foreground ring-4 ring-tag/30 group-hover:ring-tag/60',
                  behind &&
                    'border-dashed border-warning-soft-foreground text-warning-soft-foreground group-hover:ring-warning-soft-foreground/20',
                  !step.done &&
                    !step.current &&
                    !behind &&
                    'border-input text-muted-foreground group-hover:ring-muted'
                )}
              >
                {step.done ? (
                  <Check className="size-4" strokeWidth={3} />
                ) : step.current ? (
                  <Icon className="size-4" />
                ) : (
                  index + 1
                )}
              </span>
              <span
                className={cn(
                  'text-center',
                  // On phones only the name of the stop due now fits
                  step.current
                    ? 'mt-2 flex justify-center max-sm:whitespace-nowrap sm:mt-0 sm:block sm:px-1'
                    : 'mt-3 block px-1 sr-only sm:not-sr-only'
                )}
              >
                <span
                  className={cn(
                    'mx-auto block max-w-[10rem] text-[13px] leading-snug decoration-2 underline-offset-4',
                    step.to && 'group-hover:underline',
                    step.current ? 'w-fit font-bold' : 'font-medium',
                    !step.done && !step.current && !behind && 'text-muted-foreground'
                  )}
                >
                  {step.short ?? step.title}
                </span>
                {(step.current || step.done || behind) && (
                  <span className="sr-only">
                    {' '}
                    ({step.current ? nowLabel : t(step.done ? 'roadmap.done' : 'roadmap.open')})
                  </span>
                )}
                {/* The figures stand in the band above; here only for screen readers */}
                {step.text && (
                  <>
                    <span className="sr-only">: </span>
                    <span className="sr-only">{step.text}</span>
                  </>
                )}
              </span>
            </>
          );
          return (
            <li key={step.id} aria-current={step.current ? 'step' : undefined}>
              {step.to ? (
                <Link
                  to={step.to}
                  state={step.state}
                  className="group block rounded-lg py-1 outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
                >
                  {content}
                </Link>
              ) : (
                <div className="py-1">{content}</div>
              )}
            </li>
          );
        })}
      </ol>
      {behindNames.length > 0 && (
        <p className="mt-3 text-center text-sm text-warning-soft-foreground sm:hidden" aria-hidden>
          {t('roadmap.stillOpen', { steps: behindNames.join(', ') })}
        </p>
      )}
    </nav>
  );
}
