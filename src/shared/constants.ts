/**
 * Possible user account statuses in the system.
 */
export const USER_STATUSES = ['notVerified', 'active', 'inactive', 'deleted', 'banned'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/**
 * System-level user roles. Admin must always be at index 0.
 */
/**
 * `platform`: bazarpro.de with many organizers and the marketing pages.
 * `single`: a self-hosted instance of one association that runs its own bazaars.
 */
export const INSTANCE_MODES = ['platform', 'single'] as const;
export type InstanceMode = (typeof INSTANCE_MODES)[number];

/** Legal pages that admins maintain in the dashboard (Impressum, Datenschutz, AGB). */
export const SITE_PAGE_SLUGS = ['imprint', 'privacy', 'terms'] as const;
export type SitePageSlug = (typeof SITE_PAGE_SLUGS)[number];

/** Placeholders in the templates, e.g. [[Name des Vereins]]; a page with one is not finished. */
export const PLACEHOLDER_PATTERN = /\[\[[^\]]+\]\]/;

/** Label sheets: 12 large labels per A4 page, or 40 small ones (e.g. for clothes). */
export const LABEL_FORMATS = ['standard', 'small'] as const;
export type LabelFormat = (typeof LABEL_FORMATS)[number];

/** What tells sellers' items apart on labels: the lasting code or nothing, never a number of one bazaar */
export const LABEL_MARKS = ['universal', 'sellerNumber', 'none'] as const;
export type LabelMark = (typeof LABEL_MARKS)[number];

export const SYSTEM_ROLES = ['admin', 'user'] as const; // leave admin always on position SYSTEM_ROLES[0]!!
export type SystemRole = (typeof SYSTEM_ROLES)[number];

/**
 * Product condition states for marketplace items.
 */
export const PRODUCT_CONDITIONS = ['new', 'very-good', 'good', 'ok'] as const;
export type ProductContitions = (typeof PRODUCT_CONDITIONS)[number];

/**
 * Highest item price, so it fits on the labels next to the size; whole euros may go up
 * to MAX_WHOLE_PRICE, they are printed without cents. Also checked in the backend.
 */
export const MAX_PRICE = 999.99;
export const MAX_WHOLE_PRICE = 9999;

export function isPriceInRange(price: number): boolean {
  return price <= MAX_PRICE || (Number.isInteger(price) && price <= MAX_WHOLE_PRICE);
}

/**
 * Status progression for products in events/fairs. `rejected`: the team turned an announced
 * item down; it is neither listed nor sold. `donated`: unsold and kept by the bazaar as a
 * donation, as its seller chose (#423).
 */
export const EVENT_PRODUCT_STATUSES = [
  'announced',
  'available',
  'sold',
  'returned',
  'rejected',
  'donated',
] as const;
export type EventProductStatus = (typeof EVENT_PRODUCT_STATUSES)[number];

/**
 * What seller and team read about an item: its status at the bazaar, and `reserved` for one
 * that is taken in and spoken for.
 */
export const ITEM_STATUSES = [...EVENT_PRODUCT_STATUSES, 'reserved'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

/**
 * User roles within event organization.
 */
export const EVENT_ROLES = ['organizer', 'coorganizer', 'seller'] as const;
export type EventRoles = (typeof EVENT_ROLES)[number];

/**
 * What a helper may do at a bazaar; the organizer chooses per helper. Organizers and
 * admins may always do everything (backend: event_roles::Permission).
 */
export const HELPER_PERMISSIONS = [
  'intake',
  'sale',
  'return',
  'payout',
  'cashSummary',
  'sellerData',
] as const;
export type HelperPermission = (typeof HELPER_PERMISSIONS)[number];

/**
 * Event visibility levels controlling who can access events.
 */
export const EVENT_VISIBILITY = ['public', 'logged-in', 'approved'] as const;
export type EventVisibility = (typeof EVENT_VISIBILITY)[number];

/**
 * Lifecycle of an online price offer. `redeemed`: the accepted offer was used at the
 * cash desk and the item sold at its price.
 */
export const OFFER_STATUSES = ['pending', 'accepted', 'rejected', 'withdrawn', 'redeemed'] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

/**
 * Why an offer was closed without the seller rejecting it. Sales and returns can be
 * undone at the cash desk, and the offers they closed come back with them.
 * `expired`: the event ended while the offer was still open or not yet redeemed.
 */
export const OFFER_CLOSE_REASONS = ['sale', 'return', 'removed', 'expired'] as const;
export type OfferCloseReason = (typeof OFFER_CLOSE_REASONS)[number];

/**
 * Menu entries that show a red marker for unread notifications: "Meine Artikel",
 * "Meine Verkäufe", "Events" (messages from organizers) and, for organizers, "Meine Events".
 */
export const NOTICE_AREAS = ['products', 'sales', 'messages', 'events', 'participation'] as const;
export type NoticeArea = (typeof NOTICE_AREAS)[number];

/**
 * How the price of a sale came about: list price (incl. discount), an accepted
 * online offer, or negotiated at the cash desk down to the seller's minimum price.
 */
export const PURCHASE_PRICE_SOURCES = ['list', 'offer', 'negotiated'] as const;
export type PurchasePriceSource = (typeof PURCHASE_PRICE_SOURCES)[number];

/**
 * Content anyone can report to the platform administrators (notice and action, Art. 16 DSA).
 */
export const REPORT_TARGETS = ['product', 'event', 'question', 'user'] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_REASONS = [
  'illegal',
  'fraud',
  'offensive',
  'personalData',
  'spam',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ['open', 'resolved', 'dismissed'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/**
 * Administrator actions recorded in the moderation log.
 */
export const MODERATION_ACTIONS = [
  'hideProduct',
  'restoreProduct',
  'hideEvent',
  'restoreEvent',
  'deleteQuestion',
  'banUser',
  'unbanUser',
  'approveEvent',
  'rejectEvent',
  'resolveReport',
  'dismissReport',
] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

/** Address check shared by backend and frontend (contact form, receipts, reports). */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Emails a user can switch off in the account settings; missing means on. Everything
 * else (receipts, moderation, account and security) is always sent.
 */
export const NOTIFICATION_CATEGORIES = [
  'sales',
  'offers',
  'questions',
  'buyer',
  'reminders',
  'organizer',
  // Only with a saved place (bazaarAlerts)
  'nearby',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CATEGORY_LABELS: Record<
  NotificationCategory,
  { title: string; description: string }
> = {
  sales: { title: 'Verkäufe', description: 'Wenn einer deiner Artikel verkauft wurde.' },
  offers: { title: 'Preisvorschläge', description: 'Neue Vorschläge für deine Artikel.' },
  questions: { title: 'Fragen', description: 'Neue Fragen zu deinen Artikeln.' },
  buyer: {
    title: 'Meine Vorschläge und Fragen',
    description: 'Antworten und Entscheidungen, wenn du selbst etwas kaufen möchtest.',
  },
  reminders: {
    title: 'Erinnerungen zum Basar',
    description: 'Infos am Tag vor dem Basar und Erinnerung an die Abholung.',
  },
  organizer: {
    title: 'Nachrichten vom Veranstalter',
    description: 'Rundmails der Basare, bei denen du verkaufst. Wichtige Hinweise kommen trotzdem.',
  },
  nearby: {
    title: 'Neue Basare in deiner Nähe',
    description:
      'Wenn es im Umkreis einen neuen Basar gibt, zum Verkaufen, zum Einkaufen oder für beides.',
  },
};

/**
 * Who gets a message from the organizer: everyone, sellers with accepted items, sellers
 * with unsold items still to pick up, sellers who have not announced an item (#304),
 * everybody in the volunteer plan, or the helpers of chosen shifts and the cash desk.
 */
export const BROADCAST_AUDIENCES = [
  'all',
  'accepted',
  'pickup',
  'withoutItems',
  'volunteers',
  'helpers',
] as const;
export type BroadcastAudience = (typeof BROADCAST_AUDIENCES)[number];

/** Languages of the app. German is the source language; more can be added here. */
export const LOCALES = ['de', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'de';
/** Each language in its own words, for the language switcher */
export const LOCALE_NAMES: Record<Locale, string> = { de: 'Deutsch', en: 'English' };

/**
 * Minimum length of a new password in the app (register, reset, change). Length is what
 * makes a password strong; the backend accepts 8 (backend/src/auth/password.rs).
 */
export const MIN_PASSWORD_LENGTH = 10;

/** Countries of addresses (ISO 3166-1 alpha-2); events without one are in Germany. */
export const COUNTRIES = ['DE', 'AT', 'CH', 'LI', 'LU'] as const;
export type Country = (typeof COUNTRIES)[number];

/**
 * Postal codes per country: five digits in Germany, four in the others. None starts with
 * 00 in Germany or with 0 in the others.
 */
export const POSTAL_CODE_PATTERNS: Record<Country, RegExp> = {
  DE: /^(?!00)\d{5}$/,
  AT: /^[1-9]\d{3}$/,
  CH: /^[1-9]\d{3}$/,
  LI: /^[1-9]\d{3}$/,
  LU: /^(L-)?[1-9]\d{3}$/i,
};

/** No country counts as Germany; free text of older profiles has no known format. */
export function isPostalCodeValid(postalCode: string, country: string | undefined): boolean {
  if (!country) return POSTAL_CODE_PATTERNS.DE.test(postalCode);
  const known = COUNTRIES.find((code) => code === country);
  return !known || POSTAL_CODE_PATTERNS[known].test(postalCode);
}
