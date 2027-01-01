import { Coins } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useChange } from '../../hooks/useChange';
import { dateLocale } from '../../i18n/format';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { CashRegisterSummary, Id } from '../../lib/api/types';
import { parseAmount } from '../../lib/amountText';
import { cn, formatPrice } from '../../lib/utils';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { countedTotal, DENOMINATIONS, pieces, SMALLEST_NOTE, type Counted } from './countMoney';

const name = (cents: number) =>
  cents >= 100
    ? `${(cents / 100).toLocaleString(dateLocale())} €`
    : `${cents.toLocaleString(dateLocale())} ct`;

/**
 * Counting a register: how many of each note and coin, or the sum typed in. Says at once what
 * is over or missing. Only the sum is kept.
 */
export function CountDialog({
  eventId,
  register,
  onClose,
}: {
  eventId: Id<'events'>;
  register: CashRegisterSummary;
  onClose: () => void;
}) {
  const { t } = useTranslation('organizer');
  const id = useId();
  const count = useMutation(api.cashRegisters.count);
  const { run, busy } = useChange();
  const [counted, setCounted] = useState<Counted>({});
  /** Typed instead of counted piece by piece */
  const [typed, setTyped] = useState('');
  const helped = Object.values(counted).some((value) => value.trim());
  const byPieces = countedTotal(counted);
  const amount = helped ? byPieces : typed.trim() ? parseAmount(typed) : undefined;
  const valid = amount !== undefined && amount !== null && amount >= 0;
  const difference = valid ? Math.round((amount - register.expected) * 100) / 100 : 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t('registers.countTitle', { register: register.name })}</DialogTitle>
        </DialogHeader>
        <div className="space-y-5">
          {[
            ['notes', DENOMINATIONS.filter((value) => value >= SMALLEST_NOTE)] as const,
            ['coins', DENOMINATIONS.filter((value) => value < SMALLEST_NOTE)] as const,
          ].map(([kind, values]) => (
            <fieldset key={kind}>
              <legend className="mb-2 text-sm font-semibold">{t(`registers.${kind}`)}</legend>
              <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
                {values.map((value) => (
                  <div key={value} className="flex items-center justify-between gap-2">
                    <Label
                      htmlFor={`${id}-${value}`}
                      className="whitespace-nowrap font-normal tabular-nums"
                    >
                      {name(value)}
                    </Label>
                    <Input
                      id={`${id}-${value}`}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="0"
                      className="h-10 w-16 text-right tabular-nums"
                      aria-invalid={pieces(counted[value]) === undefined || undefined}
                      value={counted[value] ?? ''}
                      onChange={(event) =>
                        setCounted((all) => ({ ...all, [value]: event.target.value }))
                      }
                    />
                  </div>
                ))}
              </div>
            </fieldset>
          ))}
          {!helped && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
              <Label htmlFor={`${id}-sum`}>{t('registers.typeSum')}</Label>
              <Input
                id={`${id}-sum`}
                inputMode="decimal"
                autoComplete="off"
                className="h-10 w-32 text-right tabular-nums"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
              />
            </div>
          )}
          <dl className="divide-y border-y tabular-nums">
            <Line label={t('registers.shouldBe')} value={register.expected} />
            <Line label={t('registers.counted')} value={valid ? amount : undefined} />
            <div
              role="status"
              className="flex items-baseline justify-between gap-3 py-2.5 text-lg font-extrabold"
            >
              <dt>{difference < 0 ? t('registers.short') : t('registers.over')}</dt>
              <dd
                className={cn(
                  valid && difference < 0 && 'text-destructive',
                  valid && difference === 0 && 'text-success-soft-foreground'
                )}
              >
                {!valid
                  ? '–'
                  : difference === 0
                    ? t('registers.exact')
                    : `${formatPrice(Math.abs(difference))} €`}
              </dd>
            </div>
          </dl>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('registers.cancel')}
          </Button>
          <Button
            disabled={!valid || busy}
            loading={busy}
            onClick={() =>
              void run(
                () => count({ eventId, registerId: register._id, amount: amount! }),
                t('registers.countSaved')
              ).then((done) => done && onClose())
            }
          >
            <Coins /> {t('registers.saveCount')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Line({ label, value }: { label: string; value?: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-2.5">
      <dt>{label}</dt>
      <dd className="font-semibold">{value === undefined ? '–' : `${formatPrice(value)} €`}</dd>
    </div>
  );
}
