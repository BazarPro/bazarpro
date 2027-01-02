import { expect, it } from 'vitest';
import { countedTotal, pieces } from './countMoney';

it('adds notes and coins without rounding errors', () => {
  expect(countedTotal({ 5000: '2', 10: '3', 1: '7' })).toBe(100.37);
  expect(countedTotal({})).toBe(0);
});

it('has no sum while something is no number', () => {
  expect(countedTotal({ 5000: '2', 10: 'x' })).toBeUndefined();
  expect(pieces('-1')).toBeUndefined();
  expect(pieces(' 12 ')).toBe(12);
});
