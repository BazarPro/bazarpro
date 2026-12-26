import {
  berlinDayAt,
  berlinOffsetHours,
  berlinStartOfDay,
  formatBerlinDate,
  formatBerlinRange,
  formatBerlinTime,
} from './berlinTime';
import type { Locale } from './constants';
import {
  resolveEventFeatures,
  sellerDates,
  type SellerTimes,
  type StoredEventFeatures,
} from './eventFeatures';

/**
 * Bookable time slots of a bazaar (#427), backend/src/modules/slots.rs. The dates that are
 * only announced are `features.extraDates` (#422); a bazaar page lists both (`schedule`).
 */

export const SLOT_PURPOSES = ['entry', 'dropoff', 'pickup'] as const;
export type SlotPurpose = (typeof SLOT_PURPOSES)[number];

/** Like the limits of the backend */
export const MAX_SLOTS = 200;
export const MAX_SLOT_CAPACITY = 999;
export const MAX_SLOT_PERSONS = 5;

export interface SlotTimes {
  start: number;
  end: number;
}

interface Slot extends SlotTimes {
  _id: string;
  purpose: SlotPurpose;
}

/** What everybody sees */
export interface OpenSlot extends Slot {
  free: number;
}

/** The seller's own booking */
export interface OwnSlotBooking {
  _id: string;
  slotId: string;
  purpose: SlotPurpose;
  arrived: boolean;
}

export interface SlotEvent {
  _id: string;
  title: string;
  place: string;
  startDate: number;
  endDate: number;
}

/** What the link in the mail to a visitor opens */
export interface SlotReservation extends SlotTimes {
  name: string;
  places: number;
  /** Missing until the link in the mail confirmed the reservation */
  code?: string | undefined;
  /** Until when the place is held for whoever has not confirmed yet */
  confirmBy?: number | undefined;
  arrived: boolean;
  event: SlotEvent;
}

/** What the team sees; the numbers count places, `bookings` and `unreachable` bookings */
export interface TeamSlot extends Slot {
  capacity: number;
  taken: number;
  arrived: number;
  bookings: number;
  /** Bookings without an address: nobody tells these people when the slot changes */
  unreachable: number;
}

export interface Attendee extends SlotTimes {
  _id: string;
  slotId: string;
  purpose: SlotPurpose;
  name: string;
  sellerNumber?: number;
  places: number;
  arrivedAt?: number;
  /** Until when the place is held for an address nobody confirmed yet */
  confirmBy?: number;
}

type SlotLabel = 'entry' | 'dropoff' | 'pickup' | 'setup' | 'teardown';

/** With direct sale the sellers set up and take down their stand instead (#299) */
export function slotLabel(purpose: SlotPurpose, directSale: boolean): SlotLabel {
  if (!directSale || purpose === 'entry') return purpose;
  return purpose === 'dropoff' ? 'setup' : 'teardown';
}

/** The QR code of a visitor's reservation; sellers show their ID instead */
const QR_PREFIX = 'slot:';
export const slotQrValue = (code: string) => QR_PREFIX + code;
/** The code in a scanned QR code of a reservation, null for any other */
export const slotCodeOf = (scanned: string): string | null =>
  scanned.startsWith(QR_PREFIX) ? scanned.slice(QR_PREFIX.length) : null;

// --- times on the clock in Berlin, whatever time zone the browser is in

/** "2026-10-18" and "09:00", as date and time fields hold them */
export function berlinInput(timestamp: number): { day: string; time: string } {
  const clock = new Date(timestamp + berlinOffsetHours(timestamp) * 3_600_000).toISOString();
  return { day: clock.slice(0, 10), time: clock.slice(11, 16) };
}

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

/** NaN while a field is empty */
export function berlinTimestamp(day: string, time: string, moreMinutes = 0): number {
  const noon = Date.parse(`${day}T12:00:00Z`);
  const minutes = minutesOf(time) + moreMinutes;
  return Number.isNaN(noon) || Number.isNaN(minutes) ? NaN : berlinDayAt(noon, 0, minutes);
}

/** Back-to-back slots that fit into the window; a shorter rest at the end is left out. */
export function generateSlots(day: string, from: string, to: string, every: number): SlotTimes[] {
  const total = minutesOf(to) - minutesOf(from);
  if (Number.isNaN(berlinTimestamp(day, from)) || !(every > 0) || !(total > 0)) return [];
  const slots = Array.from({ length: Math.floor(total / every) }, (_, index) => ({
    start: berlinTimestamp(day, from, index * every),
    end: berlinTimestamp(day, from, (index + 1) * every),
  }));
  // In the night the clocks change an hour is missing
  return slots.filter(({ start, end }) => start < end);
}

export function slotsOverlap(a: SlotTimes, b: SlotTimes): boolean {
  return a.start < b.end && b.start < a.end;
}

export interface ScheduledEvent {
  startDate: number;
  endDate: number;
  features?: StoredEventFeatures;
  sellerLogistics?: SellerTimes;
}

/**
 * The window the organizer most likely wants slots for: the first date entered for this
 * purpose without any yet, else the day after the last slot.
 */
export function suggestWindow(
  event: ScheduledEvent,
  purpose: SlotPurpose,
  existing: readonly SlotTimes[] = []
) {
  const hour = 3_600_000;
  const { startDate, endDate } = event;
  const entered = (purpose === 'entry' ? [] : sellerDates(event, purpose)).map(
    ({ start, end }) => ({ start, end: end ?? (purpose === 'dropoff' ? startDate : start + hour) })
  );
  const entries = resolveEventFeatures(event).extraDates?.filter(({ kind }) => kind === 'entry');
  const usual = {
    entry: [...(entries ?? []), { start: startDate, end: endDate }],
    dropoff: [{ start: startDate - 2 * hour, end: startDate }],
    pickup: [{ start: endDate, end: endDate + hour }],
  }[purpose];
  const windows = entered.length > 0 ? entered : usual;
  const free = windows.find((window) => !existing.some((slot) => slotsOverlap(window, slot)));
  const { start, end } = free ?? windows[0];
  const from = berlinInput(start);
  const to = berlinInput(end);
  // Over several days: until the evening of the first one, the others are added next
  const evening = minutesOf(from.time) < 18 * 60 ? '18:00' : '23:00';
  const last = existing.at(-1);
  const day = free || !last ? from.day : berlinInput(berlinDayAt(last.start, 1, 12 * 60)).day;
  return { day, from: from.time, to: to.day === from.day ? to.time : evening };
}

/** One group per day, in order. */
export function slotsByDay<T extends { start: number }>(items: readonly T[], locale: Locale) {
  const days: { day: string; items: T[] }[] = [];
  for (const item of [...items].sort((a, b) => a.start - b.start)) {
    const day = formatBerlinDate(item.start, locale);
    const last = days.at(-1);
    if (last?.day === day) last.items.push(item);
    else days.push({ day, items: [item] });
  }
  return days;
}

/** "14:00–14:30 Uhr", for rows below their day; the date of the end only when it differs. */
export function formatSlotTime(start: number, end: number | undefined, locale: Locale): string {
  const oclock = locale === 'en' ? '' : ' Uhr';
  if (end === undefined) return formatBerlinTime(start) + oclock;
  if (berlinStartOfDay(start) === berlinStartOfDay(end)) {
    return `${formatBerlinTime(start)}–${formatBerlinTime(end)}${oclock}`;
  }
  return formatBerlinRange(start, end, locale).slice(formatBerlinDate(start, locale).length + 2);
}

/** "14:00–14:30" for the narrow buttons to choose from. */
export function shortSlotTime({ start, end }: SlotTimes): string {
  return `${formatBerlinTime(start)}–${formatBerlinTime(end)}`;
}

export interface ScheduleRow {
  kind: SlotLabel | 'bazaar' | 'extra';
  /** The organizer's name of a further date, always there without another kind */
  label?: string;
  place?: string;
  start: number;
  end?: number;
}

/** Every date of the bazaar in order: the given ones and the further ones (#422). */
export function schedule(event: ScheduledEvent): ScheduleRow[] {
  const { dropoffStart, dropoffEnd, pickupStart, pickupEnd } = event.sellerLogistics ?? {};
  const { directSale, extraDates = [] } = resolveEventFeatures(event);
  const rows: ScheduleRow[] = [
    { kind: 'bazaar', start: event.startDate, end: event.endDate },
    ...extraDates.map(({ kind, label, ...date }) => ({
      kind: kind ? slotLabel(kind, directSale) : ('extra' as const),
      label: label || undefined,
      ...date,
    })),
  ];
  if (dropoffStart !== undefined) {
    rows.push({ kind: slotLabel('dropoff', directSale), start: dropoffStart, end: dropoffEnd });
  }
  if (pickupStart !== undefined) {
    rows.push({ kind: slotLabel('pickup', directSale), start: pickupStart, end: pickupEnd });
  }
  return rows.sort((a, b) => a.start - b.start || (a.end ?? a.start) - (b.end ?? b.start));
}

/** Slots people can still book: not over yet. */
export function bookable<T extends SlotTimes>(slots: readonly T[], now: number): T[] {
  return slots.filter((slot) => slot.end > now);
}
