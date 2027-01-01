/**
 * An amount typed at the desk, or null while it is not one: "20", "20,5", "20.50",
 * "50 €", "20,-" and "1.000" (a point before three digits groups thousands).
 */
export function parseAmount(input: string): number | null {
  let text = input.replace(/[\s€]/g, '').replace(/,-$/, '');
  if (text.includes(',')) {
    text = text.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
    text = text.replace(/\./g, '');
  }
  if (text === '' || !/^\d+(\.\d{0,2})?$/.test(text)) return null;
  return Number(text);
}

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
