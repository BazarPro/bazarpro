import type { NotificationCategory } from './constants';
import { formatBerlinRange } from './berlinTime';
import { formatEventPlace } from './eventJsonLd';
import { sellerDates, type ExtraDate, type SellerTimes } from './eventFeatures';
import type { MailT } from './i18n';

/** An email of the backend (backend/src/modules/notifications.rs), here for the previews. */
export interface NotificationContent {
  subject: string;
  heading: string;
  paragraphs: string[];
  details?: { label: string; value: string }[];
  link?: { label: string; path: string };
  footnote?: string;
  /** Kind of email the user can switch off; without, the email is always sent */
  category?: NotificationCategory;
}

/**
 * Texts of the seller reminders. Pure, so the event form shows the organizer
 * a preview of exactly this mail.
 */

export interface ReminderEvent {
  _id: string;
  title: string;
  location: string;
  street?: string | null;
  postalCode?: string | null;
  city?: string | null;
  startDate: number;
  endDate: number;
  contactInfo: string;
  /**
   * Direct sale: sellers stand at their items, so the times are setup and teardown
   * instead of hand-in and pickup (#299).
   */
  directSale?: boolean;
  sellerLogistics?: SellerTimes;
  features?: { extraDates?: ExtraDate[] };
  /** The organizer's text to the sellers, when the reminders have it as well */
  text?: string;
}

const MAX_LISTED_ITEMS = 10;

function textParagraphs(event: ReminderEvent): string[] {
  const text = event.text?.trim();
  return text ? text.split(/\n\s*\n/).map((paragraph) => paragraph.trim()) : [];
}

function contactParagraph(event: ReminderEvent, t: MailT): string[] {
  const contact = event.contactInfo.trim();
  return contact ? [t('reminder.contact', { contact })] : [];
}

/** Every drop-off or pickup, e.g. "Samstag, 17. Oktober 2026, 16:00–17:00 Uhr (Turnhalle)" */
function dates(t: MailT, event: ReminderEvent, kind: 'dropoff' | 'pickup'): string[] {
  return sellerDates(event, kind).map(({ start, end, place }) => {
    const range = formatBerlinRange(start, end, t.locale);
    return place ? `${range} (${place})` : range;
  });
}

/** Info mail on the evening before the bazaar (#59). */
export function dayBeforeInfo(
  event: ReminderEvent,
  seller: { itemCount: number; sellerNumber?: number },
  t: MailT
): NotificationContent {
  const direct = !!event.directSale;
  const details = [
    {
      label: t('reminder.bazaar'),
      value: formatBerlinRange(event.startDate, event.endDate, t.locale),
    },
    { label: t('reminder.location'), value: formatEventPlace(event) },
    ...dates(t, event, 'dropoff').map((value) => ({
      label: t(direct ? 'reminder.setup' : 'reminder.dropoff'),
      value,
    })),
    ...(seller.sellerNumber !== undefined
      ? [{ label: t('reminder.yourNumber'), value: String(seller.sellerNumber) }]
      : []),
    { label: t('reminder.yourItems'), value: String(seller.itemCount) },
  ];
  return {
    subject: t('reminder.dayBefore.subject', { event: event.title }),
    heading: t('reminder.dayBefore.heading', { event: event.title }),
    paragraphs: [
      // When and where stands in the table above the text
      t('reminder.dayBefore.labels'),
      t(direct ? 'reminder.dayBefore.digitalIdSetup' : 'reminder.dayBefore.digitalId'),
      ...textParagraphs(event),
      ...contactParagraph(event, t),
    ],
    details,
    link: { label: t('reminder.dayBefore.link'), path: '/my-products' },
    category: 'reminders',
  };
}

/** Reminder after the bazaar to pick up unsold items and the money (#58). */
export function pickupReminder(
  event: ReminderEvent,
  seller: { soldCount: number; payout: number; unsoldTitles: string[] },
  t: MailT
): NotificationContent {
  const pickup = dates(t, event, 'pickup').join('; ');
  const direct = !!event.directSale;
  const unsold = seller.unsoldTitles;
  const listed = unsold.slice(0, MAX_LISTED_ITEMS).join(', ');
  const more =
    unsold.length > MAX_LISTED_ITEMS
      ? t('reminder.pickup.more', { count: unsold.length - MAX_LISTED_ITEMS })
      : '';
  const euro = `${Math.abs(seller.payout).toFixed(2).replace('.', ',')} €`;
  return {
    subject: t(direct ? 'reminder.pickup.subjectTeardown' : 'reminder.pickup.subject', {
      event: event.title,
    }),
    heading: t(direct ? 'reminder.pickup.headingTeardown' : 'reminder.pickup.heading'),
    paragraphs: [
      t('reminder.pickup.over', { event: event.title, count: seller.soldCount }),
      ...(unsold.length > 0
        ? [
            t(direct ? 'reminder.pickup.toTakeBack' : 'reminder.pickup.toPickUp', {
              items: listed + more,
            }),
          ]
        : []),
      pickup
        ? t(direct ? 'reminder.pickup.whenTeardown' : 'reminder.pickup.when', {
            pickup,
            location: formatEventPlace(event),
          })
        : t('reminder.pickup.where', { location: formatEventPlace(event) }),
      ...textParagraphs(event),
      ...contactParagraph(event, t),
    ],
    details: [
      { label: t('reminder.pickup.sold'), value: t('common.items', { count: seller.soldCount }) },
      seller.payout < 0
        ? { label: t('reminder.pickup.feeDue'), value: euro }
        : { label: t('reminder.pickup.payout'), value: euro },
      {
        label: t(direct ? 'reminder.pickup.unsoldTeardown' : 'reminder.pickup.unsold'),
        value: t('common.items', { count: unsold.length }),
      },
    ],
    link: { label: t('reminder.pickup.link'), path: '/my-sales' },
    category: 'reminders',
  };
}
