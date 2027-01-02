import type { ExtraDate, IntakeFeeMode, PayoutRounding } from '../../shared/eventFeatures';
import type {
  Attendee,
  OpenSlot,
  OwnSlotBooking,
  SlotEvent,
  SlotPurpose,
  SlotReservation,
  TeamSlot,
} from '../../shared/timeSlots';
import type {
  GuestPlan,
  GuestSignup,
  GuestWish,
  VolunteerAction,
  VolunteerPlan,
} from '../../shared/volunteers';
/**
 * Types of the backend functions and documents, the contract between app and backend
 * (backend/src/modules). Generated once from the former Convex definitions; keep it in
 * step with the Rust structs when a function changes.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

import type { CategoryField, DescribedAttribute } from '../../shared/categoryFields';
import type { FeeGroup } from '../../shared/feeGroups';
import type {
  BroadcastAudience,
  EventProductStatus,
  ItemStatus,
  HelperPermission,
  LabelMark,
  Locale,
  NotificationCategory,
} from '../../shared/constants';

export type TableName =
  | '_storage'
  | 'cashRegisters'
  | 'categories'
  | 'contactMessages'
  | 'documents'
  | 'eventBroadcasts'
  | 'eventLocationCategories'
  | 'eventProducts'
  | 'eventRole'
  | 'eventSeller'
  | 'eventInvitations'
  | 'eventApplications'
  | 'events'
  | 'featureFlags'
  | 'messages'
  | 'moderationLog'
  | 'productOffers'
  | 'productQuestions'
  | 'products'
  | 'purchase'
  | 'reports'
  | 'reservations'
  | 'sitePages'
  | 'users';

/** ID of a document; at runtime a string (UUID). */
export type Id<T extends TableName> = string & { __tableName: T };

export type Doc<T extends keyof Docs> = Docs[T];

/** A service a bazaar may offer (#256); events store `name`. */
export type EventService = { name: string; nameEn?: string };

/** Items of a bazaar with the same category and size (#424). */
export type SetupCount = {
  categoryId: Id<'categories'>;
  size?: string;
  /** All but rejected ones */
  registered: number;
  /** Handed in, whatever became of them */
  accepted: number;
};

/** How many items a seller may bring to a bazaar and has there (#426). */
export type ItemPlaces = {
  /** Missing: no limit per seller */
  limit?: number;
  taken: number;
  /** A main category counts its sub-categories too */
  categories: { categoryId: Id<'categories'>; limit: number; taken: number }[];
};

/** Names of a category in other languages; `label` counts where one is missing. */
export type CategoryTranslations = { en?: string | undefined };

export interface Docs {
  users: {
    _id: Id<'users'>;
    _creationTime: number;
    name?: string | undefined;
    image?: string | undefined;
    email?: string | undefined;
    emailVerificationTime?: number | undefined;
    phone?: string | undefined;
    phoneVerificationTime?: number | undefined;
    isAnonymous?: boolean | undefined;
    firstName?: string | undefined;
    lastName?: string | undefined;
    street?: string | undefined;
    city?: string | undefined;
    zipCode?: string | undefined;
    country?: string | undefined;
    verificationToken?: string | undefined;
    isMailConfirmed?: boolean | undefined;
    status?: 'notVerified' | 'active' | 'inactive' | 'deleted' | 'banned' | undefined;
    lastLoginAt?: number | undefined;
    systemRole?: 'admin' | 'user' | undefined;
    needsOnboarding?: boolean | undefined;
    checkInToken?: string | undefined;
    checkInTokenExpires?: number | undefined;
    managedByEventId?: Id<'events'> | undefined;
    contactEmail?: string | undefined;
    notificationPrefs?:
      | {
          offers?: boolean | undefined;
          reminders?: boolean | undefined;
          sales?: boolean | undefined;
          questions?: boolean | undefined;
          buyer?: boolean | undefined;
          organizer?: boolean | undefined;
        }
      | undefined;
    unsubscribeToken?: string | undefined;
    locale?: 'de' | 'en' | undefined;
  };
  events: {
    _id: Id<'events'>;
    _creationTime: number;
    moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
    coverImage?: Id<'_storage'> | undefined;
    eventMapImage?: Id<'_storage'> | undefined;
    /** Picture of the region of a bazaar for its region (#304), made by the app */
    regionMapImage?: Id<'_storage'> | undefined;
    isApproved?: boolean | undefined;
    approvalStatus?: 'approved' | 'pending' | 'rejected' | undefined;
    /** Not published before publishAt, without one until the organizer does it (#376) */
    heldBack?: boolean | undefined;
    publishAt?: number | undefined;
    approvedAt?: number | undefined;
    approvedBy?: Id<'users'> | undefined;
    rejectedAt?: number | undefined;
    rejectedBy?: Id<'users'> | undefined;
    rejectionReason?: string | undefined;
    accessCode?: string | undefined;
    vendorLimit?: number | undefined;
    /** Places taken by sellers, only with a vendorLimit */
    sellerCount?: number | undefined;
    lastSellerNumber?: number | undefined;
    saleFeeFixed?: number | undefined;
    saleFeePercentage?: number | undefined;
    features?:
      | {
          questions?: boolean | undefined;
          minimumPrice?: boolean | undefined;
          discounts?: boolean | undefined;
          discountStartsAt?: number | undefined;
          maxDiscountPercent?: number | undefined;
          priceOffers?: boolean | undefined;
          questionsDuringEventOnly?: boolean | undefined;
          photosOptional?: boolean | undefined;
          donations?: boolean | undefined;
          donationPurpose?: string | undefined;
          volunteerPlan?: boolean | undefined;
          timeSlots?: boolean | undefined;
          printHelp?: boolean | undefined;
          extraDates?: ExtraDate[] | undefined;
          publicCatalog?: boolean | undefined;
          requiredFields?: string[] | undefined;
          maxItemsPerSeller?: number | undefined;
          maxItemsTotal?: number | undefined;
          /** By category id (#426) */
          maxItemsPerCategory?: Record<string, number> | undefined;
          labelFormat?: 'small' | 'standard' | undefined;
          priceOnLabel?: boolean | undefined;
          labelMark?: LabelMark | undefined;
          intakeFee?: number | undefined;
          intakeFeeMode?: IntakeFeeMode | undefined;
          payoutRounding?: PayoutRounding | null | undefined;
          minCommission?: number | undefined;
          maxFeesPerSeller?: number | undefined;
          feeGroups?: FeeGroup[] | undefined;
          privateSellersOnly?: boolean | undefined;
          purchaseProofs?: ProofSettings;
          fixedSellerData?: boolean | undefined;
          cardPayments?: boolean | undefined;
          bankTransfer?: boolean | undefined;
          directSale?: boolean | undefined;
          reservations?: boolean | undefined;
          reservationsStartAt?: number | undefined;
          reservationsEndAt?: number | undefined;
          reservationsPickupUntil?: number | undefined;
          registrationOpen?: boolean | undefined;
          registrationStartsAt?: number | undefined;
          registrationEndsAt?: number | undefined;
          itemRegistrationOpen?: boolean | undefined;
          itemRegistrationEndsAt?: number | undefined;
        }
      | undefined;
    sellerLogistics?:
      | {
          dropoffStart?: number | undefined;
          dropoffEnd?: number | undefined;
          pickupStart?: number | undefined;
          pickupEnd?: number | undefined;
        }
      | undefined;
    remindersSent?: { dayBefore?: number | undefined; pickup?: number | undefined } | undefined;
    /** The nightly cron returned the items left over after the bazaar (#305) */
    leftoversReturnedAt?: number | undefined;
    categories: Id<'categories'>[];
    title: string;
    description: string;
    location: string;
    /** Address of the venue; `location` is its name or, in older events, all of it */
    street?: string | undefined;
    postalCode?: string | undefined;
    city?: string | undefined;
    country?: string | undefined;
    startDate: number;
    endDate: number;
    contactInfo: string;
    services: string[];
    visibility: 'public' | 'logged-in' | 'approved';
    commission: number;
    organizerId: Id<'users'>;
  };
  products: {
    _id: Id<'products'>;
    _creationTime: number;
    moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
    attributes?: Record<string, string> | undefined;
    acceptsOffers?: boolean | undefined;
    minimumPrice?: number | undefined;
    /** When its label was last printed; none: "label missing" */
    labelPrintedAt?: number | undefined;
    updatedAt: number;
    title: string;
    vendorId: Id<'users'>;
    description: string;
    condition: 'new' | 'very-good' | 'good' | 'ok';
    images: Id<'_storage'>[];
    productCategory: Id<'categories'>;
    price: number;
    readyForSale: boolean;
    sold: boolean;
  };
  eventProducts: {
    _id: Id<'eventProducts'>;
    _creationTime: number;
    discountPercent?: number | undefined;
    locationCategoryId?: Id<'eventLocationCategories'> | undefined;
    internalNote?: string | undefined;
    /** Returned by the nightly cron after the bazaar, not by a person (#305) */
    autoReturnedAt?: number | undefined;
    status: EventProductStatus;
    eventId: Id<'events'>;
    productId: Id<'products'>;
  };
  categories: {
    translations: CategoryTranslations;
    _id: Id<'categories'>;
    _creationTime: number;
    parentCategory?: Id<'categories'> | undefined;
    updatedAt: number;
    label: string;
    /** Ids of the extra fields an admin picked; unset: those of the main category */
    fields?: string[] | undefined;
    /** The extra fields its items have, from its own choice or its main category */
    fieldList: CategoryField[];
  };
  eventLocationCategories: {
    _id: Id<'eventLocationCategories'>;
    _creationTime: number;
    eventId: Id<'events'>;
    label: string;
  };
  productOffers: {
    _id: Id<'productOffers'>;
    _creationTime: number;
    message?: string | undefined;
    respondedAt?: number | undefined;
    closedBy?: 'sale' | 'return' | 'removed' | 'expired' | undefined;
    closedFromStatus?: 'pending' | 'accepted' | undefined;
    status: 'pending' | 'rejected' | 'accepted' | 'withdrawn' | 'redeemed';
    eventId: Id<'events'>;
    productId: Id<'products'>;
    createdAt: number;
    eventProductId: Id<'eventProducts'>;
    buyerId: Id<'users'>;
    amount: number;
  };
  reports: {
    _id: Id<'reports'>;
    _creationTime: number;
    reporterId?: Id<'users'> | undefined;
    reporterEmail?: string | undefined;
    resolvedAt?: number | undefined;
    resolvedBy?: Id<'users'> | undefined;
    resolutionNote?: string | undefined;
    status: 'open' | 'resolved' | 'dismissed';
    reason: 'illegal' | 'fraud' | 'offensive' | 'personalData' | 'spam' | 'other';
    createdAt: number;
    targetType: 'user' | 'event' | 'product' | 'question';
    targetId: string;
    details: string;
  };
  productQuestions: {
    _id: Id<'productQuestions'>;
    _creationTime: number;
    answer?: string | undefined;
    answeredBy?: Id<'users'> | undefined;
    answeredAt?: number | undefined;
    eventId: Id<'events'>;
    productId: Id<'products'>;
    createdAt: number;
    askerId: Id<'users'>;
    question: string;
  };
  purchase: {
    _id: Id<'purchase'>;
    _creationTime: number;
    discountPercent?: number | undefined;
    listPrice?: number | undefined;
    priceSource?: 'list' | 'offer' | 'negotiated' | undefined;
    offerId?: Id<'productOffers'> | undefined;
    event: Id<'events'>;
    product: Id<'products'>;
    seller: Id<'users'>;
    totalAmount: number;
    comissionAmount: number;
    payoutAmount: number;
    payoutStatus: boolean;
    payoutDate: number;
    /** Paid to the seller at the item; the desk took only the commission */
    directSale: boolean;
  };
  eventSeller: {
    _id: Id<'eventSeller'>;
    _creationTime: number;
    number?: number | undefined;
    saleFeeFixed?: number | undefined;
    saleFeePercentage?: number | undefined;
    intakeFee?: number | undefined;
    intakeFeeItems?: number | undefined;
    privateSellerConfirmedAt?: number | undefined;
    sellerSnapshot?:
      | {
          email?: string | undefined;
          phone?: string | undefined;
          firstName?: string | undefined;
          lastName?: string | undefined;
          street?: string | undefined;
          city?: string | undefined;
          zipCode?: string | undefined;
          country?: string | undefined;
          takenAt: number;
        }
      | undefined;
    user: Id<'users'>;
    event: Id<'events'>;
    totalFee: number;
    comissionFee: number;
    numberpayoutAmount: number;
    payoutReceived: boolean;
  };
  eventRole: {
    _id: Id<'eventRole'>;
    _creationTime: number;
    user: Id<'users'>;
    event: Id<'events'>;
    roles: 'organizer' | 'seller' | 'coorganizer';
  };
  eventBroadcasts: {
    _id: Id<'eventBroadcasts'>;
    _creationTime: number;
    eventId: Id<'events'>;
    senderId: Id<'users'>;
    subject: string;
    body: string;
    audience: BroadcastAudience;
    important: boolean;
    recipientIds: Id<'users'>[];
    createdAt: number;
  };
  moderationLog: {
    _id: Id<'moderationLog'>;
    _creationTime: number;
    reason?: string | undefined;
    reportId?: Id<'reports'> | undefined;
    createdAt: number;
    targetType: 'user' | 'event' | 'product' | 'question';
    targetId: string;
    adminId: Id<'users'>;
    action:
      | 'hideProduct'
      | 'restoreProduct'
      | 'hideEvent'
      | 'restoreEvent'
      | 'deleteQuestion'
      | 'banUser'
      | 'unbanUser'
      | 'approveEvent'
      | 'rejectEvent'
      | 'resolveReport'
      | 'dismissReport';
    targetLabel: string;
  };
  sitePages: {
    _id: Id<'sitePages'>;
    _creationTime: number;
    updatedAt: number;
    title: string;
    slug: 'imprint' | 'privacy' | 'terms';
    markdown: string;
    version: number;
    updatedBy: Id<'users'>;
  };
  featureFlags: {
    _id: Id<'featureFlags'>;
    _creationTime: number;
    description?: string | undefined;
    key: string;
    value: boolean;
  };
}

/** For the audience `helpers`: these shifts and supply lists, and who may use the cash desk */
export type ChosenHelpers = { tasks: string[]; checkoutTeam: boolean };

/** An attachment of a message or a document on the page of a bazaar */
export type DocumentView = {
  _id: Id<'documents'>;
  title: string;
  contentType: string;
  size: number;
};

/** Answer of an upload: a private file that belongs to nothing yet */
export type DocumentUpload = { fileId: string; contentType: string; size: number };

/** A document of a form: saved already, or an upload */
export type DocumentArgs = {
  documentId?: Id<'documents'> | undefined;
  fileId?: string | undefined;
  title: string;
};

export type BroadcastView = {
  audience?: BroadcastAudience | undefined;
  /** For the team: titles of the chosen shifts and supply lists */
  tasks?: string[] | undefined;
  checkoutTeam?: boolean | undefined;
  recipientCount?: number | undefined;
  subject: string;
  body: string;
  important: boolean;
  createdAt: number;
  _id: Id<'eventBroadcasts'>;
  /** Left out when there are none */
  attachments?: DocumentView[] | undefined;
};

/** A value of an item with the name of its field (in German and maybe English) */
export type CategoryAttribute = DescribedAttribute;

export type DiscountRules = {
  allowed: boolean;
  reason?: string | undefined;
  maxDiscountPercent: number;
  discountStartsAt?: number | undefined;
};

export type EmptyObject = { [x: string]: never };

/** How a buyer paid at the cash desk; a card payment runs over the organizer's own terminal */
export type PaymentMethod = 'cash' | 'card';

/** The SumUp account a desk charges (backend/src/modules/sumup.rs) */
export type SumUpConnection = {
  /** The server connects SumUp with OAuth; without it each device logs in itself */
  oauth: boolean;
  connected: boolean;
  merchantCode?: string;
  /** The signed-in user's own account, which they may connect and disconnect */
  mine: boolean;
  connectedAt?: number;
};

/** A SumUp Solo of the organizer's account (backend/src/modules/sumup_solo.rs) */
export type SumUpReader = {
  id: string;
  name: string;
  /** `solo`, or `virtual-solo` in SumUp's sandbox */
  model?: string;
  /** `processing` until the Solo has confirmed its pairing code */
  status: 'paired' | 'processing';
  /** Missing when SumUp did not say */
  online?: boolean;
};

/** Where a payment on the Solo stands */
export type SumUpReaderPayment = {
  status: 'pending' | 'successful' | 'failed' | 'cancelled';
  /** SumUp's code of the payment, once SumUp has its transaction */
  transactionCode?: string;
  cardType?: string;
  lastFour?: string;
};

/** `/api/sumup/<path>`: arguments and answer of each call for the Solo */
export type SumUpSoloCalls = {
  readers: [{ eventId: Id<'events'> }, { readers: SumUpReader[]; mayPair: boolean }];
  'readers/pair': [{ eventId: Id<'events'>; pairingCode: string; name?: string }, SumUpReader];
  'readers/remove': [{ eventId: Id<'events'>; readerId: string }, { success: boolean }];
  checkout: [
    { eventId: Id<'events'>; readerId: string; amountCents: number; deskSaleId: string },
    { checkoutId?: string; clientTransactionId: string },
  ];
  'checkout/status': [
    {
      eventId: Id<'events'>;
      readerId: string;
      checkoutId?: string;
      clientTransactionId: string;
    },
    SumUpReaderPayment,
  ];
  'checkout/cancel': [{ eventId: Id<'events'>; readerId: string }, { success: boolean }];
};

type ProofSettings = import('../../shared/eventFeatures').ProofSettings;
export type PurchaseProof = {
  organizerContact: string;
  id: string;
  event: string;
  title: string;
  seller: string;
  address: string;
  price: number;
  soldAt: number;
  attributes: CategoryAttribute[];
  coding?: string;
  contact: boolean;
  shared?: boolean;
  withdrawn?: boolean;
  buyer?: { name: string; email: string; address: string };
};
/** What was sold; a purchase is what one buyer took home, however many items */
export type SalesTotals = {
  revenue: number;
  items: number;
  purchases: number;
  /** Items from before purchases were recorded: which were bought together is not known */
  unassignedItems: number;
};
/** What went through a cash register, without its change money */
export type RegisterTakings = {
  cash: number;
  card: number;
  purchases: number;
  paidOut: number;
  /** Fees sellers paid at the intake or when settled */
  fees: number;
};
export type CashRegisterSummary = RegisterTakings & {
  _id: Id<'cashRegisters'>;
  name: string;
  /** The change money */
  openingFloat: number;
  /** What should be in it now */
  expected: number;
  /** The last count, with what should have been in it then */
  counted?: { amount: number; expected: number; at: number; by?: string };
  /** The latest first */
  shifts: {
    name?: string;
    startedAt: number;
    endedAt?: number;
    taken: number;
    purchases: number;
  }[];
};
export type CashRegisters = {
  registers: CashRegisterSummary[];
  /** Bookings of desks that named no register */
  unassigned?: RegisterTakings;
  totalFloat: number;
  totalExpected: number;
};
/** A register to pick, without any amount */
export type CashRegister = {
  _id: Id<'cashRegisters'>;
  name: string;
  holder?: string;
  mine: boolean;
  since?: number;
};
export type EventOverview = {
  promoted: boolean;
  /** Who sells; helpers count here only with items of their own (`sells`) */
  sellers: number;
  /** Who helps, by appointment or by shift */
  helpers: number;
  /** Only with a seller limit */
  placesTaken?: number;
  places?: number;
  /** As the tabs of the item list count them */
  items: {
    total: number;
    announced: number;
    available: number;
    /** Of the available ones those that stay as a donation */
    released: number;
    sold: number;
    returned: number;
    donated: number;
  };
  toSettle: number;
  settled: number;
  /** Of those still open: paid by bank transfer. Missing from older backends */
  toTransfer?: number;
  purchases: number;
  itemsSold: number;
  unassignedItems: number;
  /** Missing without the right to the cash summary */
  revenue?: number;
  /** Items of offline sales that could not be booked: in no figure yet */
  openConflicts: number;
  /** Sellers without a single item yet */
  sellersWithoutItems: number;
  /** Sellers without a printer whose labels the team still has to print */
  labelsToPrint?: number;
  /** Applications nobody has answered */
  applications: number;
  /** Shifts and lists still to come with places left, those that miss most first */
  missingHelpers: { title: string; missing: number; supplies: boolean }[];
  /** Promises for shifts still to come that wait for the team's yes */
  helpersToConfirm: number;
  /** Begun shifts without a word on who was there; only where it lowers the fees */
  helpersToCheck: number;
};
export type CashierTakings = {
  userId?: Id<'users'>;
  /** Missing once the account is deleted, and while it has none */
  name?: string;
  deleted: boolean;
  purchases: number;
  items: number;
  unassignedItems: number;
  /** What came into the till; of a direct sale only the commission */
  cash: number;
  card: number;
  /** When the last booking arrived, not when the buyer paid */
  lastBookingAt?: number;
};
export type ComparedEvent = {
  title: string;
  startDate: number;
  endDate: number;
  /** Sales up to here count; missing: all of them */
  until?: number;
  sales: SalesTotals;
};
export type SalesComparison = {
  asOf: number;
  current: ComparedEvent;
  earlier: ComparedEvent;
  /** While the bazaar runs: how the earlier one ended */
  earlierFinal?: SalesTotals;
  openConflicts: number;
};
/** One purchase in the list of a bazaar (receipts.list) */
export type ReceiptRow = {
  _id: string;
  number: string;
  /** An item from before purchases were recorded */
  single: boolean;
  soldAt: number;
  cashier?: string;
  cashierId?: Id<'users'>;
  items: number;
  cancelled: number;
  /** The first few */
  titles: string[];
  total: number;
};
export type ReceiptPerson = { _id: Id<'users'>; name: string; number?: number };
export type PurchaseReceipt = {
  _id: string;
  number: string;
  eventTitle: string;
  eventPlace: string;
  soldAt: number;
  paymentMethod: PaymentMethod;
  cashier?: string;
  cashierId?: Id<'users'>;
  single: boolean;
  items: {
    title: string;
    /** The item, while it still exists */
    productId?: Id<'products'>;
    /** For the team; not on the buyer's print */
    sellerNumber?: number;
    sellerId?: Id<'users'>;
    amount: number;
    /** The price on the label, where the buyer paid less */
    listPrice?: number;
    /** ... because of the seller's discount */
    discountPercent?: number;
    /** ... because the price was agreed */
    agreed?: boolean;
    directSale: boolean;
    cancelledAt?: number;
  }[];
  /** Without what was undone */
  total: number;
  /** Paid at an offline desk, but not booked: the team still has to settle it */
  unbooked: { title: string; amount: number }[];
};
/** What the buyer gets of it, printed, as a PDF or behind the link of a reservation. */
export type BuyerReceipt = Pick<
  PurchaseReceipt,
  'number' | 'eventTitle' | 'eventPlace' | 'soldAt' | 'paymentMethod' | 'total'
> & {
  items: Pick<
    PurchaseReceipt['items'][number],
    'title' | 'amount' | 'listPrice' | 'discountPercent' | 'agreed' | 'directSale' | 'cancelledAt'
  >[];
};
export type ProofSelection = { productId: string; coding?: string };
export type EventFeatures = {
  purchaseProofs?: ProofSettings;
  discounts: boolean;
  discountStartsAt?: number | undefined;
  maxDiscountPercent: number;
  priceOffers: boolean;
  minimumPrice: boolean;
  questions: boolean;
  questionsDuringEventOnly: boolean;
  photosOptional: boolean;
  donations: boolean;
  donationPurpose?: string | undefined;
  volunteerPlan: boolean;
  timeSlots: boolean;
  extraDates?: ExtraDate[];
  publicCatalog: boolean;
  requiredFields?: string[] | undefined;
  maxItemsPerSeller?: number | undefined;
  maxItemsTotal?: number | undefined;
  /** By category id (#426) */
  maxItemsPerCategory?: Record<string, number> | undefined;
  labelFormat: 'small' | 'standard';
  priceOnLabel: boolean;
  labelMark: LabelMark;
  intakeFee?: number | undefined;
  intakeFeeMode?: IntakeFeeMode | undefined;
  payoutRounding?: PayoutRounding | null | undefined;
  minCommission?: number | undefined;
  maxFeesPerSeller?: number | undefined;
  feeGroups?: FeeGroup[] | undefined;
  privateSellersOnly: boolean;
  fixedSellerData: boolean;
  cardPayments: boolean;
  bankTransfer?: boolean | undefined;
  directSale: boolean;
  reservations: boolean;
  reservationsStartAt?: number | undefined;
  reservationsEndAt?: number | undefined;
  reservationsPickupUntil?: number | undefined;
  registrationOpen?: boolean | undefined;
  registrationStartsAt?: number | undefined;
  registrationEndsAt?: number | undefined;
  itemRegistrationOpen?: boolean | undefined;
  itemRegistrationEndsAt?: number | undefined;
};

/** How a reservation ended. */
export type ReservationEnd = 'pickedUp' | 'cancelled' | 'team' | 'expired' | 'lost';
/** Why a reservation does not hold an item any more. */
export type ReservationItemEnd = 'pickedUp' | 'sold' | 'returned' | 'removed' | 'team' | 'closed';

/** What the link in the mail shows. */
export type PublicReservation = {
  status: 'pending' | 'confirmed' | 'packed' | ReservationEnd;
  number?: number;
  name: string;
  confirmBy: number;
  pickupUntil: number;
  event: {
    _id: Id<'events'>;
    title: string;
    place: string;
    startDate: number;
    endDate: number;
  };
  items: {
    productId?: Id<'products'>;
    title: string;
    price?: number;
    releasedAs?: ReservationItemEnd;
  }[];
  total: number;
  /** Picked up: what was paid at the cash desk */
  receipt?: Omit<BuyerReceipt, 'eventTitle' | 'eventPlace'>;
};

/** Entry of "my reservations" of an account. */
export type MyReservation = Pick<PublicReservation, 'status' | 'number' | 'pickupUntil'> & {
  _id: Id<'reservations'>;
  itemCount: number;
  eventTitle: string;
  startDate: number;
  endDate: number;
};

/** With the link of the mail, or signed in with its address */
export type ReservationKey = { token: string } | { reservationId: Id<'reservations'> };

export type TeamReservation = {
  _id: Id<'reservations'>;
  number: number;
  name: string;
  /** Only for who may see the contact data of sellers */
  email?: string;
  confirmedAt: number;
  packedAt?: number;
  closedAt?: number;
  closedAs?: ReservationEnd;
  items: {
    productId?: Id<'products'>;
    title: string;
    price?: number;
    image?: Id<'_storage'>;
    sellerNumber?: number;
    sortCode?: number;
    locationLabel?: string;
    internalNote?: string;
    releasedAs?: ReservationItemEnd;
  }[];
};

export type IntakeFee = { perItem: number; items: number; total: number };

export type ProductWithEvents = {
  _id: Id<'products'>;
  _creationTime: number;
  moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
  attributes?: Record<string, string> | undefined;
  acceptsOffers?: boolean | undefined;
  minimumPrice?: number | undefined;
  labelPrintedAt?: number | undefined;
  updatedAt: number;
  title: string;
  vendorId: Id<'users'>;
  description: string;
  condition: 'new' | 'very-good' | 'good' | 'ok';
  images: Id<'_storage'>[];
  productCategory: Id<'categories'>;
  price: number;
  readyForSale: boolean;
  sold: boolean;
} & {
  eventIds: string[];
  discountPercent?: number | undefined;
  discountRules?: DiscountRules | undefined;
  pendingOfferCount?: number | undefined;
  unansweredQuestionCount?: number | undefined;
  isLocked: boolean;
  canDelete?: boolean | undefined;
  /** Where the item is: its state at the bazaar that matters now */
  eventStatus?: string | undefined;
  isAvailable?: boolean | undefined;
  sale?: SaleInfo | undefined;
  /** Kept by a bazaar as a donation (#423): like a sold item it is gone */
  donated?: boolean | undefined;
  /** Bazaars that may keep it as a donation when it does not sell */
  donationEvents?: string[] | undefined;
  /** A bazaar it is announced at prints the labels: the seller has no printer */
  teamPrints?: boolean | undefined;
};

/** The seller's item at one of its bazaars. */
export type ProductEventStatus = {
  eventId: Id<'events'>;
  eventTitle: string;
  status: ItemStatus;
  endDate: number;
};

/** One of the seller's items at a bazaar with what happens to it unsold (#423). */
export type DonationItem = {
  productId: Id<'products'>;
  title: string;
  price: number;
  image?: Id<'_storage'> | undefined;
  size?: string | undefined;
  status: EventProductStatus;
  released: boolean;
  autoReturned: boolean;
  /** Its label was printed and no longer fits; false while there never was one */
  reprint: boolean;
  /** Neither sold, handed back nor donated yet */
  changeable: boolean;
};

/** A pass for somebody else to pick up the unsold items (#420). */
export type PickupPassState = 'valid' | 'expired' | 'revoked' | 'used';

export type ProofItem = {
  /** Missing for a sold item whose product was deleted */
  productId?: Id<'products'> | undefined;
  title: string;
  category: string;
  attributes: CategoryAttribute[];
  price: number;
  status: string;
  soldFor?: number | undefined;
  soldAt?: number | undefined;
  seller: ProofSeller;
};

export type ProofSeller = {
  sellerNumber?: number | undefined;
  firstName?: string | undefined;
  lastName?: string | undefined;
  street?: string | undefined;
  zipCode?: string | undefined;
  city?: string | undefined;
  country?: string | undefined;
  phone?: string | undefined;
  email?: string | undefined;
  privateSellerConfirmedAt?: number | undefined;
  fromRecord: boolean;
};

/** The settlement of a bazaar for the organizers' records (§ 147 AO) */
export type SettlementExport = {
  event: {
    title: string;
    location: string;
    startDate: number;
    endDate: number;
    commission: number;
    /** ... but at least this many € per sold item (#362) */
    minCommission?: number | undefined;
    /** Fee cap per seller; with it the seller table has its column */
    maxFeesPerSeller?: number | undefined;
    /** The bazaar has fee groups; with it the seller table has a column for them */
    feeGroups?: boolean | undefined;
  };
  sales: SettlementSale[];
  sellers: SettlementSeller[];
};

export type SettlementSale = {
  soldAt: number;
  title: string;
  category: string;
  sellerNumber?: number | undefined;
  listPrice: number;
  /** The seller's discount, when the item was sold with one */
  discountPercent?: number | undefined;
  totalAmount: number;
  priceSource: SaleInfo['priceSource'];
  commission: number;
  payout: number;
  /** Paid to the seller at the item; the desk took only the commission */
  directSale: boolean;
};

export type SettlementSeller = {
  sellerNumber?: number | undefined;
  firstName?: string | undefined;
  lastName?: string | undefined;
  street?: string | undefined;
  zipCode?: string | undefined;
  city?: string | undefined;
  country?: string | undefined;
  revenue: number;
  commission: number;
  intakeFee: number;
  /** Fees above the cap given back; missing from older backends */
  feeCapCredit?: number;
  /** Fees paid when handing in, and the rounding: part of the payout; missing like above */
  prepaidFee?: number;
  payoutRounding?: number;
  /** Negative when the seller owes the bazaar */
  payout: number;
  paid: boolean;
  /** ... by bank transfer */
  paidByTransfer?: boolean;
  /** The fee group applied (#302) */
  feeGroup?: string | undefined;
};

export type SaleInfo = {
  listPrice: number;
  discountPercent?: number | undefined;
  priceSource: 'list' | 'offer' | 'negotiated';
  totalAmount: number;
  commission: number;
  /** What the seller gets from the bazaar; 0 at a direct sale */
  payout: number;
  /** The buyer paid the seller at the item; the seller paid the commission at the desk */
  directSale: boolean;
  /** The bazaar's least commission per item, not the percentage (#362) */
  minCommissionApplied?: boolean | undefined;
  soldAt: number;
};

export type TargetInfo = {
  label: string;
  /** The item a question was asked about */
  productTitle?: string | undefined;
  path?: string | undefined;
  ownerId?: Id<'users'> | undefined;
  ownerName?: string | undefined;
  isRestricted: boolean;
  exists: boolean;
};

export type UnreadMessages = { count: number; since: number };

export type VendorWithCalculations = {
  _id: Id<'users'>;
  _creationTime: number;
  name?: string | undefined;
  image?: string | undefined;
  email?: string | undefined;
  emailVerificationTime?: number | undefined;
  phone?: string | undefined;
  phoneVerificationTime?: number | undefined;
  isAnonymous?: boolean | undefined;
  firstName?: string | undefined;
  lastName?: string | undefined;
  street?: string | undefined;
  city?: string | undefined;
  zipCode?: string | undefined;
  country?: string | undefined;
  verificationToken?: string | undefined;
  isMailConfirmed?: boolean | undefined;
  status?: 'notVerified' | 'active' | 'inactive' | 'deleted' | 'banned' | undefined;
  lastLoginAt?: number | undefined;
  systemRole?: 'admin' | 'user' | undefined;
  needsOnboarding?: boolean | undefined;
  checkInToken?: string | undefined;
  checkInTokenExpires?: number | undefined;
  managedByEventId?: Id<'events'> | undefined;
  contactEmail?: string | undefined;
  notificationPrefs?:
    | {
        offers?: boolean | undefined;
        reminders?: boolean | undefined;
        sales?: boolean | undefined;
        questions?: boolean | undefined;
        buyer?: boolean | undefined;
        organizer?: boolean | undefined;
      }
    | undefined;
  unsubscribeToken?: string | undefined;
  locale?: 'de' | 'en' | undefined;
} & {
  totalRevenue: number;
  commission: number;
  intakeFee: IntakeFee;
  /** Fees above the cap (maxFeesPerSeller) the seller gets back */
  feeCapCredit: number;
  /** Fees paid when handing in; part of the payout. Missing from older backends, like the rest */
  prepaidFee?: number | undefined;
  /** What is still to be paid of them, at a bazaar with prepaid fees */
  prepaidFeeDue?: number | undefined;
  /** Sales less commission and intake fee, plus feeCapCredit and prepaidFee, with payoutRounding */
  payout: number;
  /** Added to a payout in cash (or taken off), so it needs no small coins */
  payoutRounding?: number | undefined;
  /** Direct sales: what the seller got from the buyers and keeps; not in the payout */
  receivedDirectly: number;
  paid: boolean;
  /** Settled by bank transfer, not from the cash box (#421) */
  paidByTransfer?: boolean | undefined;
  /**
   * Where the seller stands in the settlement (#330): settled, money still due, only unsold
   * items to give back, nothing open any more, or never handed anything in
   */
  /** How the seller wants the money, where the bazaar offers transfers; missing: not chosen */
  payoutMethod?: PayoutMethod | undefined;
  /** In a file for the bank nobody booked yet: must not be paid another way */
  pendingTransfer?: { exportedAt: number; amount: number } | undefined;
  /** Items still to be handed in */
  itemsAnnounced?: number | undefined;
  /** Unsold items still at the bazaar */
  itemsLeft?: number | undefined;
  /** Items only the nightly cron marked as returned: nobody has handed them over */
  itemsUnconfirmed?: number | undefined;
  /** Handed in, whatever became of them */
  itemsAccepted?: number | undefined;
  /** When the last item was accepted, and when the seller was settled */
  acceptedAt?: number | undefined;
  settledAt?: number | undefined;
  settlement: 'settled' | 'due' | 'itemsLeft' | 'clear' | 'nothingHandedIn';
  /** Sales to pay out or fees to collect, settled or not: counts in the progress */
  hasMoney: boolean;
  grossRevenue: number;
  totalDiscount: number;
  /** The viewer may not see the seller's amounts (right `sellerData`): they are 0 */
  amountsHidden?: boolean | undefined;
  isHelper: boolean;
  /**
   * Counts among the sellers. Helpers only with items of their own (#479): the others have no
   * seller number, or one from when every helper got one
   */
  sells: boolean;
  /** What the helper may do, in person and by shifts; only for helpers */
  helperPermissions?: HelperPermission[] | undefined;
  /** The rights the organizer gave the helper in person; missing when not appointed */
  ownPermissions?: HelperPermission[] | undefined;
  /** The rights that go with the helper's shifts in the volunteer plan */
  shiftPermissions?: HelperPermission[] | undefined;
  sellerNumber?: number | undefined;
  /** The seller's lasting code, on bazaars with universal labels */
  sortCode?: number | undefined;
  /** Bazaars with fixedSellerData: name and address are recorded (first item accepted) */
  detailsRecorded?: boolean | undefined;
  /** The organizer took the seller out of the bazaar */
  excluded?: Exclusion | undefined;
  /** The fee group whose fees apply (#302) */
  feeGroup?: VendorFeeGroup | undefined;
  /** The seller's commission in percent: their group's or the bazaar's; once paid out the one settled with */
  commissionPercent: number;
  /** The least commission in € per sold item that goes with it (#362) */
  minCommission?: number | undefined;
  /** Has not announced any item yet (#304); not for the team, walk-in or excluded sellers */
  withoutItems?: boolean | undefined;
  /** Has no printer: the team prints the labels */
  withoutPrinter?: boolean | undefined;
};

/** How a seller gets the payout (#421) */
export type PayoutMethod = 'cash' | 'transfer';

export type BankAccount = { holder: string; iban: string };

export type OwnPayout = {
  /** Missing: not chosen yet */
  method?: PayoutMethod | undefined;
  /** In full: only the seller sees it */
  account?: BankAccount | undefined;
  /** The name in the profile, to start with */
  name: string;
  /** Why the choice is final for the seller; the team can still change it */
  locked?: 'paid' | 'exported' | 'cash' | 'handedIn' | 'closed' | undefined;
};

export type SellerPayoutChoice = {
  method?: PayoutMethod | undefined;
  /** Missing for a transfer whose details cannot be used */
  holder?: string | undefined;
  /** Masked */
  iban?: string | undefined;
  exportedAt?: number | undefined;
  /** The amount in that file; the payout may have changed since */
  exportedAmount?: number | undefined;
  /** Who of the team noted it; missing when the seller chose */
  notedBy?: string | undefined;
};

/** A seller who gets or got money (#421, #429) */
export type Payout = {
  sellerId: Id<'users'>;
  sellerNumber?: number | undefined;
  name: string;
  amount: number;
  /**
   * What happens to the money: into the file for the bank, in cash, not chosen yet, a
   * transfer with unusable details, or already settled
   */
  group: 'transfer' | 'cash' | 'missing' | 'invalid' | 'paid';
  holder?: string | undefined;
  /** Masked */
  iban?: string | undefined;
  paidByTransfer: boolean;
  /** When the seller was last in a file for the bank */
  exportedAt?: number | undefined;
  /** The amount in that file; the payout may have changed since */
  exportedAmount?: number | undefined;
  /** In a file nobody booked yet: the next one leaves them out */
  inFile: boolean;
};

/** One payment in a file for the bank */
export type FilePayment = {
  sellerId: Id<'users'>;
  sellerNumber?: number | undefined;
  name: string;
  amount: number;
  /** Nobody knows yet, carried out and the seller settled, or not carried out */
  state: 'open' | 'booked' | 'released';
  /** The payout as it is now, where an open payment no longer fits it: not booked with the file */
  payoutNow?: number | undefined;
};

/** A file made for the bank and what became of it */
export type TransferFile = {
  _id: string;
  createdAt: number;
  /** Missing when the account is gone */
  createdBy?: string | undefined;
  messageId: string;
  total: number;
  /** By seller number */
  payments: FilePayment[];
};

export type PayoutOverview = {
  title: string;
  endDate: number;
  /** When the amounts were computed */
  asOf: number;
  /** Otherwise every open payout is cash */
  bankTransfer: boolean;
  /** By seller number */
  payouts: Payout[];
  /** The account the money goes out from, masked */
  payer?: BankAccount | undefined;
  /** The latest files, newest first */
  exports: {
    _id: string;
    createdAt: number;
    /** Null when the account is gone */
    createdBy?: string | null | undefined;
    messageId: string;
    payments: number;
    total: number;
  }[];
  /** Only the organizer makes the file: it holds every full IBAN */
  mayExport: boolean;
};

/** A seller's fee group as the team sees it (#302) */
export type VendorFeeGroup = {
  /** Missing once paid out: then the group as settled */
  id?: string | undefined;
  label: string;
  /** Self-declared and not checked yet: the intake confirms or takes it away first */
  pending: boolean;
  /** By the helper role, not chosen or put in */
  byRole: boolean;
  /** The group the seller chose or was put in, when another one applies */
  chosen?: string | undefined;
};

/** Whom an assignment of a fee group changes, and whom it leaves out with the reason (#443) */
export type FeeGroupAssignmentResult = {
  /** `applies`: the cheaper group by the helper role or shifts that stays in effect */
  changed: { sellerId: Id<'users'>; applies?: string | undefined }[];
  skipped: {
    sellerId: Id<'users'>;
    reason: 'paidOut' | 'notSeller' | 'unchanged' | 'proofPending';
  }[];
};

/** Who reads a note on a seller: only the team, or the seller as well (#435) */
export type SellerNoteAudience = 'team' | 'seller';

export type SellerNote = {
  text: string;
  version: string;
  updatedAt: number;
  /** Who wrote it last; missing when the account is gone */
  updatedBy?: string | undefined;
};

export type SellerNotes = { sellerId: Id<'users'> } & {
  [audience in SellerNoteAudience]?: SellerNote | undefined;
};

/** The signed-in seller's fee group at a bazaar (#302) */
export type MyFeeGroup = {
  chosen?: string | undefined;
  /** The group whose fees apply */
  applied?: string | undefined;
  /** Still to be checked at the intake */
  pending: boolean;
  decidedAt?: number | undefined;
  /** The seller can no longer change it */
  locked: boolean;
};

/** The organizer took a seller out of the bazaar (#252) */
export type Exclusion = { excludedAt: number; reason?: string | undefined };

/** The seller's own item the team turned down at a bazaar: not handed in on time */
export type MyRejection = {
  productId: Id<'products'>;
  title: string;
  image?: Id<'_storage'> | undefined;
  rejectedAt: number;
};

export interface FunctionReference<Kind extends 'query' | 'mutation', Args = any, Returns = any> {
  _type: Kind;
  _args: Args;
  _returnType: Returns;
}

export type InvitationStatus = 'waiting' | 'invited' | 'joined' | 'left' | 'declined';

/** Someone on the list of regular sellers (backend/src/modules/invitation_lists.rs) */
export interface InvitationListEntry {
  _id: Id<'eventInvitations'>;
  email: string;
  firstName?: string;
  lastName?: string;
  sellerNumber?: number;
  /** They declined or the deadline has passed: the number is for others again */
  numberReleased?: boolean;
  feeGroup?: string;
  status: InvitationStatus;
  sendAt?: number;
  sentAt?: number;
  remindedAt?: number;
  /** The seller once joined */
  userId?: Id<'users'>;
}

export interface InvitationList {
  entries: InvitationListEntry[];
  /** Not while the bazaar waits for its approval */
  canSend: boolean;
  remindable: number;
}

export interface InvitationListAdded {
  invited: number;
  withoutAccount: number;
  known: number;
  excluded: number;
  withoutEmail: number;
  renumbered: number;
}

/** Where an application for a place as seller stands (#419) */
export type ApplicationStatus = 'open' | 'waiting' | 'accepted' | 'declined' | 'withdrawn';

export interface EventApplication {
  _id: Id<'eventApplications'>;
  userId: Id<'users'>;
  name?: string;
  email?: string;
  zipCode?: string;
  city?: string;
  status: Exclude<ApplicationStatus, 'withdrawn'>;
  message?: string;
  feeGroupId?: string;
  appliedAt: number;
  decidedAt?: number;
  /** Earlier bazaars of the same organizer they sold at */
  earlier: number;
}

/** A seller of an earlier bazaar, and what stands in the way of taking them over (#418) */
export interface SourceSeller {
  userId: Id<'users'>;
  name: string;
  number?: number;
  /** Handed something in there */
  active: boolean;
  /** No address: created without an account instead of invited */
  withoutAccount: boolean;
  /** numberTaken: they come along with a new number */
  conflict?: 'known' | 'excluded' | 'numberTaken';
}

/** What somebody waits for: bazaars to sell at, to shop at, or both (#487) */
export type AlertInterest = 'sell' | 'shop' | 'both';

/** The place somebody waits for bazaars around (#445) */
export interface BazaarAlert {
  /** As the search shows it: "89073", "6900 (AT)", "Ulm" */
  place: string;
  radiusKm: number;
  interest: AlertInterest;
  enabled: boolean;
}

export interface Api {
  slots: {
    forEvent: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      { slots: OpenSlot[]; mine: OwnSlotBooking[] }
    >;
    entry: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      { event: SlotEvent; slots: OpenSlot[] } | null
    >;
    /** A visitor without an account reserves an entry; the answer comes by email */
    reserve: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        slotId: string;
        name: string;
        email: string;
        places: number;
        locale: Locale;
      },
      null
    >;
    book: FunctionReference<'mutation', { eventId: Id<'events'>; slotId: string }, null>;
    cancel: FunctionReference<'mutation', { eventId: Id<'events'>; bookingId: string }, null>;
    byToken: FunctionReference<'query', { token: string }, SlotReservation | null>;
    confirm: FunctionReference<'mutation', { token: string }, null>;
    cancelByToken: FunctionReference<'mutation', { token: string }, null>;
    overview: FunctionReference<'query', { eventId: Id<'events'> }, TeamSlot[]>;
    bookings: FunctionReference<'query', { eventId: Id<'events'>; slotId: string }, Attendee[]>;
    find: FunctionReference<
      'query',
      { eventId: Id<'events'>; text?: string; sellerId?: Id<'users'> },
      Attendee[]
    >;
    setArrived: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; bookingId: string; arrived: boolean },
      null
    >;
    add: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        purpose: SlotPurpose;
        slots: { start: number; end: number }[];
        capacity: number;
      },
      null
    >;
    edit: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; slotId: string; start: number; end: number; capacity: number },
      null
    >;
    remove: FunctionReference<'mutation', { eventId: Id<'events'>; slotId: string }, null>;
    addGuest: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; slotId: string; name: string },
      null
    >;
    removeBooking: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; bookingId: string },
      null
    >;
  };
  volunteers: {
    plan: FunctionReference<'query', { eventId: Id<'events'>; roster?: boolean }, VolunteerPlan>;
    change: FunctionReference<'mutation', { eventId: Id<'events'>; action: VolunteerAction }, null>;
  };
  /** Signing up for the volunteer plan without an account */
  volunteerGuests: {
    getLink: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      { token: string; open: boolean; live: boolean } | null
    >;
    setLink: FunctionReference<'mutation', { eventId: Id<'events'>; open: boolean }, null>;
    getByLink: FunctionReference<'query', { token: string }, GuestPlan | null>;
    signUp: FunctionReference<
      'mutation',
      { token: string; name: string; email: string; wishes: GuestWish[]; locale?: Locale },
      null
    >;
    getMine: FunctionReference<'query', { token: string }, GuestSignup | null>;
    confirm: FunctionReference<'mutation', { token: string }, { joined: number; missed: string[] }>;
    withdraw: FunctionReference<'mutation', { token: string; entryId: string }, null>;
  };
  /** Mails about new bazaars and opened registrations near a place (#445, #487) */
  bazaarAlerts: {
    getMine: FunctionReference<'query', EmptyObject, BazaarAlert | null>;
    /** Switches the mails on as well */
    save: FunctionReference<
      'mutation',
      { place: string; radiusKm: number; interest: AlertInterest },
      null
    >;
    setEnabled: FunctionReference<'mutation', { enabled: boolean }, null>;
    remove: FunctionReference<'mutation', EmptyObject, null>;
  };
  auth: {
    isAuthenticated: FunctionReference<'query', EmptyObject, boolean>;
  };
  authProviders: {
    configured: FunctionReference<
      'query',
      EmptyObject,
      { google: boolean; github: boolean; oidc?: boolean }
    >;
  };
  broadcasts: {
    getBroadcastPreview: FunctionReference<
      'query',
      {
        eventId: Id<'events'>;
        audience: BroadcastAudience;
        chosen?: ChosenHelpers;
      },
      {
        recipients: number;
        /** For messages to helpers: sign-ups of people nobody can write to */
        withoutAddress?: number;
        /** Of these, sellers and helpers who cannot sign in and open files */
        withoutAccount?: number;
        left: number;
        importantLeft: number;
      }
    >;
    sendSellerBroadcast: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        subject: string;
        body: string;
        audience: BroadcastAudience;
        chosen?: ChosenHelpers;
        important: boolean;
        attachments?: DocumentArgs[];
      },
      number
    >;
    /** Where the mail of a message with files leads; null for everybody else */
    getMessage: FunctionReference<
      'query',
      { id: Id<'eventBroadcasts'> },
      (BroadcastView & { eventId: Id<'events'>; eventTitle: string }) | null
    >;
    getMyUnreadMessages: FunctionReference<
      'query',
      EmptyObject,
      { [x: Id<'events'>]: UnreadMessages }
    >;
    listEventBroadcasts: FunctionReference<'query', { eventId: Id<'events'> }, BroadcastView[]>;
  };
  documents: {
    discardUploads: FunctionReference<'mutation', { fileIds: string[] }, null>;
  };
  categories: {
    createCategory: FunctionReference<
      'mutation',
      {
        parentCategory?: Id<'categories'> | undefined;
        label: string;
        translations?: CategoryTranslations | undefined;
        fields?: string[] | undefined;
      },
      Id<'categories'>
    >;
    updateCategory: FunctionReference<
      'mutation',
      {
        categoryId: Id<'categories'>;
        label: string;
        translations: CategoryTranslations;
        /** Unset: a main category */
        parentCategory?: Id<'categories'> | undefined;
        /** Unset: those of the main category */
        fields?: string[] | undefined;
      },
      null
    >;
    deleteCategory: FunctionReference<'mutation', { categoryId: Id<'categories'> }, null>;
    listForAdmin: FunctionReference<
      'query',
      EmptyObject,
      (Doc<'categories'> & { productCount: number; eventCount: number; childCount: number })[]
    >;
    getAllCategories: FunctionReference<'query', EmptyObject, Doc<'categories'>[]>;
    listFields: FunctionReference<'query', EmptyObject, CategoryField[]>;
    listFieldsForAdmin: FunctionReference<
      'query',
      EmptyObject,
      (CategoryField & { categoryCount: number })[]
    >;
    saveField: FunctionReference<
      'mutation',
      {
        /** Unset: a new field */
        fieldId?: string | undefined;
        label: string;
        labelEn?: string | undefined;
        placeholder?: string | undefined;
        placeholderEn?: string | undefined;
        hint?: string | undefined;
        hintEn?: string | undefined;
        short: boolean;
      },
      string
    >;
    deleteField: FunctionReference<'mutation', { fieldId: string }, null>;
  };
  eventLocationCategories: {
    listForEvent: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        _id: Id<'eventLocationCategories'>;
        _creationTime: number;
        eventId: Id<'events'>;
        label: string;
      }[]
    >;
    createCategory: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; label: string },
      Id<'eventLocationCategories'>
    >;
    updateCategoryLabel: FunctionReference<
      'mutation',
      { label: string; categoryId: Id<'eventLocationCategories'> },
      null
    >;
    deleteCategory: FunctionReference<
      'mutation',
      { categoryId: Id<'eventLocationCategories'> },
      null
    >;
  };
  eventProducts: {
    /** Items per category and size, to plan the set-up (#424) */
    getSetupCounts: FunctionReference<'query', { eventId: Id<'events'> }, SetupCount[]>;
    addProductToEvent: FunctionReference<
      'mutation',
      {
        status?: 'sold' | 'announced' | 'available' | 'returned' | undefined;
        eventId: Id<'events'>;
        productId: Id<'products'>;
      },
      Id<'eventProducts'>
    >;
    removeProductFromEvent: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        productId: Id<'products'>;
      },
      null
    >;
    setProductEvents: FunctionReference<
      'mutation',
      { productId: Id<'products'>; eventIds: Id<'events'>[] },
      Id<'eventProducts'>[]
    >;
    getEventIdsForProduct: FunctionReference<
      'query',
      { productId: Id<'products'> },
      Id<'events'>[]
    >;
    getEventLocationsForProduct: FunctionReference<
      'query',
      { productId: Id<'products'> },
      { eventId: Id<'events'>; locationLabel: string | undefined }[]
    >;
    getMyEventProductStatuses: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        productId: Id<'products'>;
        status: ItemStatus;
        discountPercent: number | undefined;
        /** Left to the bazaar as a donation when it does not sell (#423) */
        donationReleased?: boolean | undefined;
      }[]
    >;
    getFixedItemData: FunctionReference<
      'query',
      { productId: Id<'products'> },
      { fixed: boolean; fieldKeys: string[] }
    >;
    isProductLockedForSeller: FunctionReference<'query', { productId: Id<'products'> }, boolean>;
    getProductsForEvent: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        eventProductId: Id<'eventProducts'>;
        status: EventProductStatus;
        discountPercent: number | undefined;
        locationCategoryId: Id<'eventLocationCategories'> | undefined;
        locationLabel: string | undefined;
        moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
        _creationTime: number;
        updatedAt: number;
        title: string;
        vendorId: Id<'users'>;
        description: string;
        condition: 'new' | 'very-good' | 'good' | 'ok';
        images: Id<'_storage'>[];
        productCategory: Id<'categories'>;
        price: number;
        readyForSale: boolean;
        sold: boolean;
        attributes?: Record<string, string> | undefined;
        acceptsOffers?: boolean | undefined;
        _id: Id<'products'>;
      }[]
    >;
    getProductsForEventManagement: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        eventProductId: Id<'eventProducts'>;
        status: EventProductStatus;
        discountPercent: number | undefined;
        locationCategoryId: Id<'eventLocationCategories'> | undefined;
        locationLabel: string | undefined;
        internalNote: string | undefined;
        sale: SaleInfo | undefined;
        /** Returned by the nightly cron after the bazaar (#305) */
        autoReturnedAt?: number | undefined;
        /** Returned by settling the seller; taking that back can restore it (#411) */
        returnedBySettlement?: boolean | undefined;
        /** The seller leaves it to the bazaar as a donation when it does not sell (#423) */
        donationReleased?: boolean | undefined;
        /** The mark on its label does not fit that choice any more */
        donationLabelOutdated?: boolean | undefined;
        /** The team did not find it when giving back what was not sold (#495) */
        missing?: boolean | undefined;
        /** Taken in, and somebody reserved it or agreed a price */
        reserved?: boolean | undefined;
        _id: Id<'products'>;
        _creationTime: number;
        moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
        attributes?: Record<string, string> | undefined;
        acceptsOffers?: boolean | undefined;
        minimumPrice?: number | undefined;
        updatedAt: number;
        title: string;
        vendorId: Id<'users'>;
        description: string;
        condition: 'new' | 'very-good' | 'good' | 'ok';
        images: Id<'_storage'>[];
        productCategory: Id<'categories'>;
        price: number;
        readyForSale: boolean;
        sold: boolean;
      }[]
    >;
    getEventProduct: FunctionReference<
      'query',
      {
        eventId: Id<'events'>;
        productId: Id<'products'>;
      },
      {
        product: {
          _id: Id<'products'>;
          _creationTime: number;
          moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
          attributes?: Record<string, string> | undefined;
          acceptsOffers?: boolean | undefined;
          minimumPrice?: number | undefined;
          updatedAt: number;
          title: string;
          vendorId: Id<'users'>;
          description: string;
          condition: 'new' | 'very-good' | 'good' | 'ok';
          images: Id<'_storage'>[];
          productCategory: Id<'categories'>;
          price: number;
          readyForSale: boolean;
          sold: boolean;
        };
        vendor: {
          _id: Id<'users'>;
          _creationTime: number;
          name?: string | undefined;
          image?: string | undefined;
          email?: string | undefined;
          emailVerificationTime?: number | undefined;
          phone?: string | undefined;
          phoneVerificationTime?: number | undefined;
          isAnonymous?: boolean | undefined;
          firstName?: string | undefined;
          lastName?: string | undefined;
          street?: string | undefined;
          city?: string | undefined;
          zipCode?: string | undefined;
          country?: string | undefined;
          verificationToken?: string | undefined;
          isMailConfirmed?: boolean | undefined;
          status?: 'notVerified' | 'active' | 'inactive' | 'deleted' | 'banned' | undefined;
          lastLoginAt?: number | undefined;
          systemRole?: 'admin' | 'user' | undefined;
          needsOnboarding?: boolean | undefined;
          checkInToken?: string | undefined;
          checkInTokenExpires?: number | undefined;
          managedByEventId?: Id<'events'> | undefined;
          contactEmail?: string | undefined;
          notificationPrefs?:
            | {
                offers?: boolean | undefined;
                reminders?: boolean | undefined;
                sales?: boolean | undefined;
                questions?: boolean | undefined;
                buyer?: boolean | undefined;
                organizer?: boolean | undefined;
              }
            | undefined;
          unsubscribeToken?: string | undefined;
          locale?: 'de' | 'en' | undefined;
        } | null;
        locationLabel: string | undefined;
        /** Taken in, and somebody reserved it or agreed a price */
        reserved: boolean;
        _id: Id<'eventProducts'>;
        _creationTime: number;
        discountPercent?: number | undefined;
        locationCategoryId?: Id<'eventLocationCategories'> | undefined;
        internalNote?: string | undefined;
        status: EventProductStatus;
        eventId: Id<'events'>;
        productId: Id<'products'>;
      } | null
    >;
    setEventProductNote: FunctionReference<
      'mutation',
      {
        note: string;
        eventProductId: Id<'eventProducts'>;
        /** The note the team saw ("" for none); refused if someone changed it since */
        fromNote?: string | undefined;
      },
      null
    >;
    updateProductDiscount: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        productId: Id<'products'>;
        discountPercent: number;
      },
      null
    >;
    updateProductStatus: FunctionReference<
      'mutation',
      {
        locationCategoryId?: Id<'eventLocationCategories'> | undefined;
        /**
         * Sold only by purchases.*; rejecting has its own functions. `announced` takes back an
         * acceptance: not once reserved, sold, handed back or settled (#469)
         */
        status: 'announced' | 'available' | 'returned';
        eventProductId: Id<'eventProducts'>;
        /** The status the team saw; refused if the item has moved on since */
        fromStatus?: 'sold' | 'announced' | 'available' | 'returned' | undefined;
      },
      Id<'eventProducts'>
    >;
    markAllVendorProductsAvailable: FunctionReference<
      'mutation',
      { vendorId: Id<'users'>; eventId: Id<'events'>; seenProductIds?: Id<'products'>[] },
      { updatedCount: number }
    >;
    /**
     * After the bazaar: returns the given items still available at once (#305), not those
     * of sellers paid out. Sold, announced and rejected items stay.
     */
    returnLeftovers: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; productIds: Id<'products'>[] },
      { returnedCount: number; sellerCount: number }
    >;
    /** Everything unsold goes back to a seller who is here; the money is settled on its own */
    returnToSeller: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        sellerId: Id<'users'>;
        /** Items the team keeps as a donation (#423) */
        donatedProductIds?: Id<'products'>[] | undefined;
      },
      { returned: number }
    >;
    undoReturn: FunctionReference<
      'mutation',
      { eventProductId: Id<'eventProducts'> },
      { success: boolean }
    >;
    /**
     * Turns down announced items the sellers did not hand in on time (only the given ones,
     * optionally of one seller); each seller gets one mail. They cannot be announced there
     * again.
     */
    rejectNotHandedIn: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        vendorId?: Id<'users'> | undefined;
        productIds: Id<'products'>[];
      },
      { rejectedCount: number; sellerCount: number }
    >;
    /** The item is announced again, as before */
    undoRejection: FunctionReference<
      'mutation',
      { eventProductId: Id<'eventProducts'> },
      { success: boolean }
    >;
    /** Marks an unsold item nobody finds, or found again; its status and fees stay (#495) */
    setMissing: FunctionReference<
      'mutation',
      { eventProductId: Id<'eventProducts'>; missing: boolean },
      null
    >;
    /** The signed-in seller's items turned down at this bazaar, newest first */
    getMyRejections: FunctionReference<'query', { eventId: Id<'events'> }, MyRejection[]>;
  };
  eventRoles: {
    getVendorsForEvent: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      VendorWithCalculations[]
    >;
    getMyRolesForEvent: FunctionReference<'query', { eventId: Id<'events'> }, string[]>;
    /** What the signed-in user may do at the event; empty outside the team */
    getMyPermissionsForEvent: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      HelperPermission[]
    >;
    getMyRolesForEvents: FunctionReference<
      'query',
      { eventIds: Id<'events'>[] },
      { eventId: Id<'events'>; roles: ('organizer' | 'seller' | 'coorganizer')[] }[]
    >;
    addCoOrganizerForEvent: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; userId: Id<'users'>; permissions?: HelperPermission[] | undefined },
      { success: boolean }
    >;
    setHelperPermissions: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; userId: Id<'users'>; permissions: HelperPermission[] },
      { success: boolean }
    >;
    removeCoOrganizerForEvent: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; userId: Id<'users'> },
      { success: boolean }
    >;
    transferOrganizer: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; userId: Id<'users'> },
      { success: boolean }
    >;
  };
  invitationLists: {
    get: FunctionReference<'query', { eventId: Id<'events'> }, InvitationList>;
    /** What an earlier bazaar has to take over; null for its helpers */
    getSource: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      { sellers: number; active: number; withoutEmail: number; helpers: number } | null
    >;
    importPeople: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        people: {
          firstName?: string;
          lastName?: string;
          email?: string;
          phone?: string;
          number?: number;
          feeGroupId?: string;
        }[];
        createWithoutEmail: boolean;
      },
      InvitationListAdded
    >;
    addFromEvent: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        fromEventId: Id<'events'>;
        onlyActive?: boolean;
        /** Only these of its sellers */
        sellerIds?: Id<'users'>[];
      },
      InvitationListAdded
    >;
    /** Who can come along from an earlier bazaar; eventId: the bazaar they go to */
    previewSource: FunctionReference<
      'query',
      { fromEventId: Id<'events'>; eventId?: Id<'events'> },
      SourceSeller[]
    >;
    /** Until when the numbers wait; null: until the bazaar is over */
    reserveNumbers: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; until: number | null },
      null
    >;
    /** null takes the plan back */
    plan: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; sendAt: number | null },
      { count: number }
    >;
    remind: FunctionReference<'mutation', { eventId: Id<'events'> }, { count: number }>;
    remove: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; invitationIds: Id<'eventInvitations'>[] },
      { count: number }
    >;
  };
  eventApplications: {
    apply: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        accessCode?: string | undefined;
        privateSeller?: boolean | undefined;
        feeGroupId?: string | undefined;
        message?: string | undefined;
      },
      { success: boolean }
    >;
    withdraw: FunctionReference<'mutation', { eventId: Id<'events'> }, { success: boolean }>;
    /** null for visitors; without status: never applied */
    getMine: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        status?: ApplicationStatus;
        appliedAt?: number;
        /** What the team wrote with "waiting" or "declined" */
        answer?: string;
        invited: boolean;
      } | null
    >;
    getMyApplications: FunctionReference<
      'query',
      EmptyObject,
      {
        event: Doc<'events'>;
        status: Extract<ApplicationStatus, 'open' | 'waiting' | 'declined'>;
        appliedAt: number;
        answer?: string;
      }[]
    >;
    /** For the organizer only */
    list: FunctionReference<'query', { eventId: Id<'events'> }, EventApplication[]>;
    decide: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        applicationIds: Id<'eventApplications'>[];
        decision: 'accept' | 'wait' | 'decline';
        message?: string | undefined;
      },
      { count: number }
    >;
  };
  eventInvitations: {
    send: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        email: string;
        helper: boolean;
        /** A seller without an account who goes on with their own */
        walkInId?: Id<'users'>;
      },
      /** waits: the mail goes out once the bazaar is published */
      { success: boolean; waits: boolean }
    >;
    revoke: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; invitationId: Id<'eventInvitations'> },
      { success: boolean }
    >;
    listOpen: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        _id: Id<'eventInvitations'>;
        email: string;
        helper: boolean;
        /** The mail goes out once the bazaar is published */
        waits: boolean;
        sentAt: number;
      }[]
    >;
    getByToken: FunctionReference<
      'query',
      { token: string },
      {
        email: string;
        helper: boolean;
        firstName?: string;
        lastName?: string;
        /** Kept for them from the bazaars before */
        sellerNumber?: number;
        /** So long the number waits; without: until the bazaar is over */
        sellerNumberUntil?: number;
        /** Name of the fee group the organizer put them in */
        feeGroup?: string;
        /** They said no; the link still lets them change their mind */
        declined: boolean;
        /** The team recorded items for them already */
        walkIn: boolean;
        event: NonNullable<Api['events']['getPublicEventForViewer']['_returnType']>;
      } | null
    >;
    decline: FunctionReference<'mutation', { token: string }, { success: boolean }>;
  };
  eventExclusions: {
    exclude: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; userId: Id<'users'>; reason?: string | undefined },
      { success: boolean }
    >;
    readmit: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; userId: Id<'users'> },
      { success: boolean }
    >;
    /** Whether the organizer excluded the signed-in user, and why */
    getMine: FunctionReference<'query', { eventId: Id<'events'> }, Exclusion | null>;
    /** The bazaars the organizer excluded the signed-in user from, for "Meine Basare" */
    getMyExcludedEvents: FunctionReference<
      'query',
      { includePast?: boolean | undefined },
      { event: Doc<'events'>; exclusion: Exclusion }[]
    >;
  };
  eventSeller: {
    joinEvent: FunctionReference<
      'mutation',
      {
        accessCode?: string | undefined;
        privateSeller?: boolean | undefined;
        invitation?: string | undefined;
        /** A self-declared fee group, checked at the intake (#302) */
        feeGroupId?: string | undefined;
        eventId: Id<'events'>;
      },
      /** null: invited as helper, so there is no seller */
      Id<'eventSeller'> | null
    >;
    /** Unregisters every seller without items (#304); returns how many */
    removeSellersWithoutItems: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; message?: string | undefined },
      number
    >;
    /** What the organizer tells those who are in (#447); null for everyone else */
    getWelcome: FunctionReference<'query', { eventId: Id<'events'> }, string | null>;
    isEventSellerForEvent: FunctionReference<'query', { eventId: Id<'events'> }, boolean>;
    checkAccessCode: FunctionReference<
      'mutation',
      { accessCode?: string | undefined; eventId: Id<'events'> },
      boolean
    >;
    settleVendor: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        vendorUserId: Id<'users'>;
        /** Unsold items the team keeps as a donation (#423); the others go back */
        donatedProductIds?: Id<'products'>[] | undefined;
        /** Those the seller leaves here just now, at the table */
        leftProductIds?: Id<'products'>[] | undefined;
        /** Only the money: the unsold items stay as they are */
        keepItems?: boolean | undefined;
        registerId?: Id<'cashRegisters'> | undefined;
      },
      { returned: number }
    >;
    unmarkVendorPayoutReceived: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        vendorUserId: Id<'users'>;
        /** Also put the items this settlement returned back on sale (#411) */
        restoreItems?: boolean | undefined;
      },
      { restored: number }
    >;
  };
  feePayments: {
    /** The seller paid what is due (`prepaidFeeDue`) when handing in */
    collect: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        sellerId: Id<'users'>;
        amount: number;
        method: PayoutMethod;
        registerId?: Id<'cashRegisters'> | undefined;
      },
      { amount: number }
    >;
    /** It was not paid after all, or went back */
    undo: FunctionReference<'mutation', { eventId: Id<'events'>; sellerId: Id<'users'> }, null>;
  };
  feeGroups: {
    getMyFeeGroup: FunctionReference<'query', { eventId: Id<'events'> }, MyFeeGroup | null>;
    /** The seller chooses a self-declared group, or none, until the first item is accepted */
    chooseFeeGroup: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; groupId: string | null },
      null
    >;
    /** The team saw the proof at the intake */
    confirmFeeGroup: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; sellerId: Id<'users'> },
      null
    >;
    /** The proof is missing: the bazaar's fees apply */
    removeFeeGroup: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; sellerId: Id<'users'> },
      null
    >;
    /** The organizer puts a seller in a group by hand, or takes them out */
    assignFeeGroup: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; sellerId: Id<'users'>; groupId: string | null },
      null
    >;
    /** What assigning a group to several sellers would change now (#443) */
    previewAssignment: FunctionReference<
      'query',
      { eventId: Id<'events'>; sellerIds: Id<'users'>[]; groupId: string | null },
      FeeGroupAssignmentResult
    >;
    /** Puts several sellers in a group, or takes them out; leaves out whom it cannot change */
    assignFeeGroupToSellers: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; sellerIds: Id<'users'>[]; groupId: string | null },
      FeeGroupAssignmentResult
    >;
  };
  events: {
    getFeeLock: FunctionReference<'query', { eventId: Id<'events'> }, { locked: boolean } | null>;
    getMyEventDraft: FunctionReference<
      'query',
      Record<string, never>,
      { draft: unknown; updatedAt: number } | null
    >;
    saveEventDraft: FunctionReference<'mutation', { draft: unknown }, null>;
    deleteEventDraft: FunctionReference<'mutation', Record<string, never>, null>;
    getMyEvents: FunctionReference<
      'query',
      { includePast?: boolean | undefined },
      {
        _id: Id<'events'>;
        _creationTime: number;
        moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
        coverImage?: Id<'_storage'> | undefined;
        eventMapImage?: Id<'_storage'> | undefined;
        /** Picture of the region of a bazaar for its region (#304), made by the app */
        regionMapImage?: Id<'_storage'> | undefined;
        isApproved?: boolean | undefined;
        approvalStatus?: 'approved' | 'pending' | 'rejected' | undefined;
        /** Not published before publishAt, without one until the organizer does it (#376) */
        heldBack?: boolean | undefined;
        publishAt?: number | undefined;
        approvedAt?: number | undefined;
        approvedBy?: Id<'users'> | undefined;
        rejectedAt?: number | undefined;
        rejectedBy?: Id<'users'> | undefined;
        rejectionReason?: string | undefined;
        accessCode?: string | undefined;
        vendorLimit?: number | undefined;
        /** Places taken by sellers, only with a vendorLimit */
        sellerCount?: number | undefined;
        lastSellerNumber?: number | undefined;
        saleFeeFixed?: number | undefined;
        saleFeePercentage?: number | undefined;
        features?:
          | {
              questions?: boolean | undefined;
              minimumPrice?: boolean | undefined;
              discounts?: boolean | undefined;
              discountStartsAt?: number | undefined;
              maxDiscountPercent?: number | undefined;
              priceOffers?: boolean | undefined;
              questionsDuringEventOnly?: boolean | undefined;
              photosOptional?: boolean | undefined;
              donations?: boolean | undefined;
              donationPurpose?: string | undefined;
              volunteerPlan?: boolean | undefined;
              timeSlots?: boolean | undefined;
              printHelp?: boolean | undefined;
              extraDates?: ExtraDate[] | undefined;
              publicCatalog?: boolean | undefined;
              requiredFields?: string[] | undefined;
              maxItemsPerSeller?: number | undefined;
              maxItemsTotal?: number | undefined;
              /** By category id (#426) */
              maxItemsPerCategory?: Record<string, number> | undefined;
              labelFormat?: 'small' | 'standard' | undefined;
              priceOnLabel?: boolean | undefined;
              labelMark?: LabelMark | undefined;
              intakeFee?: number | undefined;
              intakeFeeMode?: IntakeFeeMode | undefined;
              payoutRounding?: PayoutRounding | null | undefined;
              minCommission?: number | undefined;
              maxFeesPerSeller?: number | undefined;
              feeGroups?: FeeGroup[] | undefined;
              privateSellersOnly?: boolean | undefined;
              purchaseProofs?: ProofSettings;
              fixedSellerData?: boolean | undefined;
              cardPayments?: boolean | undefined;
              bankTransfer?: boolean | undefined;
              directSale?: boolean | undefined;
              reservations?: boolean | undefined;
              reservationsStartAt?: number | undefined;
              reservationsEndAt?: number | undefined;
              reservationsPickupUntil?: number | undefined;
            }
          | undefined;
        sellerLogistics?:
          | {
              dropoffStart?: number | undefined;
              dropoffEnd?: number | undefined;
              pickupStart?: number | undefined;
              pickupEnd?: number | undefined;
            }
          | undefined;
        remindersSent?: { dayBefore?: number | undefined; pickup?: number | undefined } | undefined;
        categories: Id<'categories'>[];
        title: string;
        description: string;
        location: string;
        street?: string | undefined;
        postalCode?: string | undefined;
        city?: string | undefined;
        country?: string | undefined;
        startDate: number;
        endDate: number;
        contactInfo: string;
        services: string[];
        visibility: 'public' | 'logged-in' | 'approved';
        commission: number;
        organizerId: Id<'users'>;
      }[]
    >;
    get: FunctionReference<
      'query',
      { includePast?: boolean | undefined },
      {
        _id: Id<'events'>;
        _creationTime: number;
        moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
        coverImage?: Id<'_storage'> | undefined;
        eventMapImage?: Id<'_storage'> | undefined;
        /** Picture of the region of a bazaar for its region (#304), made by the app */
        regionMapImage?: Id<'_storage'> | undefined;
        isApproved?: boolean | undefined;
        approvalStatus?: 'approved' | 'pending' | 'rejected' | undefined;
        /** Not published before publishAt, without one until the organizer does it (#376) */
        heldBack?: boolean | undefined;
        publishAt?: number | undefined;
        approvedAt?: number | undefined;
        approvedBy?: Id<'users'> | undefined;
        rejectedAt?: number | undefined;
        rejectedBy?: Id<'users'> | undefined;
        rejectionReason?: string | undefined;
        accessCode?: string | undefined;
        vendorLimit?: number | undefined;
        /** Places taken by sellers, only with a vendorLimit */
        sellerCount?: number | undefined;
        lastSellerNumber?: number | undefined;
        saleFeeFixed?: number | undefined;
        saleFeePercentage?: number | undefined;
        features?:
          | {
              questions?: boolean | undefined;
              minimumPrice?: boolean | undefined;
              discounts?: boolean | undefined;
              discountStartsAt?: number | undefined;
              maxDiscountPercent?: number | undefined;
              priceOffers?: boolean | undefined;
              questionsDuringEventOnly?: boolean | undefined;
              photosOptional?: boolean | undefined;
              donations?: boolean | undefined;
              donationPurpose?: string | undefined;
              volunteerPlan?: boolean | undefined;
              timeSlots?: boolean | undefined;
              printHelp?: boolean | undefined;
              extraDates?: ExtraDate[] | undefined;
              publicCatalog?: boolean | undefined;
              requiredFields?: string[] | undefined;
              maxItemsPerSeller?: number | undefined;
              maxItemsTotal?: number | undefined;
              /** By category id (#426) */
              maxItemsPerCategory?: Record<string, number> | undefined;
              labelFormat?: 'small' | 'standard' | undefined;
              priceOnLabel?: boolean | undefined;
              labelMark?: LabelMark | undefined;
              intakeFee?: number | undefined;
              intakeFeeMode?: IntakeFeeMode | undefined;
              payoutRounding?: PayoutRounding | null | undefined;
              minCommission?: number | undefined;
              maxFeesPerSeller?: number | undefined;
              feeGroups?: FeeGroup[] | undefined;
              privateSellersOnly?: boolean | undefined;
              purchaseProofs?: ProofSettings;
              fixedSellerData?: boolean | undefined;
              cardPayments?: boolean | undefined;
              bankTransfer?: boolean | undefined;
              directSale?: boolean | undefined;
              reservations?: boolean | undefined;
              reservationsStartAt?: number | undefined;
              reservationsEndAt?: number | undefined;
              reservationsPickupUntil?: number | undefined;
            }
          | undefined;
        sellerLogistics?:
          | {
              dropoffStart?: number | undefined;
              dropoffEnd?: number | undefined;
              pickupStart?: number | undefined;
              pickupEnd?: number | undefined;
            }
          | undefined;
        remindersSent?: { dayBefore?: number | undefined; pickup?: number | undefined } | undefined;
        categories: Id<'categories'>[];
        title: string;
        description: string;
        location: string;
        street?: string | undefined;
        postalCode?: string | undefined;
        city?: string | undefined;
        country?: string | undefined;
        startDate: number;
        endDate: number;
        contactInfo: string;
        services: string[];
        visibility: 'public' | 'logged-in' | 'approved';
        commission: number;
        organizerId: Id<'users'>;
      }[]
    >;
    getEventsForAdmin: FunctionReference<
      'query',
      EmptyObject,
      {
        isApproved: boolean;
        approvalStatus: 'approved' | 'pending' | 'rejected';
        /** Not published before publishAt, without one until the organizer does it (#376) */
        heldBack?: boolean | undefined;
        publishAt?: number | undefined;
        organizerName: string | undefined;
        organizerEmail: string | undefined;
        _id: Id<'events'>;
        _creationTime: number;
        moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
        coverImage?: Id<'_storage'> | undefined;
        eventMapImage?: Id<'_storage'> | undefined;
        /** Picture of the region of a bazaar for its region (#304), made by the app */
        regionMapImage?: Id<'_storage'> | undefined;
        approvedAt?: number | undefined;
        approvedBy?: Id<'users'> | undefined;
        rejectedAt?: number | undefined;
        rejectedBy?: Id<'users'> | undefined;
        rejectionReason?: string | undefined;
        accessCode?: string | undefined;
        vendorLimit?: number | undefined;
        /** Places taken by sellers, only with a vendorLimit */
        sellerCount?: number | undefined;
        lastSellerNumber?: number | undefined;
        saleFeeFixed?: number | undefined;
        saleFeePercentage?: number | undefined;
        features?:
          | {
              questions?: boolean | undefined;
              minimumPrice?: boolean | undefined;
              discounts?: boolean | undefined;
              discountStartsAt?: number | undefined;
              maxDiscountPercent?: number | undefined;
              priceOffers?: boolean | undefined;
              questionsDuringEventOnly?: boolean | undefined;
              photosOptional?: boolean | undefined;
              donations?: boolean | undefined;
              donationPurpose?: string | undefined;
              volunteerPlan?: boolean | undefined;
              timeSlots?: boolean | undefined;
              printHelp?: boolean | undefined;
              extraDates?: ExtraDate[] | undefined;
              publicCatalog?: boolean | undefined;
              requiredFields?: string[] | undefined;
              maxItemsPerSeller?: number | undefined;
              maxItemsTotal?: number | undefined;
              /** By category id (#426) */
              maxItemsPerCategory?: Record<string, number> | undefined;
              labelFormat?: 'small' | 'standard' | undefined;
              priceOnLabel?: boolean | undefined;
              labelMark?: LabelMark | undefined;
              intakeFee?: number | undefined;
              intakeFeeMode?: IntakeFeeMode | undefined;
              payoutRounding?: PayoutRounding | null | undefined;
              minCommission?: number | undefined;
              maxFeesPerSeller?: number | undefined;
              feeGroups?: FeeGroup[] | undefined;
              privateSellersOnly?: boolean | undefined;
              purchaseProofs?: ProofSettings;
              fixedSellerData?: boolean | undefined;
              cardPayments?: boolean | undefined;
              bankTransfer?: boolean | undefined;
              directSale?: boolean | undefined;
              reservations?: boolean | undefined;
              reservationsStartAt?: number | undefined;
              reservationsEndAt?: number | undefined;
              reservationsPickupUntil?: number | undefined;
            }
          | undefined;
        sellerLogistics?:
          | {
              dropoffStart?: number | undefined;
              dropoffEnd?: number | undefined;
              pickupStart?: number | undefined;
              pickupEnd?: number | undefined;
            }
          | undefined;
        remindersSent?: { dayBefore?: number | undefined; pickup?: number | undefined } | undefined;
        categories: Id<'categories'>[];
        title: string;
        description: string;
        location: string;
        street?: string | undefined;
        postalCode?: string | undefined;
        city?: string | undefined;
        country?: string | undefined;
        startDate: number;
        endDate: number;
        contactInfo: string;
        services: string[];
        visibility: 'public' | 'logged-in' | 'approved';
        commission: number;
        organizerId: Id<'users'>;
      }[]
    >;
    approveEventForAdmin: FunctionReference<'mutation', { eventId: Id<'events'> }, null>;
    rejectEventForAdmin: FunctionReference<
      'mutation',
      { reason: string; eventId: Id<'events'> },
      null
    >;
    requestEventReviewForOrganizer: FunctionReference<'mutation', { eventId: Id<'events'> }, null>;
    getEvent: FunctionReference<
      'query',
      { id: Id<'events'> },
      {
        /** Only for the team */
        welcomeText?: string;
        welcomeInReminders?: boolean;
        coverImageUrl: string | null;
        eventMapImageUrl: string | null;
        /** Flyer, rules and the like on its page; left out when there are none */
        documents?: DocumentView[];
        categoryLabels: string[];
        /** Places for items left on the whole market; only with maxItemsTotal */
        itemPlacesLeft?: number;
        _id: Id<'events'>;
        _creationTime: number;
        moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
        coverImage?: Id<'_storage'> | undefined;
        eventMapImage?: Id<'_storage'> | undefined;
        /** Picture of the region of a bazaar for its region (#304), made by the app */
        regionMapImage?: Id<'_storage'> | undefined;
        isApproved?: boolean | undefined;
        approvalStatus?: 'approved' | 'pending' | 'rejected' | undefined;
        /** Not published before publishAt, without one until the organizer does it (#376) */
        heldBack?: boolean | undefined;
        publishAt?: number | undefined;
        approvedAt?: number | undefined;
        approvedBy?: Id<'users'> | undefined;
        rejectedAt?: number | undefined;
        rejectedBy?: Id<'users'> | undefined;
        rejectionReason?: string | undefined;
        accessCode?: string | undefined;
        vendorLimit?: number | undefined;
        /** Places taken by sellers, only with a vendorLimit */
        sellerCount?: number | undefined;
        lastSellerNumber?: number | undefined;
        saleFeeFixed?: number | undefined;
        saleFeePercentage?: number | undefined;
        features?:
          | {
              questions?: boolean | undefined;
              minimumPrice?: boolean | undefined;
              discounts?: boolean | undefined;
              discountStartsAt?: number | undefined;
              maxDiscountPercent?: number | undefined;
              priceOffers?: boolean | undefined;
              questionsDuringEventOnly?: boolean | undefined;
              photosOptional?: boolean | undefined;
              donations?: boolean | undefined;
              donationPurpose?: string | undefined;
              volunteerPlan?: boolean | undefined;
              timeSlots?: boolean | undefined;
              printHelp?: boolean | undefined;
              extraDates?: ExtraDate[] | undefined;
              publicCatalog?: boolean | undefined;
              requiredFields?: string[] | undefined;
              maxItemsPerSeller?: number | undefined;
              maxItemsTotal?: number | undefined;
              /** By category id (#426) */
              maxItemsPerCategory?: Record<string, number> | undefined;
              labelFormat?: 'small' | 'standard' | undefined;
              priceOnLabel?: boolean | undefined;
              labelMark?: LabelMark | undefined;
              intakeFee?: number | undefined;
              intakeFeeMode?: IntakeFeeMode | undefined;
              payoutRounding?: PayoutRounding | null | undefined;
              minCommission?: number | undefined;
              maxFeesPerSeller?: number | undefined;
              feeGroups?: FeeGroup[] | undefined;
              privateSellersOnly?: boolean | undefined;
              purchaseProofs?: ProofSettings;
              fixedSellerData?: boolean | undefined;
              cardPayments?: boolean | undefined;
              bankTransfer?: boolean | undefined;
              directSale?: boolean | undefined;
              reservations?: boolean | undefined;
              reservationsStartAt?: number | undefined;
              reservationsEndAt?: number | undefined;
              reservationsPickupUntil?: number | undefined;
            }
          | undefined;
        sellerLogistics?:
          | {
              dropoffStart?: number | undefined;
              dropoffEnd?: number | undefined;
              pickupStart?: number | undefined;
              pickupEnd?: number | undefined;
            }
          | undefined;
        remindersSent?: { dayBefore?: number | undefined; pickup?: number | undefined } | undefined;
        categories: Id<'categories'>[];
        title: string;
        description: string;
        location: string;
        street?: string | undefined;
        postalCode?: string | undefined;
        city?: string | undefined;
        country?: string | undefined;
        startDate: number;
        endDate: number;
        contactInfo: string;
        services: string[];
        visibility: 'public' | 'logged-in' | 'approved';
        commission: number;
        organizerId: Id<'users'>;
      } | null
    >;
    getPublicEventForViewer: FunctionReference<
      'query',
      { id: Id<'events'> },
      {
        coverImageUrl: string | null;
        eventMapImageUrl: string | null;
        /** Flyer, rules and the like on its page; left out when there are none */
        documents?: DocumentView[];
        categoryLabels: string[];
        /** Places for items left on the whole market; only with maxItemsTotal */
        itemPlacesLeft?: number;
        _id: Id<'events'>;
        _creationTime: number;
        moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
        coverImage?: Id<'_storage'> | undefined;
        eventMapImage?: Id<'_storage'> | undefined;
        /** Picture of the region of a bazaar for its region (#304), made by the app */
        regionMapImage?: Id<'_storage'> | undefined;
        isApproved?: boolean | undefined;
        approvalStatus?: 'approved' | 'pending' | 'rejected' | undefined;
        /** Not published before publishAt, without one until the organizer does it (#376) */
        heldBack?: boolean | undefined;
        publishAt?: number | undefined;
        approvedAt?: number | undefined;
        approvedBy?: Id<'users'> | undefined;
        rejectedAt?: number | undefined;
        rejectedBy?: Id<'users'> | undefined;
        rejectionReason?: string | undefined;
        accessCode?: string | undefined;
        vendorLimit?: number | undefined;
        /** Places taken by sellers, only with a vendorLimit */
        sellerCount?: number | undefined;
        lastSellerNumber?: number | undefined;
        saleFeeFixed?: number | undefined;
        saleFeePercentage?: number | undefined;
        features?:
          | {
              questions?: boolean | undefined;
              minimumPrice?: boolean | undefined;
              discounts?: boolean | undefined;
              discountStartsAt?: number | undefined;
              maxDiscountPercent?: number | undefined;
              priceOffers?: boolean | undefined;
              questionsDuringEventOnly?: boolean | undefined;
              photosOptional?: boolean | undefined;
              donations?: boolean | undefined;
              donationPurpose?: string | undefined;
              volunteerPlan?: boolean | undefined;
              timeSlots?: boolean | undefined;
              printHelp?: boolean | undefined;
              extraDates?: ExtraDate[] | undefined;
              publicCatalog?: boolean | undefined;
              requiredFields?: string[] | undefined;
              maxItemsPerSeller?: number | undefined;
              maxItemsTotal?: number | undefined;
              /** By category id (#426) */
              maxItemsPerCategory?: Record<string, number> | undefined;
              labelFormat?: 'small' | 'standard' | undefined;
              priceOnLabel?: boolean | undefined;
              labelMark?: LabelMark | undefined;
              intakeFee?: number | undefined;
              intakeFeeMode?: IntakeFeeMode | undefined;
              payoutRounding?: PayoutRounding | null | undefined;
              minCommission?: number | undefined;
              maxFeesPerSeller?: number | undefined;
              feeGroups?: FeeGroup[] | undefined;
              privateSellersOnly?: boolean | undefined;
              purchaseProofs?: ProofSettings;
              fixedSellerData?: boolean | undefined;
              cardPayments?: boolean | undefined;
              bankTransfer?: boolean | undefined;
              directSale?: boolean | undefined;
              reservations?: boolean | undefined;
              reservationsStartAt?: number | undefined;
              reservationsEndAt?: number | undefined;
              reservationsPickupUntil?: number | undefined;
            }
          | undefined;
        sellerLogistics?:
          | {
              dropoffStart?: number | undefined;
              dropoffEnd?: number | undefined;
              pickupStart?: number | undefined;
              pickupEnd?: number | undefined;
            }
          | undefined;
        remindersSent?: { dayBefore?: number | undefined; pickup?: number | undefined } | undefined;
        categories: Id<'categories'>[];
        title: string;
        description: string;
        location: string;
        street?: string | undefined;
        postalCode?: string | undefined;
        city?: string | undefined;
        country?: string | undefined;
        startDate: number;
        endDate: number;
        contactInfo: string;
        services: string[];
        visibility: 'public' | 'logged-in' | 'approved';
        commission: number;
        organizerId: Id<'users'>;
      } | null
    >;
    getEvents: FunctionReference<
      'query',
      { ids: Id<'events'>[] },
      {
        _id: Id<'events'>;
        _creationTime: number;
        moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
        coverImage?: Id<'_storage'> | undefined;
        eventMapImage?: Id<'_storage'> | undefined;
        /** Picture of the region of a bazaar for its region (#304), made by the app */
        regionMapImage?: Id<'_storage'> | undefined;
        isApproved?: boolean | undefined;
        approvalStatus?: 'approved' | 'pending' | 'rejected' | undefined;
        /** Not published before publishAt, without one until the organizer does it (#376) */
        heldBack?: boolean | undefined;
        publishAt?: number | undefined;
        approvedAt?: number | undefined;
        approvedBy?: Id<'users'> | undefined;
        rejectedAt?: number | undefined;
        rejectedBy?: Id<'users'> | undefined;
        rejectionReason?: string | undefined;
        accessCode?: string | undefined;
        vendorLimit?: number | undefined;
        /** Places taken by sellers, only with a vendorLimit */
        sellerCount?: number | undefined;
        lastSellerNumber?: number | undefined;
        saleFeeFixed?: number | undefined;
        saleFeePercentage?: number | undefined;
        features?:
          | {
              questions?: boolean | undefined;
              minimumPrice?: boolean | undefined;
              discounts?: boolean | undefined;
              discountStartsAt?: number | undefined;
              maxDiscountPercent?: number | undefined;
              priceOffers?: boolean | undefined;
              questionsDuringEventOnly?: boolean | undefined;
              photosOptional?: boolean | undefined;
              donations?: boolean | undefined;
              donationPurpose?: string | undefined;
              volunteerPlan?: boolean | undefined;
              timeSlots?: boolean | undefined;
              printHelp?: boolean | undefined;
              extraDates?: ExtraDate[] | undefined;
              publicCatalog?: boolean | undefined;
              requiredFields?: string[] | undefined;
              maxItemsPerSeller?: number | undefined;
              maxItemsTotal?: number | undefined;
              /** By category id (#426) */
              maxItemsPerCategory?: Record<string, number> | undefined;
              labelFormat?: 'small' | 'standard' | undefined;
              priceOnLabel?: boolean | undefined;
              labelMark?: LabelMark | undefined;
              intakeFee?: number | undefined;
              intakeFeeMode?: IntakeFeeMode | undefined;
              payoutRounding?: PayoutRounding | null | undefined;
              minCommission?: number | undefined;
              maxFeesPerSeller?: number | undefined;
              feeGroups?: FeeGroup[] | undefined;
              privateSellersOnly?: boolean | undefined;
              purchaseProofs?: ProofSettings;
              fixedSellerData?: boolean | undefined;
              cardPayments?: boolean | undefined;
              bankTransfer?: boolean | undefined;
              directSale?: boolean | undefined;
              reservations?: boolean | undefined;
              reservationsStartAt?: number | undefined;
              reservationsEndAt?: number | undefined;
              reservationsPickupUntil?: number | undefined;
            }
          | undefined;
        sellerLogistics?:
          | {
              dropoffStart?: number | undefined;
              dropoffEnd?: number | undefined;
              pickupStart?: number | undefined;
              pickupEnd?: number | undefined;
            }
          | undefined;
        remindersSent?: { dayBefore?: number | undefined; pickup?: number | undefined } | undefined;
        categories: Id<'categories'>[];
        title: string;
        description: string;
        location: string;
        street?: string | undefined;
        postalCode?: string | undefined;
        city?: string | undefined;
        country?: string | undefined;
        startDate: number;
        endDate: number;
        contactInfo: string;
        services: string[];
        visibility: 'public' | 'logged-in' | 'approved';
        commission: number;
        organizerId: Id<'users'>;
      }[]
    >;
    createEvent: FunctionReference<
      'mutation',
      {
        /** Files of its page; may name documents of an earlier bazaar */
        documents?: DocumentArgs[] | undefined;
        /** People of an earlier bazaar: helpers join at once, sellers go on the list */
        takeOver?:
          | {
              eventId: Id<'events'>;
              team: boolean;
              sellers: boolean;
              /** Only these of its sellers */
              sellerIds?: Id<'users'>[];
              /** So long their numbers wait for them */
              numbersUntil?: number;
            }
          | undefined;
        /** For those who joined, never for visitors (#447) */
        welcomeText?: string | undefined;
        /** Also in the mails before and after the bazaar */
        welcomeInReminders?: boolean | undefined;
        /** Published later, at publishAt */
        heldBack?: boolean | undefined;
        publishAt?: number | undefined;
        coverImage?: Id<'_storage'> | undefined;
        eventMapImage?: Id<'_storage'> | undefined;
        /** Picture of the region of a bazaar for its region (#304), made by the app */
        regionMapImage?: Id<'_storage'> | undefined;
        accessCode?: string | undefined;
        vendorLimit?: number | undefined;
        /** Places taken by sellers, only with a vendorLimit */
        sellerCount?: number | undefined;
        features?:
          | {
              questions?: boolean | undefined;
              minimumPrice?: boolean | undefined;
              discounts?: boolean | undefined;
              discountStartsAt?: number | undefined;
              maxDiscountPercent?: number | undefined;
              priceOffers?: boolean | undefined;
              questionsDuringEventOnly?: boolean | undefined;
              photosOptional?: boolean | undefined;
              donations?: boolean | undefined;
              donationPurpose?: string | undefined;
              volunteerPlan?: boolean | undefined;
              timeSlots?: boolean | undefined;
              printHelp?: boolean | undefined;
              extraDates?: ExtraDate[] | undefined;
              publicCatalog?: boolean | undefined;
              requiredFields?: string[] | undefined;
              maxItemsPerSeller?: number | undefined;
              /** null clears it; left out, the stored value stays (older apps) */
              maxItemsTotal?: number | null | undefined;
              /** By category id (#426) */
              maxItemsPerCategory?: Record<string, number> | undefined;
              labelFormat?: 'small' | 'standard' | undefined;
              priceOnLabel?: boolean | undefined;
              labelMark?: LabelMark | undefined;
              intakeFee?: number | undefined;
              intakeFeeMode?: IntakeFeeMode | undefined;
              payoutRounding?: PayoutRounding | null | undefined;
              minCommission?: number | null | undefined;
              maxFeesPerSeller?: number | null | undefined;
              feeGroups?: FeeGroup[] | undefined;
              privateSellersOnly?: boolean | undefined;
              purchaseProofs?: ProofSettings;
              fixedSellerData?: boolean | undefined;
              applications?: boolean | undefined;
              cardPayments?: boolean | undefined;
              bankTransfer?: boolean | undefined;
              directSale?: boolean | undefined;
              reservations?: boolean | undefined;
              reservationsStartAt?: number | undefined;
              reservationsEndAt?: number | undefined;
              reservationsPickupUntil?: number | undefined;
            }
          | undefined;
        sellerLogistics?:
          | {
              dropoffStart?: number | undefined;
              dropoffEnd?: number | undefined;
              pickupStart?: number | undefined;
              pickupEnd?: number | undefined;
            }
          | undefined;
        categories: Id<'categories'>[];
        title: string;
        description: string;
        location: string;
        address?:
          | { street?: string; postalCode?: string; city?: string; country?: string }
          | undefined;
        startDate: number;
        endDate: number;
        contactInfo: string;
        services: string[];
        visibility: string;
        commission: number;
      },
      Id<'events'>
    >;
    editEvent: FunctionReference<
      'mutation',
      {
        /** Files of its page in their order; left out they stay */
        documents?: DocumentArgs[] | undefined;
        /** Empty removes it */
        welcomeText?: string | undefined;
        /** Also in the mails before and after the bazaar */
        welcomeInReminders?: boolean | undefined;
        coverImage?: Id<'_storage'> | undefined;
        eventMapImage?: Id<'_storage'> | undefined;
        /** Picture of the region of a bazaar for its region (#304), made by the app */
        regionMapImage?: Id<'_storage'> | undefined;
        accessCode?: string | undefined;
        vendorLimit?: number | undefined;
        /** Places taken by sellers, only with a vendorLimit */
        sellerCount?: number | undefined;
        features?:
          | {
              questions?: boolean | undefined;
              minimumPrice?: boolean | undefined;
              discounts?: boolean | undefined;
              discountStartsAt?: number | undefined;
              maxDiscountPercent?: number | undefined;
              priceOffers?: boolean | undefined;
              questionsDuringEventOnly?: boolean | undefined;
              photosOptional?: boolean | undefined;
              donations?: boolean | undefined;
              donationPurpose?: string | undefined;
              volunteerPlan?: boolean | undefined;
              timeSlots?: boolean | undefined;
              printHelp?: boolean | undefined;
              extraDates?: ExtraDate[] | undefined;
              publicCatalog?: boolean | undefined;
              requiredFields?: string[] | undefined;
              maxItemsPerSeller?: number | undefined;
              /** null clears it; left out, the stored value stays (older apps) */
              maxItemsTotal?: number | null | undefined;
              /** By category id (#426) */
              maxItemsPerCategory?: Record<string, number> | undefined;
              labelFormat?: 'small' | 'standard' | undefined;
              priceOnLabel?: boolean | undefined;
              labelMark?: LabelMark | undefined;
              intakeFee?: number | undefined;
              intakeFeeMode?: IntakeFeeMode | undefined;
              payoutRounding?: PayoutRounding | null | undefined;
              minCommission?: number | null | undefined;
              maxFeesPerSeller?: number | null | undefined;
              feeGroups?: FeeGroup[] | undefined;
              privateSellersOnly?: boolean | undefined;
              purchaseProofs?: ProofSettings;
              fixedSellerData?: boolean | undefined;
              applications?: boolean | undefined;
              cardPayments?: boolean | undefined;
              bankTransfer?: boolean | undefined;
              directSale?: boolean | undefined;
              reservations?: boolean | undefined;
              reservationsStartAt?: number | undefined;
              reservationsEndAt?: number | undefined;
              reservationsPickupUntil?: number | undefined;
            }
          | undefined;
        sellerLogistics?:
          | {
              dropoffStart?: number | undefined;
              dropoffEnd?: number | undefined;
              pickupStart?: number | undefined;
              pickupEnd?: number | undefined;
            }
          | undefined;
        clearVendorLimit?: boolean | undefined;
        clearCoverImage?: boolean | undefined;
        clearEventMapImage?: boolean | undefined;
        clearRegionMapImage?: boolean | undefined;
        categories: Id<'categories'>[];
        id: Id<'events'>;
        title: string;
        description: string;
        location: string;
        address?:
          | { street?: string; postalCode?: string; city?: string; country?: string }
          | undefined;
        startDate: number;
        endDate: number;
        contactInfo: string;
        services: string[];
        visibility: string;
        commission: number;
      },
      null
    >;
    /** heldBack false: published now; without publishAt it waits for the organizer */
    setPublication: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; heldBack: boolean; publishAt: number | null },
      null
    >;
    /** When the registration opens for everyone; null: right away */
    setRegistrationStart: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; startsAt: number | null },
      null
    >;
    /** Organizer's quick switch: opening means now, closing keeps the window */
    setRegistrationOpen: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; open: boolean },
      null
    >;
    /** Organizer's quick switch for announcing items (#331), closing keeps the deadline */
    setItemRegistrationOpen: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; open: boolean },
      null
    >;
    deleteEvent: FunctionReference<'mutation', { id: Id<'events'> }, null>;
    getMyRegisteredEvents: FunctionReference<
      'query',
      { includePast?: boolean | undefined },
      {
        _id: Id<'events'>;
        _creationTime: number;
        moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
        coverImage?: Id<'_storage'> | undefined;
        eventMapImage?: Id<'_storage'> | undefined;
        /** Picture of the region of a bazaar for its region (#304), made by the app */
        regionMapImage?: Id<'_storage'> | undefined;
        isApproved?: boolean | undefined;
        approvalStatus?: 'approved' | 'pending' | 'rejected' | undefined;
        /** Not published before publishAt, without one until the organizer does it (#376) */
        heldBack?: boolean | undefined;
        publishAt?: number | undefined;
        approvedAt?: number | undefined;
        approvedBy?: Id<'users'> | undefined;
        rejectedAt?: number | undefined;
        rejectedBy?: Id<'users'> | undefined;
        rejectionReason?: string | undefined;
        accessCode?: string | undefined;
        vendorLimit?: number | undefined;
        /** Places taken by sellers, only with a vendorLimit */
        sellerCount?: number | undefined;
        lastSellerNumber?: number | undefined;
        saleFeeFixed?: number | undefined;
        saleFeePercentage?: number | undefined;
        features?:
          | {
              questions?: boolean | undefined;
              minimumPrice?: boolean | undefined;
              discounts?: boolean | undefined;
              discountStartsAt?: number | undefined;
              maxDiscountPercent?: number | undefined;
              priceOffers?: boolean | undefined;
              questionsDuringEventOnly?: boolean | undefined;
              photosOptional?: boolean | undefined;
              donations?: boolean | undefined;
              donationPurpose?: string | undefined;
              volunteerPlan?: boolean | undefined;
              timeSlots?: boolean | undefined;
              printHelp?: boolean | undefined;
              extraDates?: ExtraDate[] | undefined;
              publicCatalog?: boolean | undefined;
              requiredFields?: string[] | undefined;
              maxItemsPerSeller?: number | undefined;
              maxItemsTotal?: number | undefined;
              /** By category id (#426) */
              maxItemsPerCategory?: Record<string, number> | undefined;
              labelFormat?: 'small' | 'standard' | undefined;
              priceOnLabel?: boolean | undefined;
              labelMark?: LabelMark | undefined;
              intakeFee?: number | undefined;
              intakeFeeMode?: IntakeFeeMode | undefined;
              payoutRounding?: PayoutRounding | null | undefined;
              minCommission?: number | undefined;
              maxFeesPerSeller?: number | undefined;
              feeGroups?: FeeGroup[] | undefined;
              privateSellersOnly?: boolean | undefined;
              purchaseProofs?: ProofSettings;
              fixedSellerData?: boolean | undefined;
              cardPayments?: boolean | undefined;
              bankTransfer?: boolean | undefined;
              directSale?: boolean | undefined;
              reservations?: boolean | undefined;
              reservationsStartAt?: number | undefined;
              reservationsEndAt?: number | undefined;
              reservationsPickupUntil?: number | undefined;
            }
          | undefined;
        sellerLogistics?:
          | {
              dropoffStart?: number | undefined;
              dropoffEnd?: number | undefined;
              pickupStart?: number | undefined;
              pickupEnd?: number | undefined;
            }
          | undefined;
        remindersSent?: { dayBefore?: number | undefined; pickup?: number | undefined } | undefined;
        categories: Id<'categories'>[];
        title: string;
        description: string;
        location: string;
        street?: string | undefined;
        postalCode?: string | undefined;
        city?: string | undefined;
        country?: string | undefined;
        startDate: number;
        endDate: number;
        contactInfo: string;
        services: string[];
        visibility: 'public' | 'logged-in' | 'approved';
        commission: number;
        organizerId: Id<'users'>;
      }[]
    >;
    leaveEvent: FunctionReference<'mutation', { eventId: Id<'events'> }, null>;
    getMyProductCountForEvent: FunctionReference<'query', { eventId: Id<'events'> }, number>;
    getEventFinancialSummary: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        totalGrossRevenue: number;
        totalNetRevenue: number;
        totalDiscounts: number;
        totalCommission: number;
        /** Paid to the seller at the item; the till holds only their commission */
        totalDirectSales: number;
        totalDirectCommission: number;
        totalPayoutSoll: number;
        totalPaidOut: number;
        totalPendingPayout: number;
        /** Of it by bank transfer: not needed in the cash box */
        totalPendingTransfer?: number;
        totalIntakeFees: number;
        /** Fees above the cap given back to sellers; missing from older backends */
        totalFeeCapCredits?: number;
        /** Fees paid when handing in, and of them those paid in cash */
        totalPrepaidFees?: number;
        totalPrepaidCash?: number;
        /** Added to payouts in cash (or taken off) to avoid small coins */
        totalPayoutRounding?: number;
        totalFeesCollected: number;
        totalFeesToCollect: number;
        sellersToCollect: {
          /** Missing from older backends */
          sellerId?: Id<'users'>;
          name: string;
          sellerNumber: number | undefined;
          amount: number;
        }[];
        cashInHandSoll: number;
        /** Paid by card: on the organizer's account, not in the cash box */
        totalCardRevenue: number;
        cardSalesCount: number;
        /** Paid out by bank transfer: from the account, not from the cash box (#421) */
        totalTransferred?: number;
        salesCount: number;
        vendorsPaidCount: number;
        vendorsTotalCount: number;
      }
    >;
    countPendingApprovals: FunctionReference<'query', EmptyObject, number>;
  };
  featureFlags: {
    get: FunctionReference<'query', { key?: string | undefined }, { [x: string]: boolean }>;
    /** Admins: the flags of the admin area, in a fixed order */
    listForAdmin: FunctionReference<
      'query',
      EmptyObject,
      {
        key: string;
        value: boolean;
        /** Never switched: the value is the default of the code */
        isDefault: boolean;
        updatedAt?: number;
        updatedBy?: string | null;
      }[]
    >;
    update: FunctionReference<'mutation', { key: string; value: boolean }, null>;
  };
  /** Only on demo and review instances (backend modules::demo_tools) */
  demoTools: {
    isAvailable: FunctionReference<'query', EmptyObject, boolean>;
    get: FunctionReference<
      'query',
      { eventId?: Id<'events'> },
      {
        /** More than switching accounts */
        control: boolean;
        accounts: {
          _id: Id<'users'>;
          name: string;
          email: string;
          /** At the chosen bazaar; administrators everywhere */
          role: 'admin' | 'organizer' | 'helper' | 'seller' | 'none';
          organizes: boolean;
        }[];
        events: { _id: Id<'events'>; title: string; startDate: number; endDate: number }[];
        event: {
          _id: Id<'events'>;
          startDate: number;
          endDate: number;
          dropoffStart: number | null;
          dropoffEnd: number | null;
          lastDropoffEnd: number | null;
          pickupStart: number | null;
          pickupEnd: number | null;
          registrationStartsAt: number | null;
          registrationEndsAt: number | null;
          itemRegistrationEndsAt: number | null;
          discountStartsAt: number | null;
          registrationOpen: boolean;
          itemRegistrationOpen: boolean;
          approved: boolean;
          sellers: number;
          announced: number;
          handedIn: number;
          sold: number;
          shiftPlaces: number;
          shiftEntries: number;
        } | null;
        flags: { key: string; value: boolean }[];
      } | null
    >;
    /** Positive minutes move the bazaar into the future */
    shiftEvent: FunctionReference<'mutation', { eventId: Id<'events'>; minutes: number }, null>;
    addSellers: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; sellers: number; items: number; locale?: string },
      { count: number }
    >;
    handInItems: FunctionReference<'mutation', { eventId: Id<'events'> }, { count: number }>;
    sellItems: FunctionReference<'mutation', { eventId: Id<'events'> }, { count: number }>;
    fillShifts: FunctionReference<'mutation', { eventId: Id<'events'> }, { count: number }>;
    setEvent: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        registrationOpen?: boolean;
        itemRegistrationOpen?: boolean;
        approved?: boolean;
      },
      null
    >;
    setFlag: FunctionReference<'mutation', { key: string; value: boolean }, null>;
    runDueJobs: FunctionReference<'mutation', EmptyObject, null>;
  };
  services: {
    /** The services organizers pick from, in the admins' order */
    list: FunctionReference<'query', EmptyObject, EventService[]>;
    /** Admins: with the bazaars that offer them; upcoming ones block deleting */
    listForAdmin: FunctionReference<
      'query',
      EmptyObject,
      (EventService & { activeEvents: number; pastEvents: number })[]
    >;
    /** Admins: adds a service, or renames `original`; its bazaars keep it */
    save: FunctionReference<'mutation', { original?: string; name: string; nameEn?: string }, null>;
    move: FunctionReference<'mutation', { name: string; up: boolean }, null>;
    delete: FunctionReference<'mutation', { name: string }, null>;
  };
  cashRegisters: {
    list: FunctionReference<'query', { eventId: Id<'events'> }, CashRegister[]>;
    /** With the right to the cash summary */
    getSummary: FunctionReference<'query', { eventId: Id<'events'> }, CashRegisters>;
    save: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        /** Missing: a new one */
        registerId?: Id<'cashRegisters'> | undefined;
        name: string;
        openingFloat: number;
      },
      Id<'cashRegisters'>
    >;
    /** Only without any booking */
    remove: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; registerId: Id<'cashRegisters'> },
      null
    >;
    /** I am at it from now on; ends the shift of whoever was */
    take: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; registerId: Id<'cashRegisters'> },
      null
    >;
    leave: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; registerId: Id<'cashRegisters'> },
      null
    >;
    /** Without an amount: takes the count back */
    count: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; registerId: Id<'cashRegisters'>; amount?: number | undefined },
      null
    >;
  };
  insights: {
    /** Per half hour, only those with sales */
    getTimeline: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      { at: number; revenue: number; items: number }[]
    >;
    getOverview: FunctionReference<'query', { eventId: Id<'events'> }, EventOverview>;
    getCashiers: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        cashiers: CashierTakings[];
        /** Sales whose cashier is not known */
        unassigned?: CashierTakings;
        totalCash: number;
        totalCard: number;
        openConflicts: number;
      }
    >;
    getEarlierEvents: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      { _id: Id<'events'>; title: string; startDate: number }[]
    >;
    compare: FunctionReference<
      'query',
      {
        eventId: Id<'events'>;
        earlierEventId: Id<'events'>;
        /** Asks again every minute: the earlier figures go on too */
        minute?: number | undefined;
      },
      SalesComparison
    >;
  };
  instance: {
    checkSystem: FunctionReference<
      'mutation',
      EmptyObject,
      { database: boolean; storage: boolean; smtp: boolean; sumup: boolean; oidc: boolean }
    >;
    testMail: FunctionReference<'mutation', EmptyObject, boolean>;
    getConfig: FunctionReference<
      'query',
      EmptyObject,
      {
        mode: 'platform' | 'single';
        /** Version of the API for the mobile app; missing before the app existed */
        appApi: number | undefined;
        brand: string;
        name: string | undefined;
        contactEmail: string | undefined;
        logoUrl: string | null;
        startPage: 'overview' | 'currentEvent';
        /** Colour scheme for actions, chosen by an admin (src/lib/colorTheme.ts) */
        colorTheme: 'blue' | 'petrol' | 'green' | 'violet' | 'orange' | 'red';
        plausible: {
          enabled: boolean | undefined;
          domain: string | undefined;
          apiHost: string | undefined;
        };
      }
    >;
    updateSettings: FunctionReference<
      'mutation',
      {
        name?: string | undefined;
        contactEmail?: string | undefined;
        logo?: Id<'_storage'> | null | undefined;
        startPage?: 'overview' | 'currentEvent' | undefined;
        colorTheme?: 'blue' | 'petrol' | 'green' | 'violet' | 'orange' | 'red' | undefined;
        plausible?: { enabled: boolean; domain: string; apiHost: string } | undefined;
      },
      null
    >;
    getCurrentEvent: FunctionReference<
      'query',
      EmptyObject,
      { _id: Id<'events'>; title: string; startDate: number } | null
    >;
    getMyAccess: FunctionReference<
      'query',
      EmptyObject,
      {
        canOrganize: boolean;
        canCreateEvents: boolean;
        /** Has a bazaar of their own to work on; helpers do not. Older backends do not say */
        organizes?: boolean;
      }
    >;
  };
  labels: {
    getMyBasketLabel: FunctionReference<
      'query',
      EmptyObject,
      { sortCode: number; name?: string | undefined } | null
    >;
    getEventLabelIds: FunctionReference<
      'query',
      { eventId: Id<'events'>; printHelp?: boolean | undefined },
      Id<'products'>[]
    >;
    /** Bazaars that print the viewer's labels, who has no printer */
    getMyPrintHelp: FunctionReference<'query', Record<string, never>, Id<'events'>[]>;
    askForPrint: FunctionReference<'mutation', { eventId: Id<'events'>; wanted: boolean }, null>;
    getSortMarkClashes: FunctionReference<'query', { eventIds: Id<'events'>[] }, Id<'events'>[]>;
    markPrinted: FunctionReference<
      'mutation',
      { eventId?: Id<'events'> | undefined; productIds: Id<'products'>[] },
      null
    >;
    getLabelData: FunctionReference<
      'query',
      { eventId?: Id<'events'> | undefined; productIds: Id<'products'>[] },
      {
        format: 'small' | 'standard';
        labels: {
          /** The sheet of its bazaar; missing from older backends */
          format?: 'small' | 'standard';
          productId: Id<'products'>;
          title: string;
          sellerNumber: number | undefined;
          sortCode: number | undefined;
          size: string | undefined;
          price: number | undefined;
          /** Unsold it stays as a donation (#423) */
          donation?: boolean | undefined;
          /** Never printed or changed since, and not handed in yet; older backends do not say */
          missing?: boolean | undefined;
        }[];
      }
    >;
  };
  donations: {
    getMyItems: FunctionReference<'query', { eventId: Id<'events'> }, DonationItem[]>;
    setReleased: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; productIds: Id<'products'>[]; released: boolean },
      { updatedCount: number }
    >;
    confirm: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; productIds: Id<'products'>[] },
      { donatedCount: number }
    >;
    undo: FunctionReference<
      'mutation',
      { eventProductId: Id<'eventProducts'> },
      { success: boolean }
    >;
  };
  pickupPasses: {
    getMine: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        /** Unsold items still at the bazaar, without the released donations */
        openCount: number;
        possible: boolean;
        pass?:
          | {
              state: PickupPassState;
              createdAt: number;
              validUntil: number;
              usedAt?: number | undefined;
              returnedCount?: number | undefined;
            }
          | undefined;
      }
    >;
    /** The token is only in this answer */
    create: FunctionReference<
      'mutation',
      { eventId: Id<'events'> },
      { token: string; validUntil: number }
    >;
    revoke: FunctionReference<'mutation', { eventId: Id<'events'> }, { success: boolean }>;
    getByToken: FunctionReference<
      'query',
      { token: string },
      {
        state: PickupPassState;
        eventTitle: string;
        validUntil: number;
        place?: string | undefined;
        pickupStart?: number | undefined;
        pickupEnd?: number | undefined;
        sellerNumber?: number | undefined;
      } | null
    >;
    check: FunctionReference<
      'query',
      { eventId: Id<'events'>; token: string },
      {
        state: PickupPassState;
        eventTitle: string;
        sellerId: Id<'users'>;
        sellerNumber?: number | undefined;
        /** The seller is settled: nothing is handed over until the payout is taken back */
        paidOut: boolean;
        sellerName?: string | undefined;
        validUntil: number;
        usedAt?: number | undefined;
        returnedCount?: number | undefined;
        items: {
          productId: Id<'products'>;
          title: string;
          image?: Id<'_storage'> | undefined;
          locationLabel?: string | undefined;
        }[];
        /** Released donations: they stay at the bazaar */
        donationCount: number;
        /** Items the team did not find (#495): not handed over */
        missingTitles: string[];
      } | null
    >;
    handOver: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; token: string; productIds: Id<'products'>[] },
      { returnedCount: number }
    >;
  };
  messages: {
    sendMessage: FunctionReference<
      'mutation',
      { name: string; email: string; message: string; acceptedPrivacyPolicy: boolean },
      Id<'messages'>
    >;
  };
  moderation: {
    reportContent: FunctionReference<
      'mutation',
      {
        email?: string | undefined;
        locale?: 'de' | 'en' | undefined;
        reason: 'illegal' | 'fraud' | 'offensive' | 'personalData' | 'spam' | 'other';
        targetType: 'user' | 'event' | 'product' | 'question';
        targetId: string;
        details: string;
      },
      null
    >;
    getOverview: FunctionReference<
      'query',
      EmptyObject,
      {
        openReports: number;
        pendingEvents: number;
        unhandledMessages: number;
        runningEvents: number;
        upcomingEvents: number;
        users: number | undefined;
        newUsers: number;
        bannedUsers: number;
        products: number | undefined;
        statsUpdatedAt: number | undefined;
        hiddenProducts: number;
        hiddenEvents: number;
      }
    >;
    listReports: FunctionReference<
      'query',
      { status: 'open' | 'resolved' | 'dismissed' },
      {
        target: TargetInfo;
        reportCount: number;
        reporterLabel: string;
        resolverName: string | undefined;
        _id: Id<'reports'>;
        _creationTime: number;
        reporterId?: Id<'users'> | undefined;
        reporterEmail?: string | undefined;
        resolvedAt?: number | undefined;
        resolvedBy?: Id<'users'> | undefined;
        resolutionNote?: string | undefined;
        reporterMessage?: string | undefined;
        status: 'open' | 'resolved' | 'dismissed';
        reason: 'illegal' | 'fraud' | 'offensive' | 'personalData' | 'spam' | 'other';
        createdAt: number;
        targetType: 'user' | 'event' | 'product' | 'question';
        targetId: string;
        details: string;
      }[]
    >;
    resolveReport: FunctionReference<
      'mutation',
      {
        note?: string | undefined;
        reporterMessage?: string | undefined;
        status: 'resolved' | 'dismissed';
        reportId: Id<'reports'>;
      },
      null
    >;
    hideProduct: FunctionReference<
      'mutation',
      {
        reportId?: Id<'reports'> | undefined;
        reason: string;
        reporterMessage?: string | undefined;
        productId: Id<'products'>;
      },
      null
    >;
    restoreProduct: FunctionReference<'mutation', { productId: Id<'products'> }, null>;
    hideEvent: FunctionReference<
      'mutation',
      {
        reportId?: Id<'reports'> | undefined;
        reason: string;
        reporterMessage?: string | undefined;
        eventId: Id<'events'>;
      },
      null
    >;
    restoreEvent: FunctionReference<'mutation', { eventId: Id<'events'> }, null>;
    deleteQuestion: FunctionReference<
      'mutation',
      {
        reportId?: Id<'reports'> | undefined;
        reason: string;
        reporterMessage?: string | undefined;
        questionId: Id<'productQuestions'>;
      },
      null
    >;
    banUser: FunctionReference<
      'mutation',
      {
        reportId?: Id<'reports'> | undefined;
        reason: string;
        reporterMessage?: string | undefined;
        /** Hides the items and public questions of the account too */
        hideContent?: boolean | undefined;
        userId: Id<'users'>;
      },
      null
    >;
    unbanUser: FunctionReference<'mutation', { userId: Id<'users'> }, null>;
    listProducts: FunctionReference<
      'query',
      {
        search?: string | undefined;
        vendorId?: Id<'users'> | undefined;
        onlyHidden?: boolean | undefined;
        page?: number | undefined;
      },
      {
        items: {
          _id: Id<'products'>;
          _creationTime: number;
          title: string;
          description: string;
          price: number;
          sold: boolean;
          moderation: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
          imageUrl: string | null;
          vendorId: Id<'users'>;
          vendorName: string;
        }[];
        page: number;
        totalPages: number;
      }
    >;
    listQuestions: FunctionReference<
      'query',
      {
        search?: string | undefined;
        askerId?: Id<'users'> | undefined;
        page?: number | undefined;
      },
      {
        items: {
          productTitle: string;
          askerName: string;
          _id: Id<'productQuestions'>;
          _creationTime: number;
          answer?: string | undefined;
          answeredBy?: Id<'users'> | undefined;
          answeredAt?: number | undefined;
          /** Hidden with the ban of the asker */
          hiddenAt?: number | undefined;
          eventId: Id<'events'>;
          productId: Id<'products'>;
          createdAt: number;
          askerId: Id<'users'>;
          question: string;
        }[];
        page: number;
        totalPages: number;
      }
    >;
    getUserSummary: FunctionReference<
      'query',
      { userId: Id<'users'> },
      {
        _id: Id<'users'>;
        name: string | undefined;
        email: string | undefined;
        phone: string | undefined;
        status: 'notVerified' | 'active' | 'inactive' | 'deleted' | 'banned';
        systemRole: 'admin' | 'user' | undefined;
        createdAt: number;
        lastLoginAt: number | undefined;
        isWalkIn: boolean;
        /** The bazaar whose team created this seller without an account */
        managedByEvent?: { _id: Id<'events'>; title: string; hidden: boolean };
        productCount: number;
        hiddenProductCount: number;
        events: { _id: Id<'events'>; title: string; hidden: boolean }[];
        questionCount: number;
        sellerEventCount: number;
        reportCount: number;
        /** What a ban can hide, and the open reports about it */
        visibleQuestionCount: number;
        openContentReportCount: number;
        /** What lifting the ban shows again */
        banHidProducts: number;
        banHidQuestions: number;
        history: {
          _id: Id<'moderationLog'>;
          _creationTime: number;
          reason?: string | undefined;
          reportId?: Id<'reports'> | undefined;
          createdAt: number;
          targetType: 'user' | 'event' | 'product' | 'question';
          targetId: string;
          adminId: Id<'users'>;
          action:
            | 'hideProduct'
            | 'restoreProduct'
            | 'hideEvent'
            | 'restoreEvent'
            | 'deleteQuestion'
            | 'banUser'
            | 'unbanUser'
            | 'approveEvent'
            | 'rejectEvent'
            | 'resolveReport'
            | 'dismissReport';
          targetLabel: string;
        }[];
      } | null
    >;
    listMessages: FunctionReference<
      'query',
      { handled: boolean },
      {
        _id: Id<'messages'>;
        _creationTime: number;
        handledAt?: number | undefined;
        handledBy?: Id<'users'> | undefined;
        name: string;
        email: string;
        createdAt: number;
        message: string;
        acceptedPrivacyPolicy: boolean;
      }[]
    >;
    setMessageHandled: FunctionReference<
      'mutation',
      { handled: boolean; messageId: Id<'messages'> },
      null
    >;
    listLog: FunctionReference<
      'query',
      EmptyObject,
      {
        adminName: string;
        _id: Id<'moderationLog'>;
        _creationTime: number;
        reason?: string | undefined;
        reportId?: Id<'reports'> | undefined;
        createdAt: number;
        targetType: 'user' | 'event' | 'product' | 'question';
        targetId: string;
        adminId: Id<'users'>;
        action:
          | 'hideProduct'
          | 'restoreProduct'
          | 'hideEvent'
          | 'restoreEvent'
          | 'deleteQuestion'
          | 'banUser'
          | 'unbanUser'
          | 'approveEvent'
          | 'rejectEvent'
          | 'resolveReport'
          | 'dismissReport';
        targetLabel: string;
      }[]
    >;
    isViewerAdmin: FunctionReference<'query', EmptyObject, boolean>;
    getMenuCounts: FunctionReference<
      'query',
      EmptyObject,
      { openReports: number; unhandledMessages: number } | null
    >;
  };
  notifications: {
    getUnreadNoticeCounts: FunctionReference<
      'query',
      EmptyObject,
      { events: number; messages: number; participation: number; products: number; sales: number }
    >;
    markNoticesSeen: FunctionReference<
      'mutation',
      {
        eventId?: Id<'events'> | undefined;
        area: 'events' | 'messages' | 'participation' | 'products' | 'sales';
      },
      null
    >;
    getMyNotificationPrefs: FunctionReference<
      'query',
      EmptyObject,
      Record<NotificationCategory, boolean> | null
    >;
    updateMyNotificationPrefs: FunctionReference<
      'mutation',
      {
        prefs: {
          offers?: boolean | undefined;
          reminders?: boolean | undefined;
          sales?: boolean | undefined;
          questions?: boolean | undefined;
          buyer?: boolean | undefined;
          organizer?: boolean | undefined;
        };
      },
      null
    >;
    getUnsubscribeInfo: FunctionReference<
      'query',
      {
        category: NotificationCategory;
        token: string;
      },
      { category: string; subscribed: boolean; canLogIn: boolean } | null
    >;
    unsubscribe: FunctionReference<
      'mutation',
      {
        category: NotificationCategory;
        token: string;
      },
      null
    >;
  };
  offline: {
    replay: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        actions: { id: string; name: string; args: unknown; label: string; doneAt: number }[];
      },
      { id: string; doneNow: boolean; error?: string }[]
    >;
    getFailedActions: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        _id: string;
        name: string;
        label: string;
        error: string;
        /** The German text, for rows from before errorParams */
        errorMessage: string;
        errorParams?: Record<string, string | number>;
        errorCause?: { code: string; params?: Record<string, string | number> };
        doneAt: number;
        userName?: string;
        resolvedAt?: number;
      }[]
    >;
    resolveFailedAction: FunctionReference<'mutation', { actionId: string }, { success: boolean }>;
    ensureCheckInSecret: FunctionReference<
      'mutation',
      Record<string, never>,
      { userId: string; keys: { eventId: Id<'events'>; version: number; secret: string }[] }
    >;
    getCheckInSecretsForEvent: FunctionReference<
      'mutation',
      { eventId: Id<'events'> },
      { userId: string; secret: string }[]
    >;
    renewCheckInKeys: FunctionReference<
      'mutation',
      { eventId: Id<'events'> },
      { success: boolean }
    >;
    getOwnCheckInVersions: FunctionReference<
      'query',
      Record<string, never>,
      { eventId: Id<'events'>; version: number }[]
    >;
    getPreparationStamp: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      { keys: string; products: string }
    >;
  };
  reservations: {
    /** The items somebody holds right now, for the public list */
    getReservedProducts: FunctionReference<'query', { eventId: Id<'events'> }, Id<'products'>[]>;
    create: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        productIds: Id<'products'>[];
        name: string;
        email: string;
        locale?: string;
      },
      { confirmBy: number }
    >;
    getByToken: FunctionReference<'query', { token: string }, PublicReservation | null>;
    /** Of the account with the address, open ones first */
    getMine: FunctionReference<'query', EmptyObject, MyReservation[]>;
    getMyReservation: FunctionReference<
      'query',
      { reservationId: Id<'reservations'> },
      PublicReservation | null
    >;
    confirm: FunctionReference<'mutation', ReservationKey, { number: number }>;
    cancel: FunctionReference<'mutation', ReservationKey, { success: boolean }>;
    listForTeam: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        pickupUntil: number;
        /** Not confirmed yet */
        pending: number;
        reservations: TeamReservation[];
      }
    >;
    /** Open ones for the cash desk, also part of the offline copy (`reservation` of items) */
    getForDesk: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        _id: Id<'reservations'>;
        number: number;
        name: string;
        until: number;
        packed: boolean;
        productIds: Id<'products'>[];
      }[]
    >;
    setPacked: FunctionReference<
      'mutation',
      { reservationId: Id<'reservations'>; packed: boolean },
      { success: boolean }
    >;
    cancelForTeam: FunctionReference<
      'mutation',
      { reservationId: Id<'reservations'> },
      { success: boolean }
    >;
    releaseItem: FunctionReference<
      'mutation',
      { reservationId: Id<'reservations'>; productId: Id<'products'> },
      { success: boolean }
    >;
  };
  offers: {
    makeOffer: FunctionReference<
      'mutation',
      {
        message?: string | undefined;
        productId: Id<'products'>;
        amount: number;
        /** For an account without a name */
        name?: string | undefined;
      },
      Id<'productOffers'>
    >;
    withdrawOffer: FunctionReference<'mutation', { offerId: Id<'productOffers'> }, null>;
    respondToOffer: FunctionReference<
      'mutation',
      { offerId: Id<'productOffers'>; accept: boolean; amount?: number | undefined },
      null
    >;
    getOffersForProduct: FunctionReference<
      'query',
      { productId: Id<'products'> },
      {
        _id: Id<'productOffers'>;
        amount: number;
        /** What the buyer had proposed, when accepted at another price */
        proposedAmount?: number | undefined;
        message: string | undefined;
        status: 'pending' | 'rejected' | 'accepted' | 'withdrawn' | 'redeemed';
        createdAt: number;
        buyerName: string;
      }[]
    >;
    getOffersForStaff: FunctionReference<
      'query',
      { productId: Id<'products'> },
      {
        offers: {
          _id: Id<'productOffers'>;
          amount: number;
          /** What the buyer had proposed, when accepted at another price */
          proposedAmount?: number | undefined;
          message: string | undefined;
          status: 'pending' | 'rejected' | 'accepted' | 'withdrawn' | 'redeemed';
          createdAt: number;
          buyerName: string;
        }[];
        canRespond: boolean;
      }
    >;
    getMyOfferForProduct: FunctionReference<
      'query',
      { productId: Id<'products'> },
      {
        _id: Id<'productOffers'>;
        amount: number;
        /** What the buyer had proposed, when accepted at another price */
        proposedAmount?: number | undefined;
        message: string | undefined;
        status: 'pending' | 'rejected' | 'accepted' | 'withdrawn' | 'redeemed';
        createdAt: number;
        buyerName: string;
        /** Of an accepted offer: the buyer shows it at the cash desk */
        code?: string;
      } | null
    >;
    /** The seller accepted the offer of someone else: no new ones */
    isAgreedWithOther: FunctionReference<'query', { productId: Id<'products'> }, boolean>;
    getAcceptedOffersForEventProduct: FunctionReference<
      'query',
      { eventProductId: Id<'eventProducts'> },
      {
        buyerName: string;
        _id: Id<'productOffers'>;
        amount: number;
        /** What the buyer had proposed, when accepted at another price */
        proposedAmount?: number | undefined;
        message: string | undefined;
        status: 'pending' | 'rejected' | 'accepted' | 'withdrawn' | 'redeemed';
        createdAt: number;
        /** What the buyer shows; missing in a copy from before it existed */
        code?: string;
      }[]
    >;
  };
  productQuestions: {
    listForProduct: FunctionReference<
      'query',
      { productId: Id<'products'> },
      {
        _id: Id<'productQuestions'>;
        question: string;
        answer: string | undefined;
        createdAt: number;
        answeredAt: number | undefined;
        askerName: string;
        isMine: boolean;
        canAnswer: boolean;
      }[]
    >;
    ask: FunctionReference<
      'mutation',
      { productId: Id<'products'>; question: string },
      Id<'productQuestions'>
    >;
    answer: FunctionReference<
      'mutation',
      { answer: string; questionId: Id<'productQuestions'> },
      null
    >;
    remove: FunctionReference<'mutation', { questionId: Id<'productQuestions'> }, null>;
  };
  products: {
    generateUploadUrl: FunctionReference<'mutation', EmptyObject, string>;
    /** Items of a file for the own stock (#417); the same `requestId` adds them once */
    importMyProducts: FunctionReference<
      'mutation',
      {
        requestId: string;
        items: {
          title: string;
          description: string;
          condition: 'new' | 'very-good' | 'good' | 'ok';
          productCategory: Id<'categories'>;
          price: number;
          attributes?: Record<string, string> | undefined;
        }[];
      },
      number
    >;
    addProduct: FunctionReference<
      'mutation',
      {
        attributes?: Record<string, string> | undefined;
        acceptsOffers?: boolean | undefined;
        minimumPrice?: number | undefined;
        title: string;
        vendorId: Id<'users'>;
        description: string;
        condition: 'new' | 'very-good' | 'good' | 'ok';
        images: Id<'_storage'>[];
        productCategory: Id<'categories'>;
        price: number;
        readyForSale: boolean;
        sold: boolean;
      },
      Id<'products'>
    >;
    updateProduct: FunctionReference<
      'mutation',
      {
        attributes?: Record<string, string> | undefined;
        acceptsOffers?: boolean | undefined;
        minimumPrice?: number | undefined;
        title: string;
        description: string;
        condition: 'new' | 'very-good' | 'good' | 'ok';
        images: Id<'_storage'>[];
        productCategory: Id<'categories'>;
        price: number;
        readyForSale: boolean;
        productId: Id<'products'>;
        /** The bazaars it is announced for from now on; without it they stay */
        eventIds?: Id<'events'>[] | undefined;
      },
      null
    >;
    addProductImages: FunctionReference<
      'mutation',
      { images: Id<'_storage'>[]; productId: Id<'products'> },
      null
    >;
    addProductAttributes: FunctionReference<
      'mutation',
      { attributes: { [x: string]: string }; productId: Id<'products'> },
      null
    >;
    deleteProduct: FunctionReference<'mutation', { id: Id<'products'> }, null>;
    deleteProducts: FunctionReference<'mutation', { ids: Id<'products'>[] }, null>;
    canDeleteProduct: FunctionReference<'query', { productId: Id<'products'> }, boolean>;
    getProduct: FunctionReference<
      'query',
      { productId: Id<'products'> },
      | (Omit<
          {
            _id: Id<'products'>;
            _creationTime: number;
            moderation?: { hiddenAt: number; hiddenBy: Id<'users'>; reason: string } | undefined;
            attributes?: Record<string, string> | undefined;
            acceptsOffers?: boolean | undefined;
            minimumPrice?: number | undefined;
            updatedAt: number;
            title: string;
            vendorId: Id<'users'>;
            description: string;
            condition: 'new' | 'very-good' | 'good' | 'ok';
            images: Id<'_storage'>[];
            productCategory: Id<'categories'>;
            price: number;
            readyForSale: boolean;
            sold: boolean;
          },
          'minimumPrice'
        > & {
          minimumPrice?: number | undefined;
          attributeList: CategoryAttribute[];
          activeListing: {
            eventId: Id<'events'>;
            eventProductId: Id<'eventProducts'>;
            eventTitle: string;
            features: EventFeatures;
            mayParticipate: boolean;
            status: string;
            startDate: number;
            endDate: number;
          } | null;
          isNegotiable: boolean;
          indexable: boolean;
          vendorPhone?: string | undefined;
          vendorFirstName?: string | undefined;
          vendorLastName?: string | undefined;
          categoryName: string;
          isOrganizer: boolean;
          organizerEventId: Id<'events'> | null;
          discountPercent?: number | undefined;
          discountRules?: DiscountRules | undefined;
          isLocked: boolean;
          /** For its seller: the item at each of its bazaars, the one that matters now first */
          eventStatuses?: ProductEventStatus[] | undefined;
          isAvailable?: boolean | undefined;
        })
      | null
    >;
    getImageUrls: FunctionReference<'query', { storageIds: Id<'_storage'>[] }, string[]>;
    getMyProducts: FunctionReference<'query', EmptyObject, ProductWithEvents[]>;
  };
  promos: {
    /** Texts and choices of the promo page; the app owns their shape (lib/promo) */
    getPromo: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      { promo: Record<string, unknown>; updatedAt: number } | null
    >;
    savePromo: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; promo: Record<string, unknown> },
      null
    >;
  };
  sumup: {
    /** The event organizer's account (desks of the team), or the own one without eventId */
    getConnection: FunctionReference<'query', { eventId?: Id<'events'> }, SumUpConnection>;
    /** A link to SumUp's consent page; valid once, for ten minutes */
    startConnect: FunctionReference<
      'mutation',
      { app?: boolean; redirectTo?: string },
      { url: string }
    >;
    disconnect: FunctionReference<'mutation', EmptyObject, { success: boolean }>;
  };
  payouts: {
    /** The own choice; null where the bazaar pays in cash only or the user does not sell */
    getMine: FunctionReference<'query', { eventId: Id<'events'> }, OwnPayout | null>;
    setMine: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; method: PayoutMethod; account?: BankAccount | undefined },
      null
    >;
    /** Who still gets money and how; for whoever settles the sellers */
    getOverview: FunctionReference<'query', { eventId: Id<'events'> }, PayoutOverview>;
    /** One seller's choice for whoever settles them; null like `getMine` */
    getForSeller: FunctionReference<
      'query',
      { eventId: Id<'events'>; sellerId: Id<'users'> },
      SellerPayoutChoice | null
    >;
    setForSeller: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        sellerId: Id<'users'>;
        method: PayoutMethod;
        account?: BankAccount | undefined;
        /** The money is in a file for the bank, and the team knows it is not carried out */
        notTransferred?: boolean | undefined;
      },
      null
    >;
    /** Every file made for the bank, newest first; for whoever settles the sellers */
    getFiles: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      { files: TransferFile[]; mayBook: boolean }
    >;
    /** The bank carried it out: settles everyone in it but `notTransferred` */
    bookFile: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; fileId: string; notTransferred?: Id<'users'>[] | undefined },
      { booked: number; changed: number }
    >;
    /** It never went to the bank: everyone in it is open again */
    discardFile: FunctionReference<'mutation', { eventId: Id<'events'>; fileId: string }, null>;
    /** Booked by mistake: takes the settlements back */
    reopenFile: FunctionReference<'mutation', { eventId: Id<'events'>; fileId: string }, null>;
    /** Cash for everyone of these who has not chosen or whose details are unusable */
    payMissingInCash: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; sellerIds: Id<'users'>[] },
      { changed: number }
    >;
    /** The file for the online banking; only while number and sum are as previewed */
    exportTransfers: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        payer?: BankAccount | undefined;
        again?: boolean | undefined;
        payments: number;
        total: number;
      },
      { messageId: string; xml: string; payments: number; total: number }
    >;
  };
  purchases: {
    deskProofToken: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; deskSaleId: string },
      string | null
    >;
    openProofs: FunctionReference<
      'mutation',
      { token: string } | { purchaseId: string },
      PurchaseProof[]
    >;
    shareContact: FunctionReference<
      'mutation',
      {
        token: string;
        purchaseId: string;
        consent: boolean;
        name?: string;
        email?: string;
        address?: string;
      },
      boolean
    >;
    sellProducts: FunctionReference<
      'mutation',
      {
        buyerEmail?: string | undefined;
        proofs?: ProofSelection[];
        items: {
          offerId?: Id<'productOffers'> | undefined;
          negotiatedPrice?: number | undefined;
          eventProductId: Id<'eventProducts'>;
          /** The reservation the item is picked up with */
          reservationId?: Id<'reservations'> | undefined;
          /** Promised to these, but the team sells it to somebody else on purpose */
          despite?: (Id<'reservations'> | Id<'productOffers'>)[] | undefined;
        }[];
        /** From the app: a retry after a lost reply returns the first sale */
        deskSaleId?: string | undefined;
        /** Cash when left out; kept with `deskSaleId` only */
        paymentMethod?: PaymentMethod | undefined;
        /** SumUp's code of the card payment; dropped for cash or when it is no code */
        cardTransactionCode?: string | undefined;
        registerId?: Id<'cashRegisters'> | undefined;
      },
      {
        proofToken?: string;
        purchaseIds: Id<'purchase'>[];
        total: number;
        /** What the desk took: the total, at direct sales only their commission */
        taken: number;
      }
    >;
    getCheckoutItem: FunctionReference<
      'query',
      { eventId: Id<'events'>; productId: string },
      {
        eventProductId: Id<'eventProducts'>;
        productId: Id<'products'>;
        title: string;
        image: Id<'_storage'>;
        status: EventProductStatus;
        price: number;
        discountPercent: number | undefined;
        listPrice: number;
        minimumPrice: number | undefined;
        /** Held for somebody until `until`; without a number not confirmed yet */
        reservation?: { _id: Id<'reservations'>; number?: number; name: string; until: number };
        sellerPaidOut: boolean;
        categoryId?: string;
        attributes: CategoryAttribute[];
        internalNote?: string;
        /** The seller, so a cart shares the rest of the fee cap among their items */
        sellerId: Id<'users'>;
        /** Direct sale with a fee cap: the commission the seller still pays at most */
        feeCapLeft?: number;
        /** The seller's commission in percent, when their fee group has its own (#302) */
        commissionPercent?: number;
        /** The seller's least commission in € per sold item (#362) */
        minCommission?: number;
      } | null
    >;
    getCheckoutSnapshot: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        takenAt: number;
        items: (NonNullable<Api['purchases']['getCheckoutItem']['_returnType']> & {
          offers: Api['offers']['getAcceptedOffersForEventProduct']['_returnType'];
        })[];
      }
    >;
    syncOfflineSales: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        sales: {
          deskSaleId: string;
          soldAt: number;
          buyerEmail?: string | undefined;
          proofs?: ProofSelection[];
          paymentMethod?: PaymentMethod | undefined;
          cardTransactionCode?: string | undefined;
          registerId?: Id<'cashRegisters'> | undefined;
          /** How the desk sold: it took only the commission. Booked that way */
          directSale?: boolean | undefined;
          items: {
            eventProductId: Id<'eventProducts'>;
            productId: Id<'products'>;
            title: string;
            paid: number;
            priceSource: 'list' | 'offer' | 'negotiated';
            offerId?: Id<'productOffers'> | undefined;
            reservationId?: Id<'reservations'> | undefined;
            /** Direct sale: the commission the desk took */
            taken?: number | undefined;
          }[];
        }[];
      },
      {
        deskSaleId: string;
        bookedNow: boolean;
        purchaseIds: Id<'purchase'>[];
        conflicts: Id<'products'>[];
      }[]
    >;
    getSaleConflicts: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        _id: string;
        productId?: Id<'products'>;
        title: string;
        amount: number;
        reason: string;
        soldAt: number;
        cashier?: string;
        /** `card`: a refund goes back over the card terminal */
        paymentMethod: PaymentMethod;
        cardTransactionCode?: string;
        resolvedAt?: number;
        resolvedBy?: string;
        /** Whether the buyer got the money back; missing where nobody was asked */
        refunded?: boolean;
        /** The buyer paid the seller, the desk took only the commission */
        directSale?: boolean;
        /** What the desk took; missing when not known */
        taken?: number;
        /** Sold by the viewer */
        mine?: boolean;
        /** The sale of the item that counts */
        validReceipt?: string;
        validCashier?: string;
      }[]
    >;
    resolveSaleConflict: FunctionReference<
      'mutation',
      { conflictId: string; refunded?: boolean },
      { success: boolean }
    >;
    undoSale: FunctionReference<
      'mutation',
      { eventProductId: Id<'eventProducts'> },
      { success: boolean }
    >;
    getMySales: FunctionReference<
      'query',
      EmptyObject,
      {
        event: {
          _id: Id<'events'>;
          title: string;
          startDate: number;
          endDate: number;
          /** The seller's commission: their fee group's or the bazaar's */
          commissionPercent: number;
          /** The least commission in € per sold item that goes with it (#362) */
          minCommission?: number | undefined;
          /** The seller's fee group (#302) */
          feeGroup?: string | undefined;
          /** Sellers choose between cash and a transfer (#421) */
          bankTransfer?: boolean | undefined;
          intakeFeeMode?: IntakeFeeMode | undefined;
        };
        paid: boolean;
        /** Settled by bank transfer, not in cash */
        paidByTransfer?: boolean | undefined;
        /** Not settled yet, but the money is on its way to the bank */
        transferPending?: boolean | undefined;
        sellerNumber: number | undefined;
        items: {
          hasProof?: boolean;
          purchaseId: Id<'purchase'>;
          productId?: Id<'products'> | undefined;
          title: string;
          description: string;
          images: Id<'_storage'>[];
          sale: SaleInfo;
        }[];
        /** What did not sell and is back with the seller or was donated */
        unsold: {
          productId: Id<'products'>;
          title: string;
          status: 'returned' | 'donated';
        }[];
        totals: {
          revenue: number;
          commission: number;
          intakeFee: IntakeFee;
          /** Fees above the cap given back */
          feeCapCredit: number;
          /** Fees paid when handing in; part of the payout. Missing from older backends */
          prepaidFee?: number;
          payoutRounding?: number;
          payout: number;
        };
      }[]
    >;
  };
  receipts: {
    list: FunctionReference<
      'query',
      {
        eventId: Id<'events'>;
        search?: string | undefined;
        cashierId?: Id<'users'> | undefined;
        unassigned?: boolean | undefined;
        /** Only purchases with an item of this seller */
        sellerId?: Id<'users'> | undefined;
        page?: number | undefined;
      },
      { total: number; purchases: number; pageSize: number; receipts: ReceiptRow[] }
    >;
    get: FunctionReference<
      'query',
      {
        eventId: Id<'events'>;
        receiptId?: string | undefined;
        /** The purchase this item was sold with */
        productId?: Id<'products'> | undefined;
      },
      PurchaseReceipt | null
    >;
    /** Whom the search can find: who sold at the desk, and whose items were sold */
    getPeople: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      { cashiers: ReceiptPerson[]; sellers: ReceiptPerson[] }
    >;
  };
  sellerNotes: {
    /** The team's notes on the sellers who have one (#435) */
    listForEvent: FunctionReference<'query', { eventId: Id<'events'> }, SellerNotes[]>;
    /** What the team wrote for the signed-in seller; never its internal note */
    getMine: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      { text: string; updatedAt: number } | null
    >;
    /** `version`: of the note the writer saw, null for none; refused when it is another now */
    save: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        sellerId: Id<'users'>;
        audience: SellerNoteAudience;
        text: string;
        version: string | null;
      },
      null
    >;
  };
  sellerNumbers: {
    assignMissingSellerNumbers: FunctionReference<'mutation', { eventId: Id<'events'> }, number>;
    getMySellerNumber: FunctionReference<'query', { eventId: Id<'events'> }, number | null>;
    /** The seller's own limits at a bazaar and what is used of them; null for others */
    getMyItemPlaces: FunctionReference<'query', { eventId: Id<'events'> }, ItemPlaces | null>;
  };
  sellerRecords: {
    getProofOfOffers: FunctionReference<
      'query',
      { eventId: Id<'events'> },
      {
        event: { title: string; location: string; startDate: number; endDate: number };
        items: ProofItem[];
      }
    >;
  };
  settlement: {
    getExport: FunctionReference<'query', { eventId: Id<'events'> }, SettlementExport>;
  };
  sitePages: {
    get: FunctionReference<
      'query',
      { slug: 'imprint' | 'privacy' | 'terms' },
      { title: string; markdown: string; version: number; updatedAt: number } | null
    >;
    listForAdmin: FunctionReference<
      'query',
      EmptyObject,
      {
        slug: 'imprint' | 'privacy' | 'terms';
        title: string | undefined;
        markdown: string | undefined;
        version: number | undefined;
        updatedAt: number | undefined;
        updatedByName: string | undefined;
        hasPlaceholders: boolean;
      }[]
    >;
    save: FunctionReference<
      'mutation',
      { title: string; slug: 'imprint' | 'privacy' | 'terms'; markdown: string },
      number
    >;
  };
  users: {
    viewer: FunctionReference<
      'query',
      EmptyObject,
      {
        _id: Id<'users'>;
        _creationTime: number;
        name?: string | undefined;
        image?: string | undefined;
        email?: string | undefined;
        emailVerificationTime?: number | undefined;
        phone?: string | undefined;
        phoneVerificationTime?: number | undefined;
        isAnonymous?: boolean | undefined;
        firstName?: string | undefined;
        lastName?: string | undefined;
        street?: string | undefined;
        city?: string | undefined;
        zipCode?: string | undefined;
        country?: string | undefined;
        verificationToken?: string | undefined;
        isMailConfirmed?: boolean | undefined;
        status?: 'notVerified' | 'active' | 'inactive' | 'deleted' | 'banned' | undefined;
        lastLoginAt?: number | undefined;
        systemRole?: 'admin' | 'user' | undefined;
        needsOnboarding?: boolean | undefined;
        checkInToken?: string | undefined;
        checkInTokenExpires?: number | undefined;
        managedByEventId?: Id<'events'> | undefined;
        contactEmail?: string | undefined;
        notificationPrefs?:
          | {
              offers?: boolean | undefined;
              reminders?: boolean | undefined;
              sales?: boolean | undefined;
              questions?: boolean | undefined;
              buyer?: boolean | undefined;
              organizer?: boolean | undefined;
            }
          | undefined;
        unsubscribeToken?: string | undefined;
        locale?: 'de' | 'en' | undefined;
      } | null
    >;
    getUserProviders: FunctionReference<'query', EmptyObject, string[]>;
    markOnboardingSeen: FunctionReference<'mutation', EmptyObject, null>;
    update: FunctionReference<
      'mutation',
      {
        phone?: string | undefined;
        firstName?: string | undefined;
        lastName?: string | undefined;
        street?: string | undefined;
        city?: string | undefined;
        zipCode?: string | undefined;
        country?: string | undefined;
        status?: 'notVerified' | 'active' | 'inactive' | 'deleted' | 'banned' | undefined;
      },
      null
    >;
    isMyProfileFixed: FunctionReference<'query', EmptyObject, boolean>;
    /** A bazaar for its region (#304) let the user in by postal code and country */
    isMyPostalCodeFixed: FunctionReference<'query', EmptyObject, boolean>;
    getMissinfProfileData: FunctionReference<'query', { userId: Id<'users'> }, string[]>;
    setDeleted: FunctionReference<
      'mutation',
      { immediately?: boolean | undefined; settlementExported?: boolean | undefined },
      null
    >;
    getAccountDeletionInfo: FunctionReference<
      'query',
      { userId?: Id<'users'> | undefined },
      {
        graceDays: number;
        pastOrganizedEvents: {
          _id: Id<'events'>;
          title: string;
          endDate: number;
          coOrganizers: { _id: Id<'users'>; name: string | null }[];
        }[];
      }
    >;
    deleteUserForAdmin: FunctionReference<
      'mutation',
      { userId: Id<'users'>; settlementExported?: boolean | undefined },
      { ok: boolean }
    >;
    generateCheckInToken: FunctionReference<
      'mutation',
      EmptyObject,
      { token: string; expires: number }
    >;
    getUserByCheckInToken: FunctionReference<
      'query',
      { eventId: Id<'events'>; token: string },
      {
        _id: Id<'users'>;
        _creationTime: number;
        name?: string | undefined;
        image?: string | undefined;
        email?: string | undefined;
        emailVerificationTime?: number | undefined;
        phone?: string | undefined;
        phoneVerificationTime?: number | undefined;
        isAnonymous?: boolean | undefined;
        firstName?: string | undefined;
        lastName?: string | undefined;
        street?: string | undefined;
        city?: string | undefined;
        zipCode?: string | undefined;
        country?: string | undefined;
        verificationToken?: string | undefined;
        isMailConfirmed?: boolean | undefined;
        status?: 'notVerified' | 'active' | 'inactive' | 'deleted' | 'banned' | undefined;
        lastLoginAt?: number | undefined;
        systemRole?: 'admin' | 'user' | undefined;
        needsOnboarding?: boolean | undefined;
        checkInToken?: string | undefined;
        checkInTokenExpires?: number | undefined;
        managedByEventId?: Id<'events'> | undefined;
        contactEmail?: string | undefined;
        notificationPrefs?:
          | {
              offers?: boolean | undefined;
              reminders?: boolean | undefined;
              sales?: boolean | undefined;
              questions?: boolean | undefined;
              buyer?: boolean | undefined;
              organizer?: boolean | undefined;
            }
          | undefined;
        unsubscribeToken?: string | undefined;
        locale?: 'de' | 'en' | undefined;
      } | null
    >;
    getExportData: FunctionReference<
      'query',
      EmptyObject,
      {
        profile: {
          name: string | undefined;
          email: string | undefined;
          phone: string | undefined;
          firstName: string | undefined;
          lastName: string | undefined;
          street: string | undefined;
          city: string | undefined;
          zipCode: string | undefined;
          country: string | undefined;
          createdAt: number;
        };
        products: {
          title: string;
          description: string;
          price: number;
          condition: 'new' | 'very-good' | 'good' | 'ok';
          createdAt: number;
        }[];
        organizedEvents: {
          title: string;
          description: string;
          location: string;
          street?: string | undefined;
          postalCode?: string | undefined;
          city?: string | undefined;
          country?: string | undefined;
          startDate: number;
          endDate: number;
          createdAt: number;
        }[];
        sales: {
          event: string;
          title?: string | undefined;
          totalAmount: number;
          commissionAmount: number;
          payoutAmount: number;
          soldAt: number;
        }[];
        sellerParticipations: {
          event: string;
          sellerNumber?: number | undefined;
          payoutReceived: boolean;
          payoutAmount: number;
          intakeFee?: number | undefined;
          privateSellerConfirmedAt?: number | undefined;
          recordedDetails?: Record<string, string | number> | undefined;
          /** What the team wrote for the seller */
          noteFromTeam?: string | undefined;
        }[];
        applications: {
          event: string;
          status: string;
          message?: string | undefined;
          appliedAt: number;
        }[];
        offers: {
          event: string;
          product: string;
          amount: number;
          message?: string | undefined;
          status: string;
          createdAt: number;
        }[];
        questions: {
          event: string;
          product: string;
          question: string;
          answer?: string | undefined;
          createdAt: number;
        }[];
        eventRoles: { event: string; role: string; createdAt: number }[];
        timeSlots: {
          event: string;
          purpose: SlotPurpose;
          start: number;
          end: number;
          name?: string;
          places: number;
          bookedAt: number;
          arrivedAt?: number;
        }[];
        exportDate: string;
      }
    >;
    getE2eVerificationCode: FunctionReference<'query', { email: string }, string>;
    confirmEmailForE2E: FunctionReference<'mutation', { email: string }, { ok: boolean }>;
    setProfileForE2E: FunctionReference<
      'mutation',
      {
        phone?: string | undefined;
        firstName?: string | undefined;
        lastName?: string | undefined;
        street?: string | undefined;
        city?: string | undefined;
        zipCode?: string | undefined;
        country?: string | undefined;
        email: string;
      },
      { ok: boolean }
    >;
    listUsersForAdmin: FunctionReference<
      'query',
      EmptyObject,
      {
        _id: Id<'users'>;
        _creationTime: number;
        name: string | undefined;
        email: string | undefined;
        phone: string | undefined;
        status: 'notVerified' | 'active' | 'inactive' | 'deleted' | 'banned' | undefined;
        systemRole: 'admin' | 'user' | undefined;
        lastLoginAt: number | undefined;
        isWalkIn: boolean;
        /** The bazaar whose team created this seller without an account */
        eventTitle?: string;
      }[]
    >;
    setMyLocale: FunctionReference<'mutation', { locale: 'de' | 'en' }, null>;
  };
  walkInSellers: {
    createWalkInSeller: FunctionReference<
      'mutation',
      {
        phone?: string | undefined;
        contactEmail?: string | undefined;
        firstName: string;
        lastName: string;
        /** Street, postal code and town are needed where the bazaar keeps a record (#473) */
        street?: string | undefined;
        zipCode?: string | undefined;
        city?: string | undefined;
        country?: string | undefined;
        eventId: Id<'events'>;
      },
      Id<'users'>
    >;
    /** Fields left out stay as they are; name and address stay once recorded for the proof */
    updateWalkInSeller: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        sellerId: Id<'users'>;
        firstName?: string | undefined;
        lastName?: string | undefined;
        phone?: string | undefined;
        contactEmail?: string | undefined;
        street?: string | undefined;
        zipCode?: string | undefined;
        city?: string | undefined;
        country?: string | undefined;
      },
      null
    >;
    /** Not once the bazaar took something in from them */
    deleteWalkInSeller: FunctionReference<
      'mutation',
      { eventId: Id<'events'>; sellerId: Id<'users'> },
      null
    >;
    saveWalkInProduct: FunctionReference<
      'mutation',
      {
        /** A new item that lies on the table: taken in at once */
        accept?: boolean;
        images?: Id<'_storage'>[] | undefined;
        attributes?: Record<string, string> | undefined;
        acceptsOffers?: boolean | undefined;
        minimumPrice?: number | undefined;
        productId?: Id<'products'> | undefined;
        title: string;
        description: string;
        condition: 'new' | 'very-good' | 'good' | 'ok';
        productCategory: Id<'categories'>;
        price: number;
        eventId: Id<'events'>;
        sellerId: Id<'users'>;
      },
      Id<'products'>
    >;
    deleteWalkInProduct: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        productId: Id<'products'>;
      },
      null
    >;
    importWalkInProducts: FunctionReference<
      'mutation',
      {
        eventId: Id<'events'>;
        sellerId: Id<'users'>;
        items: {
          title: string;
          description: string;
          condition: 'new' | 'very-good' | 'good' | 'ok';
          productCategory: Id<'categories'>;
          price: number;
          attributes?: Record<string, string> | undefined;
        }[];
      },
      number
    >;
  };
}

// Helpers for the hooks, in the shape of convex/server

export type AnyFunction = FunctionReference<'query' | 'mutation', any, any>;
export type FunctionArgs<F extends AnyFunction> = F['_args'];
export type FunctionReturnType<F extends AnyFunction> = F['_returnType'];
/** Arguments of a call: optional when the function takes none. */
export type OptionalRestArgs<F extends AnyFunction> = F['_args'] extends EmptyObject
  ? [args?: F['_args']]
  : [args: F['_args']];
/** Like OptionalRestArgs, or "skip" to not run a query. */
export type OptionalRestArgsOrSkip<F extends AnyFunction> = F['_args'] extends EmptyObject
  ? [args?: F['_args'] | 'skip']
  : [args: F['_args'] | 'skip'];
