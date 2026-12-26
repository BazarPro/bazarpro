import type { TFunction } from 'i18next';
import { dateLocale } from '../i18n/format';
import { reservationsEndTooEarly } from '../shared/eventFeatures';
import { localTime } from './eventDates';

/** The fields of the event form that decide it; times as the inputs hold them */
export interface ReservationForm {
  startDate?: string;
  endDate?: string;
  features?: {
    reservations?: boolean;
    publicCatalog?: boolean;
    directSale?: boolean;
    reservationsEndAt?: string;
    reservationsPickupUntil?: string;
    extraDates?: { kind?: string; start: string }[];
  };
  sellerLogistics?: { dropoffStart?: string; dropoffOff?: boolean };
}

/**
 * Why nobody can reserve anything with the times in the form, undefined when somebody can.
 * A warning only: the team may take items in before the drop-off.
 */
export function reservationTimesProblem(
  { startDate, endDate, features = {}, sellerLogistics }: ReservationForm,
  t: TFunction<'organizer'>
): string | undefined {
  if (!features.publicCatalog || features.directSale) return undefined;
  const time = (value?: string) => {
    const at = localTime(value);
    return Number.isFinite(at) ? at : undefined;
  };
  const [start, end] = [time(startDate), time(endDate)];
  if (start === undefined || end === undefined) return undefined;
  const dropoffs = [
    sellerLogistics?.dropoffOff ? undefined : sellerLogistics?.dropoffStart,
    ...(features.extraDates ?? []).map((date) => (date.kind === 'dropoff' ? date.start : '')),
  ].flatMap((value) => time(value) ?? []);
  const early = reservationsEndTooEarly({
    startDate: start,
    endDate: end,
    features: {
      reservations: features.reservations,
      reservationsEndAt: time(features.reservationsEndAt),
      reservationsPickupUntil: time(features.reservationsPickupUntil),
    },
    sellerLogistics: { dropoffStart: dropoffs.length > 0 ? Math.min(...dropoffs) : undefined },
  });
  if (!early) return undefined;
  const text = (at: number) =>
    new Date(at).toLocaleString(dateLocale(), {
      weekday: 'short',
      day: 'numeric',
      month: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  return early.dropoffStart === undefined
    ? t('reservationTimes.beforeStart', { end: text(early.closesAt) })
    : t('reservationTimes.beforeDropoff', {
        end: text(early.closesAt),
        dropoff: text(early.dropoffStart),
      });
}
