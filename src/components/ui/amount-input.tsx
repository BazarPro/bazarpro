import { useState, type ComponentProps } from 'react';
import { useController, useFormContext } from 'react-hook-form';
import { amountText, amountValue } from '../../lib/amountText';
import { dateLocale } from '../../i18n/format';
import { Input } from './input';

function format(value: unknown, decimals: number): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  return value.toLocaleString(dateLocale(), {
    useGrouping: false,
    minimumFractionDigits: Number.isInteger(value) ? 0 : decimals,
    maximumFractionDigits: 2,
  });
}

const same = (a: unknown, b: unknown) =>
  Object.is(a, b) || (Number.isNaN(a ?? NaN) && Number.isNaN(b ?? NaN));

/**
 * An amount of a form, typed with a comma or a point. Not `type="number"`: there the
 * browser's language picks the separator, and an English one makes 1250 of "12,50".
 * Empty is `empty` (NaN), as the number fields of the forms have it.
 */
export function AmountInput({
  name,
  empty = NaN,
  decimals = 2,
  ...props
}: Omit<ComponentProps<typeof Input>, 'type' | 'value' | 'onChange' | 'onBlur' | 'ref'> & {
  name: string;
  empty?: number | null;
  /** Decimals a broken number shows at least: 2 for money, 0 for percentages */
  decimals?: number;
}) {
  const { control } = useFormContext();
  const { field } = useController({ name, control });
  const [typed, setTyped] = useState({ text: format(field.value, decimals), value: field.value });
  // Changed from outside, e.g. a loaded item or a reset form
  const text = same(typed.value, field.value) ? typed.text : format(field.value, decimals);

  return (
    <Input
      inputMode="decimal"
      autoComplete="off"
      {...props}
      type="text"
      name={field.name}
      ref={field.ref}
      value={text}
      onChange={(event) => {
        const next = amountText(event.target.value);
        if (next === null) return;
        const value = next === '' ? empty : amountValue(next);
        setTyped({ text: next, value });
        field.onChange(value);
      }}
      onBlur={() => {
        setTyped({ text: format(field.value, decimals), value: field.value });
        field.onBlur();
      }}
    />
  );
}
