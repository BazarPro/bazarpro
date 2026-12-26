import type { VendorWithCalculations } from './api/types';

/**
 * A seller without an account whose address the proof of this bazaar still needs (#473);
 * the backend takes nothing in from them until it is there. Everyone else gave the address
 * in their profile.
 */
export const lacksAddress = (seller: VendorWithCalculations | null | undefined): boolean =>
  !!seller?.managedByEventId &&
  seller.detailsRecorded === false &&
  ![seller.street, seller.zipCode, seller.city].every((part) => part?.trim());
