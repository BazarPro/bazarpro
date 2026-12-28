import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Id } from '../../lib/api/types';
import { chooseRegister, useCashRegister } from '../../lib/cashRegister';
import { cn } from '../../lib/utils';
import { NativeSelect } from '../ui/native-select';

/** Which register the cash comes from or goes into; only where there are several */
export function RegisterSelect({
  eventId,
  className,
}: {
  eventId: Id<'events'>;
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const { registers, several, current } = useCashRegister(eventId);
  const id = useId();
  if (!several) return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-sm', className)}>
      <label htmlFor={id} className="text-muted-foreground">
        {t('registers.from')}
      </label>
      <NativeSelect
        id={id}
        className="w-auto min-w-40"
        value={current?._id ?? ''}
        onChange={(event) =>
          chooseRegister(eventId, (event.target.value || null) as Id<'cashRegisters'> | null)
        }
      >
        <option value="">{t('registers.none')}</option>
        {registers.map((register) => (
          <option key={register._id} value={register._id}>
            {register.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
