import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Id } from '../../lib/api/types';
import { chooseRegister, useCashRegister } from '../../lib/cashRegister';
import { cn } from '../../lib/utils';
import { NativeSelect } from '../ui/native-select';

/** Which register the cash comes from or goes into; only where there are several */
export function RegisterSelect({
  eventId,
  collecting = false,
  className,
}: {
  eventId: Id<'events'>;
  /** The seller pays: the money goes into the register */
  collecting?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const { registers, several, current } = useCashRegister(eventId, { use: 'payout' });
  const id = useId();
  if (!several) return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-sm', className)}>
      <label htmlFor={id} className="text-muted-foreground">
        {t(collecting ? 'registers.into' : 'registers.from')}
      </label>
      <NativeSelect
        id={id}
        className="w-auto min-w-44 font-semibold"
        // Without it the payout would be missing from a register nobody finds later
        aria-invalid={!current}
        value={current?._id ?? ''}
        onChange={(event) =>
          chooseRegister(
            eventId,
            (event.target.value || null) as Id<'cashRegisters'> | null,
            'payout'
          )
        }
      >
        {!current && <option value="">{t('registers.choose')}</option>}
        {registers.map((register) => (
          <option key={register._id} value={register._id}>
            {register.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
