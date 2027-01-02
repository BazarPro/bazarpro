import type { PostalCodesByCountry } from './postalCodes';
import type { LabelFormat, LabelMark } from './constants';
import type { ErrorCode } from './errorCodes';
import type { CategoryField } from './categoryFields';
import type { FeeGroup } from './feeGroups';
/**
 * Per-event feature switches chosen by the organizer. Pure helpers only, so the
 * frontend can import this file as well.
 */

/** Highest discount a seller may ever grant, regardless of the event setting. */
export const MAX_DISCOUNT_PERCENT = 50;
/** Characters of the purpose of donations; the backend checks the same. */
export const MAX_DONATION_PURPOSE = 120;

export interface ProofSettings {
  mode: 'off' | 'suggest' | 'request' | 'all';
  minimum?: number | null;
  categories: string[];
  contact: boolean;
  address: boolean;
}

/** What a further date is; more drop-offs and pickups count like the first ones. */
export const DATE_KINDS = ['dropoff', 'pickup', 'entry'] as const;
export type DateKind = (typeof DATE_KINDS)[number];

/** A further date of a bazaar, e.g. a second drop-off day or the pickup of the cakes. */
export interface ExtraDate {
  /** Without one it is only announced, under its label */
  kind?: DateKind;
  /** May be empty with a kind */
  label: string;
  start: number;
  end: number;
  place?: string;
}

/** As the backend checks them (`sanitize_extra_dates`) */
export const MAX_EXTRA_DATES = 20;
export const MAX_EXTRA_DATE_TEXT = 100;

/**
 * When the fee per item (`intakeFee`) is due: for every item taken in, only for sold ones, or
 * for every one, but paid when handing in, so who sells nothing owes nothing in the end.
 */
export const INTAKE_FEE_MODES = ['accepted', 'sold', 'prepaid'] as const;
export type IntakeFeeMode = (typeof INTAKE_FEE_MODES)[number];

export const ROUNDING_MODES = ['nearest', 'down', 'up'] as const;
/** What payouts in cash can be rounded to, in € (`ROUNDING_STEPS` in the backend) */
export const ROUNDING_STEPS = [0.05, 0.1, 0.5, 1] as const;
export interface PayoutRounding {
  step: number;
  mode: (typeof ROUNDING_MODES)[number];
}

export interface EventFeatures {
  purchaseProofs?: ProofSettings;
  /** Sellers may discount their own items during the event. */
  discounts: boolean;
  /** Discounts may only be set from this timestamp on (e.g. 15:00 on bazaar day). */
  discountStartsAt?: number;
  /** Upper bound for discounts in this event (1–50). */
  maxDiscountPercent: number;
  /** Logged-in buyers can send price offers online, the seller accepts or rejects. */
  priceOffers: boolean;
  /** Sellers can set a minimum price; the cash desk may sell down to it (VB). */
  minimumPrice: boolean;
  /** Public questions and answers on items. */
  questions: boolean;
  /** Questions can only be asked while the event runs, not to inspect items beforehand. */
  questionsDuringEventOnly: boolean;
  /** Items without a photo are allowed, e.g. for a children's bazaar with many small items. */
  photosOptional: boolean;
  /**
   * Sellers may release single items as a donation; the unsold ones stay when the team
   * sorts back (#423). `donationPurpose` says what becomes of them.
   */
  donations: boolean;
  donationPurpose?: string;
  /**
   * Visitors see the items online, before and during the bazaar. Off: nothing lists them,
   * the QR code on a label still opens the item's price page. Offers and questions need it.
   */
  publicCatalog: boolean;
  /**
   * Category fields every item of this event must have filled in (e.g. "frameNumber"),
   * as far as its category has the field.
   */
  requiredFields?: string[];
  /** Upper bound of items a seller may register for this event; unset means no limit. */
  maxItemsPerSeller?: number;
  /**
   * Upper bound of items of all sellers together, e.g. what the hall holds; unset means no
   * limit. Items already registered stay when it is lowered.
   */
  maxItemsTotal?: number;
  /**
   * Upper bound of items a seller may register per category (#426), by category id, e.g. three
   * pairs of shoes. A main category counts its sub-categories together; all limits hold at
   * the same time.
   */
  maxItemsPerCategory?: Record<string, number>;
  /** Label sheet sellers print for this event. */
  labelFormat: LabelFormat;
  /** Print the price on labels; only takes effect while discounts are off. */
  priceOnLabel: boolean;
  /**
   * The seller's mark on labels. `universal`: a code that stays with the seller, read by sight.
   * `none`: only the QR code, which just links to the item. Both can be reused at the next bazaar.
   * `sellerNumber`: the seller's number at this bazaar, so the labels fit nowhere else.
   */
  labelMark: LabelMark;
  /**
   * Least commission in € per sold item (src/shared/commission.ts, #362), e.g. 10 % but at
   * least 0,50 €; unset means only the percentage.
   */
  minCommission?: number;
  /** Fixed fee in € per item, see `intakeFeeMode`; unset means none. */
  intakeFee?: number;
  /** Unset: for every item taken in, kept from the payout. Also applies to the fee groups. */
  intakeFeeMode?: IntakeFeeMode;
  /** Payouts in cash without small coins; transfers stay exact. Unset: to the cent. */
  payoutRounding?: PayoutRounding | null;
  /**
   * Upper bound in € of all fees a seller pays at this event, commission and intake fee
   * together (src/shared/feeCap.ts); unset means no cap.
   */
  maxFeesPerSeller?: number;
  /**
   * Sellers with own fees, e.g. club members or helpers (src/shared/feeGroups.ts, #302);
   * unset means none.
   */
  feeGroups?: FeeGroup[];
  /** Sellers sign up for shifts and supply lists (src/shared/volunteers.ts). */
  volunteerPlan: boolean;
  /** Entry, drop-off and pickup can be booked in time slots (src/shared/timeSlots.ts, #427). */
  timeSlots: boolean;
  /** Sellers without a printer say so; the team prints their labels and hands them out. */
  printHelp: boolean;
  /**
   * Dates besides the bazaar, the first drop-off and the first pickup (#422), in the order
   * they happen; unset means none. Read drop-offs and pickups with `sellerDates`.
   */
  extraDates?: ExtraDate[];
  /** Sellers confirm when joining that they sell as private persons, not as traders. */
  privateSellersOnly: boolean;
  /**
   * From the first registered item on, the seller's name and address and the item's title,
   * category, price and required fields are fixed: the event keeps a record of who offered
   * what, e.g. for the police at a bike market.
   */
  fixedSellerData: boolean;
  /**
   * The cash desk can mark a sale as paid by card. The payment itself runs over the
   * organizer's own terminal; the cash summary then keeps card and cash apart.
   */
  cardPayments: boolean;
  /**
   * Sellers choose between cash and a bank transfer for their payout; the team gets a file
   * for its online banking (#421). Never at a direct sale: nothing is paid out there.
   */
  bankTransfer: boolean;
  /**
   * Direct sale: buyers pay the seller at the item. The cash desk books the sale at the
   * agreed price and takes only the commission from the seller; nothing is paid out later.
   */
  directSale: boolean;
  /**
   * Visitors reserve items of the online list for pickup, without an account (#430). Needs
   * the public catalogue and a cash desk that takes the money, so no direct sale.
   */
  reservations: boolean;
  /** Reserving is possible from this time on; unset: right away. */
  reservationsStartAt?: number;
  /** Reserving ends at this time; unset: when the bazaar starts. */
  reservationsEndAt?: number;
  /** Not picked up by then, the items are free again; unset: the end of the bazaar. */
  reservationsPickupUntil?: number;
  /** Sellers may join on their own. Off: only people the organizer invites get in. */
  registrationOpen: boolean;
  /**
   * Sellers apply and the team chooses who gets a place (#419). Off: whoever registers is
   * in, as long as places are left. People the organizer invited never have to apply.
   */
  applications: boolean;
  /**
   * So long the numbers of invited regulars wait for them (#418); unset: until the bazaar is
   * over. Only counts while the labels show the seller number.
   */
  sellerNumbersUntil?: number;
  /** Joining is possible from this time on; unset: right away. */
  registrationStartsAt?: number;
  /** Joining ends at this time; unset: with the bazaar. */
  registrationEndsAt?: number;
  /** Sellers may announce items (#331). Off: only the team adds some on site. */
  itemRegistrationOpen: boolean;
  /**
   * Items can be announced until this time; unset: until the drop-off ends, without
   * drop-off times until the bazaar starts.
   */
  itemRegistrationEndsAt?: number;
  /**
   * The kind of bazaar chosen in the creation wizard (`EVENT_TYPES` in src/lib/eventTypes.ts),
   * e.g. "bikeExchange"; the conditions pick their worked example by it (#303). Unset: none.
   */
  eventType?: string;
  /**
   * Only sellers whose postal code starts with one of the prefixes of their country join
   * on their own (#304), e.g. `{ DE: ['89', '7322'], AT: ['6'] }`; unset or empty:
   * everyone. Invitations and the access code pass it. See src/shared/postalCodes.ts.
   */
  allowedPostalCodes?: PostalCodesByCountry;
}

export type StoredEventFeatures = Partial<EventFeatures>;

/** The times of the first drop-off and the first pickup; the others are extraDates. */
export interface SellerTimes {
  dropoffStart?: number;
  dropoffEnd?: number;
  pickupStart?: number;
  pickupEnd?: number;
}
export interface DatedEvent {
  sellerLogistics?: SellerTimes;
  features?: { extraDates?: ExtraDate[] };
}

/** Every drop-off or pickup, the first one first. Same rule as `event_dates` in the backend. */
export function sellerDates(
  { sellerLogistics: first = {}, features }: DatedEvent,
  kind: 'dropoff' | 'pickup'
): { start: number; end?: number; place?: string }[] {
  const start = first[`${kind}Start`];
  return [
    ...(start === undefined ? [] : [{ start, end: first[`${kind}End`] }]),
    ...(features?.extraDates ?? []).filter((date) => date.kind === kind),
  ].sort((a, b) => a.start - b.start);
}

/** From the first until the last drop-off and pickup: what deadlines go by. */
export function sellerTimes(event: DatedEvent): SellerTimes {
  const window = (kind: 'dropoff' | 'pickup') => {
    const dates = sellerDates(event, kind);
    const ends = dates.flatMap(({ end }) => (end === undefined ? [] : [end]));
    return {
      start: dates.at(0)?.start,
      end: ends.length > 0 ? Math.max(...ends) : event.sellerLogistics?.[`${kind}End`],
    };
  };
  const [dropoff, pickup] = [window('dropoff'), window('pickup')];
  return {
    dropoffStart: dropoff.start,
    dropoffEnd: dropoff.end,
    pickupStart: pickup.start,
    pickupEnd: pickup.end,
  };
}

/**
 * Events created before features existed keep their old behaviour: discounts on
 * (up to 50 %), everything else off.
 */
export const DEFAULT_EVENT_FEATURES: EventFeatures = {
  discounts: true,
  maxDiscountPercent: MAX_DISCOUNT_PERCENT,
  priceOffers: false,
  minimumPrice: false,
  questions: false,
  questionsDuringEventOnly: false,
  photosOptional: false,
  donations: false,
  volunteerPlan: false,
  timeSlots: false,
  printHelp: false,
  publicCatalog: true,
  labelFormat: 'standard',
  priceOnLabel: false,
  labelMark: 'universal',
  privateSellersOnly: false,
  fixedSellerData: false,
  cardPayments: false,
  bankTransfer: false,
  directSale: false,
  reservations: false,
  registrationOpen: true,
  applications: false,
  itemRegistrationOpen: true,
};

export function resolveEventFeatures(event: { features?: StoredEventFeatures }): EventFeatures {
  const stored = event.features ?? {};
  const maxDiscountPercent = Math.min(
    Math.max(Math.round(stored.maxDiscountPercent ?? MAX_DISCOUNT_PERCENT), 1),
    MAX_DISCOUNT_PERCENT
  );
  return {
    ...DEFAULT_EVENT_FEATURES,
    ...stored,
    // Older bazaars may have stored 'number', from before the universal labels
    labelMark:
      stored.labelMark === 'none' || stored.labelMark === 'sellerNumber'
        ? stored.labelMark
        : 'universal',
    maxDiscountPercent,
    bankTransfer: !!stored.bankTransfer && !stored.directSale,
  };
}

/**
 * Something an item still lacks before it may be announced for an event: a photo or
 * a required category field, written as `field:<key>`.
 */
export type MissingProductInfo = 'photo' | `field:${string}`;

/** The key of a missing category field, undefined for a missing photo. */
export function missingFieldKey(info: MissingProductInfo): string | undefined {
  return info.startsWith('field:') ? info.slice('field:'.length) : undefined;
}

/** German name of what is missing, e.g. for the error message of the backend. */
export function missingInfoLabel(info: MissingProductInfo, fields: CategoryField[]): string {
  const key = missingFieldKey(info);
  if (!key) return 'Foto';
  return fields.find((field) => field.key === key)?.label ?? key;
}

/**
 * What the item still needs for this event, empty when it is ready. Products may be
 * saved without a photo; only events that require photos ask for one. `fields` are the
 * fields of the item's category: a required field only applies where the category has it.
 */
export function missingForEvent(
  product: { images: readonly unknown[]; attributes?: Record<string, string> },
  event: { features?: StoredEventFeatures },
  fields: readonly CategoryField[] = []
): MissingProductInfo[] {
  const features = resolveEventFeatures(event);
  const missing: MissingProductInfo[] = [];
  if (product.images.length === 0 && !features.photosOptional) {
    missing.push('photo');
  }
  for (const key of features.requiredFields ?? []) {
    if (!fields.some((field) => field.key === key)) continue;
    if (!product.attributes?.[key]?.trim()) missing.push(`field:${key}`);
  }
  return missing;
}

/**
 * Whether visitors can reserve items right now, and the times around it. Same rule as
 * `is_open` in backend/src/modules/reservations.rs.
 */
export function getReservationState(
  event: { startDate: number; endDate: number; features?: StoredEventFeatures },
  now: number
): { open: boolean; opensAt?: number; closesAt: number; pickupUntil: number } {
  const features = resolveEventFeatures(event);
  const opensAt = features.reservationsStartAt;
  const pickupUntil = Math.min(features.reservationsPickupUntil ?? event.endDate, event.endDate);
  const closesAt = Math.min(features.reservationsEndAt ?? event.startDate, pickupUntil);
  const open = features.reservations && now >= (opensAt ?? 0) && now < closesAt;
  return { open, opensAt, closesAt, pickupUntil };
}

/**
 * The reservations end before the first item is handed in: only accepted items can be
 * reserved, so there would be nothing to choose (#463). Without drop-off times that holds
 * for an end before the bazaar starts, unless items come in earlier.
 */
export function reservationsEndTooEarly(event: {
  startDate: number;
  endDate: number;
  features?: StoredEventFeatures;
  sellerLogistics?: { dropoffStart?: number };
}): { closesAt: number; dropoffStart?: number } | undefined {
  if (!resolveEventFeatures(event).reservations) return undefined;
  const { closesAt } = getReservationState(event, 0);
  const { dropoffStart } = sellerTimes(event);
  const early = dropoffStart === undefined ? closesAt < event.startDate : closesAt <= dropoffStart;
  return early ? { closesAt, dropoffStart } : undefined;
}

/** Whether questions on items of this event can be asked right now. */
export function areQuestionsOpen(
  event: { startDate: number; endDate: number; features?: StoredEventFeatures },
  now: number
): boolean {
  const features = resolveEventFeatures(event);
  if (!features.questions) return false;
  return !features.questionsDuringEventOnly || (event.startDate <= now && now <= event.endDate);
}

/** Whether a seller may change discounts right now (event running and start time reached). */
export function getDiscountAvailability(
  event: { startDate: number; endDate: number; features?: StoredEventFeatures },
  now: number
): { allowed: true } | { allowed: false; reason: string; code: ErrorCode } {
  const features = resolveEventFeatures(event);
  if (!features.discounts) {
    return {
      allowed: false,
      reason: 'Bei dieser Veranstaltung sind keine Rabatte vorgesehen.',
      code: 'discount.none',
    };
  }
  if (now < event.startDate || now > event.endDate) {
    return {
      allowed: false,
      reason: 'Rabatte können nur während einer laufenden Veranstaltung angepasst werden',
      code: 'discount.notRunning',
    };
  }
  if (features.discountStartsAt !== undefined && now < features.discountStartsAt) {
    // No locale formatting here: not every runtime has time zone data.
    return {
      allowed: false,
      reason: 'Rabatte sind erst ab der vom Veranstalter festgelegten Uhrzeit möglich.',
      code: 'discount.notYet',
    };
  }
  return { allowed: true };
}

/**
 * Price after a seller discount; the list price at the cash desk without an offer. Rounded
 * to the cent like the backend does (half a cent up), so sums match what the desk takes.
 */
export function discountedPrice(price: number, discountPercent?: number): number {
  if (!discountPercent) return price;
  return Math.round((Math.round(price * 100) * (100 - discountPercent)) / 100) / 100;
}

/**
 * Online price offers only make sense for items that are actually at the bazaar:
 * handed in (status available) and while the event runs.
 */
export function areOffersOpen(
  listing: { status: string; startDate: number; endDate: number },
  now: number
): boolean {
  return listing.status === 'available' && listing.startDate <= now && now <= listing.endDate;
}

/**
 * Whether labels of this event show the price. With discounts it is the starting price:
 * buyers see it without scanning, the cash desk takes the discount off (#327).
 */
export function showsPriceOnLabel(event: { features?: StoredEventFeatures }): boolean {
  return resolveEventFeatures(event).priceOnLabel;
}

/** What decides until when sellers can announce items for a bazaar. */
export interface ItemRegistrationEvent {
  startDate: number;
  endDate: number;
  features?: StoredEventFeatures;
  sellerLogistics?: { dropoffEnd?: number };
}

/**
 * Until when sellers announce items (#331): the organizer's time, else the end of the
 * last drop-off, else the start of the bazaar; never after it. Same rule as
 * `item_registration_closes_at` in the backend.
 */
export function itemRegistrationClosesAt(event: ItemRegistrationEvent): number {
  const { itemRegistrationEndsAt } = resolveEventFeatures(event);
  return Math.min(
    itemRegistrationEndsAt ?? sellerTimes(event).dropoffEnd ?? event.startDate,
    event.endDate
  );
}

/** Whether sellers can announce items right now; items announced before stay. */
export function getItemRegistrationState(
  event: ItemRegistrationEvent,
  now: number
): { open: boolean; closesAt: number } {
  const closesAt = itemRegistrationClosesAt(event);
  return { open: resolveEventFeatures(event).itemRegistrationOpen && now < closesAt, closesAt };
}

/**
 * Whether sellers can join on their own right now; an invitation lets them in anyway. Once
 * no items can be announced (`items`), joining makes no sense either: it ends with them.
 * Whether the bazaar is over is up to the caller: nobody joins a past bazaar. Same rule as
 * `registration_unavailable` in the backend.
 */
export type RegistrationState =
  | { open: true; closesAt: number }
  | { open: false; reason: 'closed' | 'items' }
  | { open: false; reason: 'notYet'; opensAt: number };

export function getRegistrationState(event: ItemRegistrationEvent, now: number): RegistrationState {
  const features = resolveEventFeatures(event);
  if (!features.registrationOpen) return { open: false, reason: 'closed' };
  if (!getItemRegistrationState(event, now).open) return { open: false, reason: 'items' };
  const { registrationStartsAt: opensAt } = features;
  const closesAt = registrationClosesAt(event);
  if (opensAt !== undefined && opensAt >= closesAt) return { open: false, reason: 'closed' };
  if (opensAt !== undefined && now < opensAt) return { open: false, reason: 'notYet', opensAt };
  return now >= closesAt ? { open: false, reason: 'closed' } : { open: true, closesAt };
}

/** Until when sellers join: the organizer's time, at the latest when the items close. */
export function registrationClosesAt(event: ItemRegistrationEvent): number {
  const { registrationEndsAt } = resolveEventFeatures(event);
  return Math.min(registrationEndsAt ?? Infinity, itemRegistrationClosesAt(event));
}

/** The times at which the registration opens or closes, e.g. for `useNowPassing`. */
export function registrationTimes(event: ItemRegistrationEvent): number[] {
  const { registrationStartsAt } = resolveEventFeatures(event);
  return [registrationStartsAt, registrationClosesAt(event)].filter((time) => time !== undefined);
}
