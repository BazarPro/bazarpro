import { ChevronDown, Coins, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api/functions';
import { useOptionalQuery } from '../../lib/api/react';
import type { CashRegisterSummary, Id, RegisterTakings } from '../../lib/api/types';
import { useDisconnected } from '../../lib/offlineMode';
import { cn, formatDateTimeDE, formatPrice } from '../../lib/utils';
import { formatBerlinTime } from '../../shared/berlinTime';
import { Button } from '../ui/button';
import { InfoTip } from '../ui/info-tip';
import { CountDialog } from './CountDialog';
import { RegisterEditDialog } from './RegisterEditDialog';

const euro = (amount: number) => `${amount < -0.005 ? '−' : ''}${formatPrice(Math.abs(amount))} €`;

/**
 * The cash registers of the bazaar: the change money, what each took and paid out, what should
 * be in it now, counting it, and who was at it when. A bazaar without any sees how to enter
 * its change money.
 */
export function RegistersSection({ eventId }: { eventId: Id<'events'> }) {
  const { t } = useTranslation('organizer');
  const summary = useOptionalQuery(api.cashRegisters.getSummary, { eventId });
  const disconnected = useDisconnected();
  const [editing, setEditing] = useState<{ id?: Id<'cashRegisters'> }>();
  const [counting, setCounting] = useState<Id<'cashRegisters'>>();
  if (!summary) return null;
  const { registers, unassigned } = summary;
  const find = (id?: string) => registers.find((register) => register._id === id);
  const toCount = find(counting);
  return (
    <section aria-labelledby="registers-title" data-testid="registers">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id="registers-title" className="flex items-center gap-1 text-xl font-extrabold">
          {t('registers.title')}
          <InfoTip>{t('registers.info')}</InfoTip>
        </h2>
        <Button variant="outline" size="sm" disabled={disconnected} onClick={() => setEditing({})}>
          <Plus /> {t('registers.add')}
        </Button>
      </div>
      {registers.length === 0 ? (
        <p className="border-y py-4 text-muted-foreground">{t('registers.empty')}</p>
      ) : (
        <ul className="divide-y border-y">
          {registers.map((register) => (
            <RegisterRow
              key={register._id}
              register={register}
              disabled={disconnected}
              onEdit={() => setEditing({ id: register._id })}
              onCount={() => setCounting(register._id)}
            />
          ))}
          {unassigned && (
            <li className="py-4">
              <p className="flex items-center gap-1 font-semibold">
                {t('registers.unassigned')} <InfoTip>{t('registers.unassignedInfo')}</InfoTip>
              </p>
              <Figures takings={unassigned} />
            </li>
          )}
        </ul>
      )}
      {editing && (
        <RegisterEditDialog
          eventId={eventId}
          register={find(editing.id)}
          suggestedName={t('registers.number', { number: registers.length + 1 })}
          onClose={() => setEditing(undefined)}
        />
      )}
      {toCount && (
        <CountDialog eventId={eventId} register={toCount} onClose={() => setCounting(undefined)} />
      )}
    </section>
  );
}

function Figures({ takings, float = 0 }: { takings: RegisterTakings; float?: number }) {
  const { t } = useTranslation('organizer');
  const rows = [
    ['float', float],
    ['cash', takings.cash],
    ['fees', takings.fees],
    ['paidOut', -takings.paidOut],
    ['card', takings.card],
  ] as const;
  return (
    <dl className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums text-muted-foreground">
      {rows
        .filter(([key, amount]) => key === 'cash' || Math.abs(amount) > 0.005)
        .map(([key, amount]) => (
          <div key={key} className="flex gap-1.5">
            <dt>{t(`registers.figure.${key}`)}</dt>
            <dd className="font-medium text-foreground">{euro(amount)}</dd>
          </div>
        ))}
    </dl>
  );
}

function RegisterRow({
  register,
  disabled,
  onEdit,
  onCount,
}: {
  register: CashRegisterSummary;
  disabled: boolean;
  onEdit: () => void;
  onCount: () => void;
}) {
  const { t } = useTranslation('organizer');
  const { counted, shifts } = register;
  const difference = counted && Math.round((counted.amount - counted.expected) * 100) / 100;
  const at = shifts[0]?.endedAt === undefined ? shifts[0]?.name : undefined;
  return (
    <li className="space-y-2 py-4" data-testid="register">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-56">
          <p className="flex flex-wrap items-center gap-x-1.5 font-semibold">
            <span className="wrap-anywhere">{register.name}</span>
            {at && <span className="font-normal text-muted-foreground">· {at}</span>}
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              disabled={disabled}
              aria-label={t('registers.editNamed', { register: register.name })}
              onClick={onEdit}
            >
              <Pencil />
            </Button>
          </p>
          <Figures takings={register} float={register.openingFloat} />
        </div>
        <div className="flex items-center gap-4 max-sm:w-full max-sm:justify-between">
          <p className="tabular-nums sm:text-right">
            <span className="block text-xs text-muted-foreground">{t('registers.shouldBe')}</span>
            <span className="block text-lg font-extrabold">{euro(register.expected)}</span>
          </p>
          <Button variant="outline" disabled={disabled} onClick={onCount}>
            <Coins /> {t('registers.count')}
          </Button>
        </div>
      </div>
      {counted && difference !== undefined && (
        <p className="text-sm tabular-nums">
          {t('registers.countedAt', {
            time: formatDateTimeDE(counted.at),
            amount: formatPrice(counted.amount),
          })}
          {' · '}
          <span
            className={cn(
              'font-semibold',
              difference === 0 ? 'text-success-soft-foreground' : 'text-warning-soft-foreground'
            )}
          >
            {difference === 0
              ? t('registers.exact')
              : t(difference > 0 ? 'registers.overBy' : 'registers.shortBy', {
                  amount: formatPrice(Math.abs(difference)),
                })}
          </span>
        </p>
      )}
      {shifts.length > 1 && (
        <details className="group text-sm">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
            {t('registers.shifts', { count: shifts.length })}
          </summary>
          <ul className="mt-1 space-y-1 pl-5 tabular-nums">
            {shifts.map((shift) => (
              <li key={shift.startedAt} className="flex flex-wrap justify-between gap-x-4">
                <span className="min-w-0 wrap-anywhere">
                  {shift.name ?? t('cashiers.deleted')}{' '}
                  <span className="text-muted-foreground">
                    {shift.endedAt === undefined
                      ? t('registers.since', { time: formatBerlinTime(shift.startedAt) })
                      : t('live.range', {
                          from: formatBerlinTime(shift.startedAt),
                          to: formatBerlinTime(shift.endedAt),
                        })}
                  </span>
                </span>
                <span>
                  {euro(shift.taken)} · {t('cashiers.purchases', { count: shift.purchases })}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}
