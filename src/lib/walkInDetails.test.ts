import { describe, expect, it } from 'vitest';
import type { VendorWithCalculations } from './api/types';
import { sameSellers, splitName } from './walkInDetails';

const seller = (rest: object) => rest as unknown as VendorWithCalculations;
const JOERG = seller({ _id: 'a', name: 'Jörg Müller', email: 'joerg@example.de' });
const NAMELESS = seller({ _id: 'b', name: undefined, contactEmail: 'Anna@Example.de' });
const who = (firstName: string, lastName: string, contactEmail = '') => ({
  firstName,
  lastName,
  contactEmail,
});

describe('sameSellers', () => {
  it('finds the same name however it was typed', () => {
    expect(sameSellers([JOERG, NAMELESS], who(' jörg', 'MÜLLER '))).toEqual([JOERG]);
    expect(sameSellers([JOERG], who('Jorg', 'Muller'))).toEqual([JOERG]);
    expect(sameSellers([JOERG], who('Jörg', 'Maier'))).toEqual([]);
  });

  it('finds the same mail address, of an account or noted at the table', () => {
    expect(sameSellers([JOERG, NAMELESS], who('', '', 'anna@example.de'))).toEqual([NAMELESS]);
    expect(sameSellers([JOERG], who('J.', 'M.', 'JOERG@example.de'))).toEqual([JOERG]);
  });

  it('says nothing before there is a whole name', () => {
    expect(sameSellers([JOERG, NAMELESS], who('Jörg', ''))).toEqual([]);
    expect(sameSellers(undefined, who('Jörg', 'Müller'))).toEqual([]);
  });
});

it('splits a searched name into first and last name', () => {
  expect(splitName(' Anna  Lena Beispiel ')).toEqual({
    firstName: 'Anna Lena',
    lastName: 'Beispiel',
  });
  expect(splitName('Anna')).toEqual({ firstName: 'Anna', lastName: '' });
});
