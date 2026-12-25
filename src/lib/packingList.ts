import type { TeamReservation } from './api/types';

/** Still held for the person, in the order of the storage places. */
export function itemsToPack(reservation: TeamReservation): TeamReservation['items'] {
  return reservation.items
    .filter((item) => !item.releasedAs)
    .sort(
      (a, b) =>
        (a.locationLabel ?? '').localeCompare(b.locationLabel ?? '', undefined, {
          numeric: true,
        }) ||
        (a.sellerNumber ?? 0) - (b.sellerNumber ?? 0) ||
        a.title.localeCompare(b.title)
    );
}
