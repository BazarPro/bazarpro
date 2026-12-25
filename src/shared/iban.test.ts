import { describe, expect, it } from 'vitest';
import { formatIban, isIban, plainIban } from './iban';

describe('isIban', () => {
  it.each([
    'DE89370400440532013000',
    'de89 3704 0044 0532 0130 00',
    'AT61 1904 3002 3457 3201',
    'CH93 0076 2011 6238 5295 7',
    // Letters in the account number
    'FR14 2004 1010 0505 0001 3M02 606',
  ])('takes %s', (iban) => expect(isIban(iban)).toBe(true));

  it.each([
    ['', 'nothing'],
    ['DE', 'only the country'],
    ['DE88370400440532013000', 'a wrong digit'],
    ['DE89370400440532010300', 'swapped digits'],
    ['DE8937040044053201300', 'too short'],
    ['DE893704004405320130000', 'too long'],
    ['US89370400440532013000', 'a country outside of SEPA'],
    ['DE89-3704-0044-0532-0130-00', 'other characters'],
  ])('refuses "%s": %s', (iban) => expect(isIban(iban)).toBe(false));
});

it('writes an IBAN in groups of four and back', () => {
  expect(formatIban('de89370400440532013000')).toBe('DE89 3704 0044 0532 0130 00');
  expect(formatIban('DE89 3704')).toBe('DE89 3704');
  expect(plainIban(' de89 3704 0044 0532 0130 00 ')).toBe('DE89370400440532013000');
});
