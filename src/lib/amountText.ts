import { parseAmount } from './checkout';

/** What may stand in the field while typing: digits, one separator and up to two decimals */
const TYPEABLE = /^(\d*[.,]?\d{0,2}|\d{1,3}(\.\d{3})+(,\d{0,2})?)$/;

/** Typed text without spaces and "€", or null when it cannot become an amount. */
export function amountText(input: string): string | null {
  const text = input.replace(/[\s€]/g, '');
  return TYPEABLE.test(text) || parseAmount(text) !== null ? text : null;
}

/** The amount in a field, NaN while there is none. */
export function amountValue(text: string): number {
  return parseAmount(text.replace(/^(?=[.,]\d)/, '0')) ?? NaN;
}
