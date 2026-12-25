import { expect, it } from 'vitest';
import { pickupPassUrl, pickupTokenFromCode } from './pickupPass';

it('reads the pass from its own link and from nothing else', () => {
  expect(pickupTokenFromCode(pickupPassUrl('aB3-_x'))).toBe('aB3-_x');
  expect(pickupTokenFromCode(' https://basar.example.org/pickup/abc/?utm=1 ')).toBe('abc');
  for (const code of [
    'https://bazarpro.de/products/view/abc',
    'https://bazarpro.de/pickup/',
    'https://bazarpro.de/x/pickup/abc',
    'bazarpro://user/abc',
    'abc',
  ]) {
    expect(pickupTokenFromCode(code), code).toBeNull();
  }
});
