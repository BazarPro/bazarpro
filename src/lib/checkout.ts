import type { Id } from './api/types';
import { commissionOf } from '../shared/commission';
import { cappedCommission } from '../shared/feeCap';

export type PriceChoice = 'list' | 'negotiated' | Id<'productOffers'>;

export interface CartEntry {
  productId: Id<'products'>;
  choice: PriceChoice;
  negotiatedInput: string;
  /** Called up with this reservation (#430); `count`: how many items it held then */
  pickup?: CartPickup;
  /** Promised to these, but the team sells it to somebody else on purpose */
  despite?: ClaimId[];
}

export type ClaimId = Id<'reservations'> | Id<'productOffers'>;

/** Somebody the item is promised to: held for them (#430) or at a price agreed (#474). */
export type Claim =
  | { kind: 'reservation'; id: Id<'reservations'>; name: string; number?: number; until: number }
  | { kind: 'agreed'; id: Id<'productOffers'>; name: string; price: number; code?: string };

/** Who an item is promised to, without whom it is sold to in this cart. */
export function claimsOn(
  item: {
    listPrice: number;
    reservation?: { _id: Id<'reservations'>; name: string; number?: number; until: number };
  },
  offers: readonly {
    _id: Id<'productOffers'>;
    buyerName: string;
    amount: number;
    code?: string;
  }[],
  entry: CartEntry,
  now: number
): Claim[] {
  const claims: Claim[] = [];
  const held = item.reservation;
  if (held && held._id !== entry.pickup?.id && held.until > now) {
    const { _id: id, name, number, until } = held;
    claims.push({ kind: 'reservation', id, name, number, until });
  }
  for (const { _id: id, buyerName: name, amount, code } of offers) {
    if (id === entry.choice) continue;
    claims.push({ kind: 'agreed', id, name, price: Math.min(amount, item.listPrice), code });
  }
  return claims;
}

export interface CartPickup {
  id: Id<'reservations'>;
  number: number;
  name: string;
  count: number;
}

const CHECKOUT_SOUND_STORAGE_KEY = 'bazarpro:checkout:sound-enabled';
const CHECKOUT_CAMERA_STORAGE_KEY = 'bazarpro:checkout:camera-enabled';
const HAND_SCANNER_KEY = 'bazarpro:checkout:hand-scanner';

export function getHandScannerEnabled(): boolean {
  try {
    return localStorage.getItem(HAND_SCANNER_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setHandScannerEnabled(enabled: boolean) {
  try {
    localStorage.setItem(HAND_SCANNER_KEY, String(enabled));
  } catch {
    // The setting still applies to the open checkout.
  }
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** UUID of the Rust backend, or the Convex id on labels printed before (backend/src/shape.rs) */
const PRODUCT_ID = `${UUID}|[a-z0-9]{16,}`;
/** The product page, or the short link of the labels (/P/<UUID>, src/lib/labelQr.ts) */
const LABEL_URL = new RegExp(`/(?:products/view|p)/(${PRODUCT_ID})(?![a-z0-9-])`, 'i');
const TYPED_ID = new RegExp(`^(?:${PRODUCT_ID})$`, 'i');
const IS_UUID = new RegExp(`^${UUID}$`, 'i');

/** Product id from a scanned label (link to the product) or a typed id. */
export function productIdFromCode(code: string): string | null {
  const value = code.trim();
  const id = value.match(LABEL_URL)?.[1] ?? (TYPED_ID.test(value) ? value : null);
  // Labels carry UUIDs in upper case; the cart compares ids as text
  return id && IS_UUID.test(id) ? id.toLowerCase() : id;
}

export function getCheckoutCartStorageKey(eventId: string): string {
  return `bazarpro:checkout:cart:${eventId}`;
}

export function loadCachedCart(eventId: string): CartEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getCheckoutCartStorageKey(eventId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is CartEntry =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof entry.productId === 'string' &&
        entry.productId.length > 0 &&
        typeof entry.choice === 'string' &&
        typeof entry.negotiatedInput === 'string'
    );
  } catch {
    return [];
  }
}

export function saveCachedCart(eventId: string, cart: CartEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getCheckoutCartStorageKey(eventId), JSON.stringify(cart));
  } catch {
    // Ignore storage quota or access errors
  }
}

/** An item from elsewhere in the app joins the cart of the bazaar's cash desk. */
export function addToCachedCart(eventId: string, productId: Id<'products'>): void {
  const cart = loadCachedCart(eventId);
  if (cart.some((entry) => entry.productId === productId)) return;
  saveCachedCart(eventId, [...cart, { productId, choice: 'list', negotiatedInput: '' }]);
}

export function clearCachedCart(eventId: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(getCheckoutCartStorageKey(eventId));
  } catch {
    // Ignore storage errors
  }
}

/** Off until asked for: the camera drains the battery and does not need to watch the desk. */
export function getCheckoutCameraEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(CHECKOUT_CAMERA_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setCheckoutCameraEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CHECKOUT_CAMERA_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
}

export function getCheckoutSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = localStorage.getItem(CHECKOUT_SOUND_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  } catch {
    return true;
  }
}

export function setCheckoutSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CHECKOUT_SOUND_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
}

let audioContextInstance: AudioContext | null = null;

export function _resetAudioContext(): void {
  audioContextInstance = null;
}

/** The one sound for an item the desk can sell: once per scan, after the item was checked. */
export function playScanBeep(): void {
  playTone(1046, 0.1);
}

/** Low and longer, so nobody takes it for the beep of a good scan. */
export function playErrorTone(): void {
  playTone(220, 0.25);
}

function playTone(frequency: number, seconds: number): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioContextInstance || audioContextInstance.state === 'closed') {
      audioContextInstance = new AudioCtx();
    }
    if (audioContextInstance.state === 'suspended') {
      void audioContextInstance.resume();
    }
    const osc = audioContextInstance.createOscillator();
    const gain = audioContextInstance.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequency, audioContextInstance.currentTime);
    gain.gain.setValueAtTime(0.15, audioContextInstance.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContextInstance.currentTime + seconds);
    osc.connect(gain);
    gain.connect(audioContextInstance.destination);
    osc.start();
    osc.stop(audioContextInstance.currentTime + seconds);
  } catch {
    // Ignore errors from browser autoplay policies or audio failures
  }
}

/**
 * What the cash desk takes for items sold at `prices`: the prices, at a direct sale the
 * commission of each. The backend's rule is desk_takes (backend/src/modules/docs.rs).
 */
export function deskTakes(prices: number[], directSale: boolean, percent: number): number {
  const cents = prices.reduce(
    (sum, price) => sum + Math.round((directSale ? commissionOf(price, percent) : price) * 100),
    0
  );
  return cents / 100;
}

/** A line of the cart as far as the commission of a direct sale needs it. */
export interface CommissionLine {
  price: number;
  sellerId?: string;
  /** What is left of the seller's fee cap before this cart; unset without a cap */
  feeCapLeft?: number;
  /** The seller's commission when their fee group has its own (#302) */
  commissionPercent?: number;
  /** The seller's least commission in € per sold item (#362) */
  minCommission?: number;
}

/**
 * The commission of each line of a direct sale, as the backend books the cart: lines of
 * the same seller share the rest of the fee cap in cart order.
 */
export function deskCommissions(lines: CommissionLine[], percent: number): number[] {
  const paid = new Map<string, number>();
  return lines.map(({ price, sellerId, feeCapLeft, commissionPercent, minCommission }) => {
    const commission = commissionOf(price, commissionPercent ?? percent, minCommission);
    if (feeCapLeft === undefined || sellerId === undefined) return commission;
    const before = paid.get(sellerId) ?? 0;
    const capped = cappedCommission(commission, before, feeCapLeft);
    paid.set(sellerId, Math.round((before + capped) * 100) / 100);
    return capped;
  });
}

/**
 * An amount typed at the desk, or null while it is not one: "20", "20,5", "20.50",
 * "50 €", "20,-" and "1.000" (a point before three digits groups thousands).
 */
export function parseAmount(input: string): number | null {
  let text = input.replace(/[\s€]/g, '').replace(/,-$/, '');
  if (text.includes(',')) {
    text = text.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
    text = text.replace(/\./g, '');
  }
  if (text === '' || !/^\d+(\.\d{0,2})?$/.test(text)) return null;
  return Number(text);
}
