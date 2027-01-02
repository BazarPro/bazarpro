import { describe, expect, it } from 'vitest';
import { cashPieces, piecesText, splitCash } from './cashPieces';

const inCents = (pieces: { value: number; number: number }[]) =>
  pieces.reduce((sum, { value, number }) => sum + value * number, 0);

describe('notes and coins for the envelopes', () => {
  it('takes the fewest, no note above 50 €', () => {
    expect(splitCash(188.88)).toEqual([
      { value: 5000, number: 3 },
      { value: 2000, number: 1 },
      { value: 1000, number: 1 },
      { value: 500, number: 1 },
      { value: 200, number: 1 },
      { value: 100, number: 1 },
      { value: 50, number: 1 },
      { value: 20, number: 1 },
      { value: 10, number: 1 },
      { value: 5, number: 1 },
      { value: 2, number: 1 },
      { value: 1, number: 1 },
    ]);
    for (const amount of [0.29, 4.35, 1.1, 57.99, 1234.56]) {
      expect(inCents(splitCash(amount))).toBe(Math.round(amount * 100));
    }
  });

  it('adds up each envelope, not the sum: 2 × 30 € needs no 50', () => {
    expect(cashPieces([{ amount: 30 }, { amount: 30 }])).toEqual([
      { value: 2000, number: 2 },
      { value: 1000, number: 2 },
    ]);
    expect(cashPieces([])).toEqual([]);
  });

  it('names them', () => {
    expect([5000, 100, 20].map(piecesText)).toEqual(['50 €', '1 €', '20 ct']);
  });
});
