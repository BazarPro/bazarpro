import { Banknote, CreditCard } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { PaymentMethod } from '../../lib/api/types';
import { cn } from '../../lib/utils';

/** On phones both methods get a full row, including their labels. */
export function PaymentMethodToggle({
  value,
  onChange,
  disabled,
}: {
  value: PaymentMethod;
  onChange: (method: PaymentMethod) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation('organizer');
  return (
    <div
      role="radiogroup"
      aria-label={t('checkout.payment')}
      className="inline-flex h-9 max-lg:h-12 max-lg:w-full shrink-0 items-center rounded-full border bg-muted/60 p-0.5"
    >
      {(['cash', 'card'] as const).map((method) => {
        const Icon = method === 'cash' ? Banknote : CreditCard;
        return (
          <button
            key={method}
            type="button"
            role="radio"
            aria-checked={value === method}
            disabled={disabled}
            onClick={() => onChange(method)}
            className={cn(
              'flex h-full items-center gap-1.5 rounded-full px-3 text-sm max-lg:flex-1 max-lg:justify-center font-semibold text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
              value === method && 'bg-background text-foreground shadow-sm'
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            <span>{t(`checkout.${method}`)}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * The number of a desk step. The step due now is tag yellow with a dark ring, so it
 * stands out by more than its colour; on a filled button it sits on a light disc.
 */
export function StepNumber({
  step,
  active,
  onPrimary = false,
  className,
}: {
  step: number;
  active: boolean;
  onPrimary?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-full font-display text-sm font-extrabold',
        active
          ? 'bg-tag text-tag-foreground ring-2 ring-foreground ring-offset-1 ring-offset-transparent'
          : onPrimary
            ? // follows the button: light on petrol, muted while it is off
              'border-2 border-current'
            : 'border-2 border-input text-muted-foreground',
        className
      )}
    >
      {step}
    </span>
  );
}

/** A numbered step of the desk; the step due now is marked, also for screen readers. */
export function StepHeading({
  step,
  active,
  children,
}: {
  step: number;
  active: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation('organizer');
  return (
    <h2
      className="flex items-center gap-2.5 text-base font-bold"
      aria-current={active ? 'step' : undefined}
    >
      <StepNumber step={step} active={active} />
      {children}
      {active && <span className="sr-only">{t('checkout.steps.now')}</span>}
    </h2>
  );
}
