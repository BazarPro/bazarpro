import { useOwnSlots } from '../../../components/slots/useOwnSlots';
import type { MyBazaar } from '../../../hooks/useMyBazaars';
import { api } from '../../../lib/api/functions';
import { useOptionalQuery } from '../../../lib/api/react';
import { resolveEventFeatures } from '../../../shared/eventFeatures';

type OpenSetting = 'payout' | 'slots';

/** What the team still waits for from the seller: how they want their money, and their times. */
export function useOpenSettings(
  { event, seller, exclusion }: MyBazaar,
  /** Without items nobody gets money */
  itemCount: number | undefined
): OpenSetting[] {
  const { bankTransfer } = resolveEventFeatures(event);
  const payout = useOptionalQuery(
    api.payouts.getMine,
    seller && bankTransfer ? { eventId: event._id } : 'skip'
  );
  const slots = useOwnSlots(event, seller && !exclusion);
  const open: OpenSetting[] = [];
  // An account that cannot be read any more is as good as none
  if (
    itemCount !== 0 &&
    payout &&
    !payout.locked &&
    payout.method !== 'cash' &&
    !payout.account
  ) {
    open.push('payout');
  }
  if (slots.some(({ booked, open: free }) => !booked && free.some((slot) => slot.free > 0))) {
    open.push('slots');
  }
  return open;
}
