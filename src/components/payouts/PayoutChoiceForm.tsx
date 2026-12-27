import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { BankAccount, PayoutMethod } from '../../lib/api/types';
import { isAccountComplete, plainIban } from '../../shared/iban';
import { Button } from '../ui/button';
import { Label } from '../ui/label';
import { RadioGroup, RadioGroupItem } from '../ui/radio-group';
import { BankAccountFields } from './BankAccountFields';

export interface PayoutChoice {
  method: PayoutMethod;
  account?: BankAccount;
}

/** Transfer or cash, with the bank account below the transfer. */
export function PayoutChoiceForm({
  method: initialMethod,
  account: initialAccount,
  onSave,
  onCancel,
  label,
  blocked = false,
}: {
  method?: PayoutMethod;
  account: BankAccount;
  /** Shows its own errors */
  onSave: (choice: PayoutChoice) => Promise<void>;
  onCancel?: () => void;
  /** For the team; without it the form speaks to the seller */
  label?: string;
  /** Something has to be confirmed first */
  blocked?: boolean;
}) {
  const { t } = useTranslation(['organizer', 'common']);
  const id = useId();
  const [method, setMethod] = useState(initialMethod);
  const [account, setAccount] = useState(initialAccount);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // The dialogs open from pages that are forms themselves
    event.stopPropagation();
    if (!method) return;
    if (method === 'transfer' && !isAccountComplete(account)) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    try {
      await onSave(
        method === 'cash'
          ? { method }
          : {
              method,
              account: { holder: account.holder.trim(), iban: plainIban(account.iban) },
            }
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <RadioGroup
        value={method ?? ''}
        onValueChange={(value) => setMethod(value as PayoutMethod)}
        aria-label={label ?? t('payoutChoice.title')}
        className="gap-2 sm:grid-cols-2 sm:gap-4"
        disabled={saving}
      >
        {(['transfer', 'cash'] as const).map((option) => (
          <Label
            key={option}
            htmlFor={`${id}-${option}`}
            className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5"
          >
            <RadioGroupItem id={`${id}-${option}`} value={option} className="mt-0.5" />
            <span>
              <span className="block font-medium">{t(`payoutChoice.${option}`)}</span>
              <span className="block text-xs text-muted-foreground">
                {t(`payoutChoice.${option}Text`)}
              </span>
            </span>
          </Label>
        ))}
      </RadioGroup>
      {method === 'transfer' && (
        <BankAccountFields
          value={account}
          onChange={setAccount}
          showErrors={showErrors}
          disabled={saving}
        />
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
            {t('actions.cancel', { ns: 'common' })}
          </Button>
        )}
        <Button type="submit" disabled={!method || saving || blocked}>
          {t(saving ? 'actions.saving' : 'actions.save', { ns: 'common' })}
        </Button>
      </div>
    </form>
  );
}
