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

/**
 * Whether to compare name and address with the ID card before the first item is taken in.
 * Not for a seller the team entered itself: it had the card in front of it. Only their
 * address may still be missing.
 */
export const needsIdCheck = (seller: VendorWithCalculations | null | undefined): boolean =>
  seller?.detailsRecorded === false && (!seller.managedByEventId || lacksAddress(seller));

/** "Müller  and "muller" are the same, however it was typed at the desk */
const plain = (text: string | null | undefined) =>
  (text ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Sellers of the bazaar who may be the person just typed in: the same name or mail address. */
export function sameSellers(
  vendors: readonly VendorWithCalculations[] | undefined,
  person: { firstName: string; lastName: string; contactEmail: string }
): VendorWithCalculations[] {
  const [first, last, mail] = [person.firstName, person.lastName, person.contactEmail].map(plain);
  const name = first && last && `${first} ${last}`;
  if (!name && !mail) return [];
  return (vendors ?? []).filter(
    (vendor) =>
      (name &&
        [vendor.name, `${vendor.firstName ?? ''} ${vendor.lastName ?? ''}`].some(
          (known) => plain(known) === name
        )) ||
      (mail && [vendor.email, vendor.contactEmail].some((known) => plain(known) === mail))
  );
}

/** "Erika Maria Muster", typed into a search: the last word is the last name. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const words = name.trim().split(/\s+/);
  return words.length > 1
    ? { firstName: words.slice(0, -1).join(' '), lastName: words.at(-1)! }
    : { firstName: words[0] ?? '', lastName: '' };
}
