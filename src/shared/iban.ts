import LENGTHS from './ibanLengths.json';

/**
 * Checking IBANs while typing (#421). The backend checks the same again with the same table
 * of lengths (backend/src/modules/sepa.rs), which holds every country that takes part in SEPA.
 */

/** "de89 3704 …" as "DE893704…" */
export function plainIban(text: string): string {
  return text.replace(/\s/g, '').toUpperCase();
}

/** "DE89 3704 0044 …", in groups of four as on the bank card */
export function formatIban(text: string): string {
  return plainIban(text)
    .replace(/(.{4})/g, '$1 ')
    .trim();
}

/** Country, length and check digits (ISO 7064 mod 97-10) are right. */
export function isIban(text: string): boolean {
  const iban = plainIban(text);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return false;
  if ((LENGTHS as Record<string, number>)[iban.slice(0, 2)] !== iban.length) return false;
  let rest = 0;
  for (const char of iban.slice(4) + iban.slice(0, 4)) {
    const value = parseInt(char, 36);
    rest = (rest * (value > 9 ? 100 : 10) + value) % 97;
  }
  return rest === 1;
}

/** Something the bank can read as a name */
export function isHolder(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/** Both are filled in and the IBAN has no typo. */
export function isAccountComplete({ holder, iban }: { holder: string; iban: string }): boolean {
  return isHolder(holder) && isIban(iban);
}
