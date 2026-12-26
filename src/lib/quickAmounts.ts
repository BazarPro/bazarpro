/** How many amounts are offered next to "exact" */
const OFFERED = 3;

/** What buyers round up to, by the size of the sum: a single euro matters for a book, not for a pram. */
const STEPS: [below: number, steps: number[]][] = [
  [20, [1, 5, 10, 20, 50]],
  [100, [5, 10, 50, 100, 200]],
  [1000, [10, 50, 100, 200, 500]],
  [Infinity, [50, 100, 200, 500, 1000]],
];

/**
 * What a buyer probably hands over for the sum due, in whole euros and always more than the
 * sum: 8, 10, 20 for 7.49 €, 1450, 1500, 1600 for 1430 €. A step that hits the sum itself is
 * left out ("exact" has its own button), so is the odd amount above it: nobody pays 10 € with 11.
 */
export function quickAmounts(due: number): number[] {
  const cents = Math.round(due * 100);
  if (!Number.isFinite(cents) || cents <= 0) return [];
  const steps = STEPS.find(([below]) => due < below)![1];
  const amounts = new Set(
    steps
      .filter((step) => cents % (step * 100) !== 0)
      .map((step) => Math.ceil(cents / (step * 100)) * step)
  );
  // A large sum near a round one, e.g. 200 or 990 €, meets nearly every step at the same
  // amount: one or two more notes on top
  const round = Math.ceil(cents / 5000) * 50;
  for (const note of [50, 100]) if (amounts.size < 2) amounts.add(round + note);
  return [...amounts].sort((a, b) => a - b).slice(0, OFFERED);
}
