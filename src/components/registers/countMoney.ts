/** Euro notes and coins in cents, the largest first */
export const DENOMINATIONS = [
  20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1,
] as const;
export type Denomination = (typeof DENOMINATIONS)[number];
export const SMALLEST_NOTE = 500;

export type Counted = Partial<Record<Denomination, string>>;

/** The number typed for a kind of note or coin; undefined when it is none */
export function pieces(text: string | undefined): number | undefined {
  const value = (text ?? '').trim();
  if (!value) return 0;
  return /^\d{1,5}$/.test(value) ? Number(value) : undefined;
}

/** The sum in €; undefined while a field holds no number */
export function countedTotal(counted: Counted): number | undefined {
  let cents = 0;
  for (const value of DENOMINATIONS) {
    const number = pieces(counted[value]);
    if (number === undefined) return undefined;
    cents += number * value;
  }
  return cents / 100;
}
