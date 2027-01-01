import type {
  FeeCapSpent,
  OfflineSale,
  SnapshotItem,
  useOfflineCheckout,
} from '../../../../../lib/offlineCheckout';
import type { api } from '../../../../../lib/api/functions';
import type { FunctionArgs, FunctionReturnType, Id } from '../../../../../lib/api/types';
import type { CartEntry, ClaimId } from '../../../../../lib/checkout';
import type { SumUpSoloState } from '../../../../../lib/sumupSolo';
import type { SumUpState } from '../../../../../native/sumup';
import type { StoredEventFeatures } from '../../../../../shared/eventFeatures';

/** What a cart line resolved to: ready to sell with a price, or a problem to fix. */
export type ResolvedLine =
  | {
      ok: true;
      price: number;
      /** Direct sale with a fee cap: the seller and what is left of their cap */
      sellerId?: Id<'users'>;
      feeCapLeft?: number;
      /** The seller's commission when their fee group has its own (#302) */
      commissionPercent?: number;
      /** Their least commission in € per sold item (#362) */
      minCommission?: number;
      /** For the offline queue: what the desk sold and why at this price */
      productId: Id<'products'>;
      title: string;
      categoryId?: string;
      source: OfflineSale['items'][number]['priceSource'];
      request: {
        eventProductId: Id<'eventProducts'>;
        offerId?: Id<'productOffers'>;
        negotiatedPrice?: number;
        reservationId?: Id<'reservations'>;
        despite?: ClaimId[];
      };
    }
  | {
      ok: false;
      problem: string;
      title?: string;
      /** Not by a choice at this desk: e.g. sold at another one meanwhile */
      outside?: boolean;
    };

export type ReadyLine = Extract<ResolvedLine, { ok: true }>;

export type SellRequest = FunctionArgs<typeof api.purchases.sellProducts>;

/** An item as the desk looks it up: undefined while it is checked, null when there is none. */
export type DeskItem = {
  item: Omit<SnapshotItem, 'offers'> | null | undefined;
  offers: SnapshotItem['offers'] | undefined;
  /** Offline without a copy of the items: nothing can be looked up */
  noCopy?: boolean;
  /** No connection and no copy: looked up once it is back */
  waits?: boolean;
};

/** A reservation the desk can call up by its pickup number (#430). */
export type DeskReservation = Omit<
  FunctionReturnType<typeof api.reservations.getForDesk>[number],
  'packed'
>;

/** What a training run follows; the real desk does not listen. */
export type DeskStep = 'scanned' | 'duplicate' | 'removed';

/** What was sold, for the summary of a training run. */
export interface SoldCart {
  lines: ReadyLine[];
  /** What the desk took: the sum, at a direct sale the commission */
  taken: number;
  given: number | null;
  change: number | null;
}

/**
 * Where the cash desk gets its items from and where its sales go. The desk itself
 * (CashDesk.tsx) neither books nor keeps anything on the device, so a training run
 * uses the same screen on a source that has only its memory (useTrainingDesk.ts).
 */
export interface Desk {
  eventId: string;
  /** Marks the desk as practice and leaves out receipts and proofs */
  training: boolean;
  /** The bazaar has several registers and nobody chose one here: no sale yet */
  registerMissing?: boolean;
  event:
    | {
        title: string;
        commission: number;
        features?: Partial<StoredEventFeatures>;
        /** Missing in a training run, which does not depend on the day */
        startDate?: number;
        endDate?: number;
      }
    | null
    | undefined;
  /** What a scanned or typed code stands for */
  read: (code: string) => { productId: Id<'products'> } | { refused: string };
  /** A hook: the same one for as long as the desk is open */
  useItem: (productId: Id<'products'>) => DeskItem;
  /** What visitors reserved online; null: this desk hands out none, as in a training run */
  reservations: DeskReservation[] | null;
  offline: Omit<ReturnType<typeof useOfflineCheckout>, 'sync'>;
  connected: boolean;
  /** Card payments over SumUp; null: the desk takes cash only */
  card: { sumUp: SumUpState; solo: SumUpSoloState } | null;
  /** The cart and "Gegeben" over a reload */
  stored: { cart: CartEntry[]; given: string };
  storeCart: (cart: CartEntry[]) => void;
  storeGiven: (given: string) => void;
  sell: (
    request: SellRequest,
    sold: SoldCart
  ) => Promise<FunctionReturnType<typeof api.purchases.sellProducts>>;
  /** Keeps a sale on the device until it can be booked */
  queue: (sale: OfflineSale, feeCapSpent: FeeCapSpent, taken: number) => Promise<void>;
  onStep?: (step: DeskStep, productId: Id<'products'>) => void;
}
