import type { FilePayment, Payout, PayoutOverview, TransferFile } from './api/types';

/** Payouts with their number and sum, added up in cents. */
export interface PayoutSelection {
  payouts: Payout[];
  count: number;
  total: number;
}

function selection(payouts: Payout[]): PayoutSelection {
  const cents = payouts.reduce((sum, payout) => sum + Math.round(payout.amount * 100), 0);
  return { payouts, count: payouts.length, total: cents / 100 };
}

type Overview = Pick<PayoutOverview, 'payouts'>;

/**
 * The open payouts in cash by seller number: the one selection behind the envelope labels and
 * the signature list (#429), so both have the same people in the same order. Without who is
 * paid already, gets a transfer or has not chosen yet.
 */
export function openCashPayouts(overview: Overview): PayoutSelection {
  return selection(overview.payouts.filter((payout) => payout.group === 'cash'));
}

/** What the next file for the bank holds; `again`: also who was in an earlier one (#421). */
export function openTransfers(overview: Overview, again: boolean): PayoutSelection {
  return selection(
    overview.payouts.filter((payout) => payout.group === 'transfer' && (again || !payout.inFile))
  );
}

/** Who has not said how to get the money, or whose bank details cannot be used. */
export function undecidedPayouts(overview: Overview): PayoutSelection {
  return selection(
    overview.payouts.filter(({ group }) => group === 'missing' || group === 'invalid')
  );
}

export function paidPayouts(overview: Overview): PayoutSelection {
  return selection(overview.payouts.filter((payout) => payout.group === 'paid'));
}

/** Whose payout is no longer what the file for the bank says, e.g. after a late sale. */
export function changedSinceFile(overview: Overview): Payout[] {
  return overview.payouts.filter(
    ({ group, inFile, amount, exportedAmount }) =>
      group === 'transfer' &&
      inFile &&
      exportedAmount !== undefined &&
      Math.abs(amount - exportedAmount) > 0.005
  );
}

/** The payments of a file for the bank in one state, with their sum. */
export function paymentsOf(file: TransferFile, state: FilePayment['state']) {
  const payments = file.payments.filter((payment) => payment.state === state);
  const cents = payments.reduce((sum, payment) => sum + Math.round(payment.amount * 100), 0);
  return { payments, count: payments.length, total: cents / 100 };
}

export type FileStatus = 'open' | 'partly' | 'booked' | 'discarded';

/** What became of a file: the bank has it, it was booked (all or some), or it never went out. */
export function fileStatus(file: TransferFile): FileStatus {
  const states = new Set(file.payments.map((payment) => payment.state));
  if (states.has('open')) return 'open';
  if (!states.has('booked')) return 'discarded';
  return states.has('released') ? 'partly' : 'booked';
}
