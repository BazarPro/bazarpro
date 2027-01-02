import { DENOMINATIONS } from '../components/registers/countMoney';
import type { Payout } from './api/types';

/** Notes and coins, the largest first; in cents */
export interface Pieces {
  value: number;
  number: number;
}

/** Larger notes are hard to get and nobody likes them */
const LARGEST_NOTE = 5000;
const USED = DENOMINATIONS.filter((value) => value <= LARGEST_NOTE);

/** The fewest notes and coins for an amount in €. */
export function splitCash(amount: number): Pieces[] {
  let cents = Math.round(amount * 100);
  const pieces: Pieces[] = [];
  for (const value of USED) {
    const number = Math.floor(cents / value);
    if (number > 0) pieces.push({ value, number });
    cents -= number * value;
  }
  return pieces;
}

/** What all envelopes need together, so that every one can be filled exactly. */
export function cashPieces(payouts: Pick<Payout, 'amount'>[]): Pieces[] {
  const numbers = new Map<number, number>();
  for (const { amount } of payouts) {
    for (const { value, number } of splitCash(amount)) {
      numbers.set(value, (numbers.get(value) ?? 0) + number);
    }
  }
  return USED.filter((value) => numbers.has(value)).map((value) => ({
    value,
    number: numbers.get(value)!,
  }));
}

/** "50 €" or "20 ct" */
export const piecesText = (value: number) => (value >= 100 ? `${value / 100} €` : `${value} ct`);
