import { useEffect, useRef } from 'react';
import { Input } from '../../../../components/ui/input';
import { cn } from '../../../../lib/utils';

const CODE_LENGTH = 6;

/**
 * The code of a mail: digits only, so phones open the number pad and offer the code
 * themselves. Spaces of a copied code are dropped. `submitWhenComplete` sends the form
 * with the last digit.
 */
export function CodeInput({
  value,
  onChange,
  submitWhenComplete,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & {
  value: string;
  onChange: (code: string) => void;
  submitWhenComplete?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  // Only what was typed or pasted, not a code from the link in the mail
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current) return;
    typed.current = false;
    if (submitWhenComplete && value.length === CODE_LENGTH) input.current?.form?.requestSubmit();
  }, [value, submitWhenComplete]);

  return (
    <Input
      ref={input}
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      value={value}
      onChange={(event) => {
        const code = event.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH);
        typed.current = code !== value;
        onChange(code);
      }}
      className={cn(
        'h-14 text-center text-2xl font-bold tracking-[0.5em] placeholder:text-sm placeholder:font-normal placeholder:tracking-normal',
        className
      )}
      required
      {...props}
    />
  );
}
