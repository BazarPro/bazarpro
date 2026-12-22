import type { VendorWithCalculations } from '../../lib/api/types';
import type { VolunteerEntry } from '../../shared/volunteers';

/** Who signed up: the seller's name, or the name typed for someone without an account */
export function entryName(entry: VolunteerEntry, vendors: VendorWithCalculations[]): string {
  if (entry.guest) return entry.guest;
  const vendor = vendors.find((v) => v._id === entry.userId);
  return vendor?.name ?? vendor?.email ?? '–';
}
