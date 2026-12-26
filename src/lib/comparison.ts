import type { SalesComparison } from './api/types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Longer than any day of selling: the bazaar goes over a night */
const OVERNIGHT = 16 * HOUR;
/** Opening hours that differ less do not matter for the final figures */
const SIMILAR = 30 * MINUTE;

/** More or less than back then in whole percent; none where there was nothing before. */
export function percentChange(current: number, earlier: number): number | undefined {
  if (earlier <= 0) return undefined;
  return Math.round(((current - earlier) / earlier) * 100);
}

export type ComparisonNote = 'noSales' | 'earlierOver' | 'length' | 'days' | 'purchasesUnknown';

/** What to know before reading the comparison: missing data, periods that differ (#448). */
export function comparisonNotes({
  asOf,
  current,
  earlier,
  earlierFinal,
}: Pick<SalesComparison, 'asOf' | 'current' | 'earlier' | 'earlierFinal'>): ComparisonNote[] {
  if ((earlierFinal ?? earlier.sales).items === 0) return ['noSales'];
  const notes: ComparisonNote[] = [];
  const running = current.until !== undefined;
  const elapsed = asOf - current.startDate;
  const [length, earlierLength] = [current, earlier].map(
    (event) => event.endDate - event.startDate
  );
  const overnight = Math.max(length, earlierLength) > OVERNIGHT;
  if (running && elapsed > earlierLength) notes.push('earlierOver');
  if (overnight && (!running || elapsed > OVERNIGHT)) notes.push('days');
  else if (!running && Math.abs(length - earlierLength) >= SIMILAR) notes.push('length');
  if (current.sales.unassignedItems > 0 || earlier.sales.unassignedItems > 0)
    notes.push('purchasesUnknown');
  return notes;
}

/** Whole minutes since the start, for "60 Minuten nach Verkaufsbeginn". */
export const minutesSince = (start: number, now: number) =>
  Math.max(0, Math.floor((now - start) / MINUTE));
