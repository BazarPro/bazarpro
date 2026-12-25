import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { BankAccount } from '../../lib/api/types';
import { formatIban, isHolder, isIban, plainIban } from '../../shared/iban';
import { FieldError } from '../ui/field-error';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

/** `MAX_NAME` in backend/src/modules/sepa.rs, as the banks take it */
const MAX_HOLDER = 70;

/** Holder and IBAN of a bank account; what is wrong shows once `showErrors` is set. */
export function BankAccountFields({
  value,
  onChange,
  showErrors,
  disabled,
}: {
  value: BankAccount;
  onChange: (value: BankAccount) => void;
  showErrors: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation('organizer');
  const id = useId();
  const holderError =
    showErrors && !isHolder(value.holder) ? t('payoutChoice.holderError') : undefined;
  const ibanError =
    showErrors && !isIban(value.iban)
      ? t(plainIban(value.iban) ? 'payoutChoice.ibanError' : 'payoutChoice.ibanMissing')
      : undefined;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="min-w-0 space-y-2">
        <Label htmlFor={`${id}-holder`}>{t('payoutChoice.holder')}</Label>
        <Input
          id={`${id}-holder`}
          autoComplete="name"
          maxLength={MAX_HOLDER}
          value={value.holder}
          disabled={disabled}
          aria-invalid={!!holderError}
          aria-describedby={holderError ? `${id}-holder-error` : undefined}
          onChange={(event) => onChange({ ...value, holder: event.target.value })}
        />
        <FieldError id={`${id}-holder-error`}>{holderError}</FieldError>
      </div>
      <div className="min-w-0 space-y-2">
        <Label htmlFor={`${id}-iban`}>{t('payoutChoice.iban')}</Label>
        <Input
          id={`${id}-iban`}
          className="tabular-nums"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="DE00 0000 0000 0000 0000 00"
          value={value.iban}
          disabled={disabled}
          aria-invalid={!!ibanError}
          aria-describedby={ibanError ? `${id}-iban-error` : undefined}
          onChange={(event) => onChange({ ...value, iban: event.target.value })}
          // Grouped once typed: while typing it would move the cursor
          onBlur={() => onChange({ ...value, iban: formatIban(value.iban) })}
        />
        <FieldError id={`${id}-iban-error`}>{ibanError}</FieldError>
      </div>
    </div>
  );
}
