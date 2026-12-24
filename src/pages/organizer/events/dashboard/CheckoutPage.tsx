import {
  PaymentMethodToggle,
  StepHeading,
  StepNumber,
} from '../../../../components/events/CheckoutControls';
import { formatItemPrice } from '../../../../lib/productDisplay';
import { PageHeader } from '../../../../components/ui/page-header';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InfoTip, LabelWithInfo } from '../../../../components/ui/info-tip';
import { Switch } from '../../../../components/ui/switch';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { BrandMark } from '../../../../components/layout/BrandMark';
import { useConnected, useMutation, useQuery } from '../../../../lib/api/react';
import { isNetworkError } from '../../../../lib/offlineMode';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  CreditCard,
  ArrowLeft,
  ArrowRight,
  SlidersHorizontal,
  Mail,
  Maximize2,
  Minimize2,
  ShoppingCart,
  StickyNote,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { api } from '../../../../lib/api/functions';
import type { FunctionArgs, Id, PaymentMethod } from '../../../../lib/api/types';
import { EMAIL_PATTERN } from '../../../../shared/constants';
import { Button } from '../../../../components/ui/button';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '../../../../components/ui/sheet';
import { StickyActionBar } from '../../../../components/ui/sticky-action-bar';
import { Checkbox } from '../../../../components/ui/checkbox';
import { Notice } from '../../../../components/ui/notice';
import { Input } from '../../../../components/ui/input';
import { Label } from '../../../../components/ui/label';
import { ImageWithFallback } from '../../../../components/ui/image-with-fallback';
import { QRCodeScanner } from '../../../../components/ui/QRCodeScanner';
import { getUserFacingErrorMessage } from '../../../../lib/errors';
import { cn, formatPrice } from '../../../../lib/utils';
import { Trans, useTranslation } from 'react-i18next';
import { dateLocale } from '../../../../i18n/format';
import { categoryFieldText } from '../../../../i18n/categoryFields';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { PageSkeleton } from '../../../../components/ui/loading';
import {
  clearCachedCart,
  deskCommissions,
  deskTakes,
  getCheckoutCameraEnabled,
  getCheckoutSoundEnabled,
  getHandScannerEnabled,
  setHandScannerEnabled,
  loadCachedCart,
  parseAmount,
  playScanBeep,
  productIdFromCode,
  saveCachedCart,
  setCheckoutCameraEnabled,
  setCheckoutSoundEnabled,
  type CartEntry,
  type PriceChoice,
} from '../../../../lib/checkout';
import { Skeleton } from '../../../../components/ui/skeleton';
import {
  enqueueSale,
  lookupOffline,
  useOfflineCheckout,
  type CheckoutSnapshot,
  type OfflineSale,
} from '../../../../lib/offlineCheckout';
import { OfflineCheckoutBanner } from './components/OfflineCheckoutBanner';
import { OfflineQueueRefused } from './components/OfflineQueueRefused';
import { SumUpPanel, SumUpUnclearDialog } from './components/SumUpPanel';
import { SumUpSoloPanel } from './components/SumUpSoloPanel';
import { SUMUP_MIN_AMOUNT, useSumUp, type SumUpOutcome } from '../../../../native/sumup';
import { useSumUpSolo } from '../../../../lib/sumupSolo';
import { useOfflinePreparation } from '../../../../lib/offlinePrefetch';
import { ConfirmDialog } from '../../../../components/ui/confirm-dialog';
import { ProofAccess, ProofPicker, SyncedProofs } from './components/ProofPicker';
import { selectProofs, type Choices } from './components/proofSelection';

import { commissionOf, leastCommissionApplies } from '../../../../shared/commission';
import { resolveEventFeatures } from '../../../../shared/eventFeatures';

/** The same code stays in front of the camera for a moment: ignore repeats meanwhile. */
const REPEAT_SCAN_MS = 2500;

/** Between two tries to book a sale the backend did not answer for */
const RESEND_MS = 1500;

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
      };
    }
  | { ok: false; problem: string };

type SellRequest = FunctionArgs<typeof api.purchases.sellProducts>;

/** Failures of a SumUp payment the desk explains itself; others show SumUp's text. */
const SUMUP_FAILURES = [
  'cancelled',
  'notLoggedIn',
  'permission',
  'noConnectivity',
  'tapToPayActivation',
] as const;

/** The biggest euro note: more change than that is rather a typo */
const LARGEST_NOTE = 500;

const givenKey = (eventId: string | undefined) => `bazarpro.checkout.given.${eventId}`;
function loadGiven(eventId: string | undefined): string {
  try {
    return (eventId && sessionStorage.getItem(givenKey(eventId))) || '';
  } catch {
    return '';
  }
}
function saveGiven(eventId: string | undefined, given: string) {
  if (!eventId) return;
  try {
    if (given) sessionStorage.setItem(givenKey(eventId), given);
    else sessionStorage.removeItem(givenKey(eventId));
  } catch {
    // Private mode: the field is just empty after a reload
  }
}

export function CheckoutPage({ fullscreen = false }: { fullscreen?: boolean }) {
  const { eventId } = useParams<{ eventId: string }>();
  const { isLoading, can } = useEventAccess(eventId as Id<'events'>);
  if (isLoading) return <PageSkeleton />;
  if (!can('sale')) return <NoCashDesk eventId={eventId} />;
  return <CashDesk fullscreen={fullscreen} />;
}

/** The cash desk in full screen, for a tablet or laptop at the bazaar. */
export function FullscreenCheckoutPage() {
  return <CheckoutPage fullscreen />;
}

/**
 * Without the right to sell: no cash desk, but sales this device took offline before
 * still go out (and are refused with "helper.sale"), so they show here with a retry for
 * once the organizer allows selling again, instead of staying on the device unseen.
 */
function NoCashDesk({ eventId }: { eventId: string | undefined }) {
  const { t } = useTranslation('organizer');
  const { t: tErrors } = useTranslation('errors');
  const offline = useOfflineCheckout(eventId);
  return (
    <div className="page-wide space-y-6">
      {offline.pending > 0 && (
        <OfflineQueueRefused
          message={offline.refusedWith ?? tErrors('helper.sale')}
          pending={t('checkout.offline.pending', { count: offline.pending })}
          retry={offline.retry}
        />
      )}
      <div className="p-8 text-center">{tErrors('helper.sale')}</div>
    </div>
  );
}

/**
 * Cash desk with a cart: scan every item of a buyer, check the total, take the money,
 * sell everything in one go. Each line is a live query, so a sale at another desk or a
 * changed discount shows up right away. Without internet the app sells from its copy of
 * the items and books the sales later (lib/offlineCheckout.ts).
 */
function CashDesk({ fullscreen }: { fullscreen: boolean }) {
  const { t } = useTranslation('organizer');
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const fromProducts = location.state?.fromProducts;
  const showBack =
    typeof fromProducts === 'string' &&
    fromProducts.split('?')[0] === `/events/view/${eventId}/products`;
  const sellProducts = useMutation(api.purchases.sellProducts);
  const [choices, setChoices] = useState<Choices>({});
  const [cart, setCart] = useState<CartEntry[]>(() => (eventId ? loadCachedCart(eventId) : []));
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getCheckoutSoundEnabled());
  const [handScanner, setHandScanner] = useState(getHandScannerEnabled);
  const [mobile, setMobile] = useState(() => window.innerWidth < 1024);
  const [paying, setPaying] = useState(false);
  useEffect(() => {
    const resize = () => {
      setMobile(window.innerWidth < 1024);
      if (window.innerWidth >= 1024) setPaying(false);
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const [scannerSettings, setScannerSettings] = useState(false);
  const [cameraOn, setCameraOn] = useState<boolean>(() => getCheckoutCameraEnabled());
  const [resolved, setResolved] = useState<Record<string, ResolvedLine | undefined>>({});
  const [manualCode, setManualCode] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  // The receipt field stays folded away until the buyer asks for one
  const [emailOpen, setEmailOpen] = useState(false);
  // What the buyer handed over, only to work out the change; kept for a reload, like the cart
  const [given, setGiven] = useState(() => loadGiven(eventId));
  useEffect(() => saveGiven(eventId, given), [eventId, given]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lastSale, setLastSale] = useState<{
    count: number;
    total: number;
    /** Kept on the device, booked once online */
    queued: boolean;
    /** What went back to the buyer, if "Gegeben" was filled in */
    change: number | null;
    card: boolean;
    proofToken?: string;
  } | null>(null);
  // Product pages and seller IDs too, for a look at an item without internet
  const event = useQuery(api.events.getEvent, eventId ? { id: eventId as Id<'events'> } : 'skip');
  useOfflinePreparation(eventId, event, true);
  // Direct sale: the buyer paid the seller, the desk books it and takes the commission
  const directSale = !!event && resolveEventFeatures(event).directSale;
  const commissionPercent = event?.commission ?? 0;
  const offline = useOfflineCheckout(eventId, ({ booked, conflicts }) => {
    if (conflicts > 0) {
      toast.warning(t('offlineChanges.conflicts', { ns: 'common', count: conflicts }));
    } else {
      toast.success(t('offlineChanges.synced', { ns: 'common', count: booked }));
    }
  });
  // The cart and the sum it was ticked for: anything else needs a new look at the money
  const [paidFor, setPaidFor] = useState<string | null>(null);

  const lastScan = useRef<{ code: string; at: number } | null>(null);
  // A hand scanner types into this field, so it keeps the focus between buyers
  const codeInput = useRef<HTMLInputElement>(null);

  const activeEventIdRef = useRef(eventId);
  useEffect(() => {
    if (activeEventIdRef.current !== eventId) {
      activeEventIdRef.current = eventId;
      setLastSale(null);
      setChoices({});
      setBuyerEmail('');
      setEmailOpen(false);
      setPaying(false);
      setCart(eventId ? loadCachedCart(eventId) : []);
      setResolved({});
      return;
    }
    if (!eventId) return;
    if (cart.length > 0) {
      saveCachedCart(eventId, cart);
    } else {
      clearCachedCart(eventId);
    }
  }, [eventId, cart]);

  const cartRef = useRef(cart);
  cartRef.current = cart;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      setCheckoutSoundEnabled(next);
      return next;
    });
  };

  const toggleCamera = () => {
    setCheckoutCameraEnabled(!cameraOn);
    setCameraOn(!cameraOn);
  };

  const addCode = useCallback(
    (code: string) => {
      const now = Date.now();
      if (lastScan.current?.code === code && now - lastScan.current.at < REPEAT_SCAN_MS) return;
      lastScan.current = { code, at: now };

      const productId = productIdFromCode(code);
      if (!productId) {
        toast.error(t('checkout.notALabel'));
        return;
      }
      if (cartRef.current.some((entry) => entry.productId === productId)) {
        toast.info(t('checkout.alreadyInCart'));
        return;
      }
      setLastSale(null);
      if (soundEnabledRef.current) {
        playScanBeep();
      }
      setCart((current) => {
        if (current.some((entry) => entry.productId === productId)) {
          return current;
        }
        return [
          ...current,
          { productId: productId as Id<'products'>, choice: 'list', negotiatedInput: '' },
        ];
      });
    },
    [setCart, t]
  );

  // An item from the scanner while the desk is open; otherwise the stored cart has it
  const addProductId = (location.state as { addProductId?: string } | null)?.addProductId;
  useEffect(() => {
    if (addProductId && !cartRef.current.some((entry) => entry.productId === addProductId)) {
      addCode(addProductId);
    }
    // Once per way here, not again after the item left the cart
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  const updateEntry = (productId: Id<'products'>, change: Partial<CartEntry>) =>
    setCart((current) =>
      current.map((entry) => (entry.productId === productId ? { ...entry, ...change } : entry))
    );

  const removeEntry = (productId: Id<'products'>) => {
    setChoices((current) => ({ ...current, [productId]: undefined }));
    setCart((current) => current.filter((entry) => entry.productId !== productId));
    setResolved((current) => ({ ...current, [productId]: undefined }));
  };

  const clearCart = () => {
    setPaying(false);
    setChoices({});
    setBuyerEmail('');
    setEmailOpen(false);
    setCart([]);
    setResolved({});
    setGiven('');
    if (eventId) clearCachedCart(eventId);
  };

  // Lines report by value: an unchanged result must not cause another render
  const onResolved = useCallback(
    (productId: Id<'products'>, line: ResolvedLine | undefined) =>
      setResolved((current) =>
        JSON.stringify(current[productId]) === JSON.stringify(line)
          ? current
          : { ...current, [productId]: line }
      ),
    []
  );

  const lines = cart.map((entry) => resolved[entry.productId]);
  const allReady = cart.length > 0 && lines.every((line) => line?.ok);
  const total = lines.reduce((sum, line) => sum + (line?.ok ? line.price : 0), 0);
  const ready = lines.flatMap((line) => (line?.ok ? [line] : []));
  const policy = event?.features?.purchaseProofs;
  const categories = useQuery(
    api.categories.getAllCategories,
    policy?.mode === 'suggest' && policy.categories.length ? {} : 'skip'
  );
  const proofs = selectProofs(policy, ready, choices, categories);
  // Direct sale: the commission of each item, items of one seller share their fee cap
  const commissions = deskCommissions(ready, commissionPercent);
  const commissionOfLine = new Map(
    ready.map((line, index) => [line.productId, commissions[index]])
  );
  const taken = directSale
    ? commissions.reduce((sum, commission) => Math.round((sum + commission) * 100) / 100, 0)
    : deskTakes(
        ready.map((line) => line.price),
        false,
        commissionPercent
      );
  const emailValid = !buyerEmail.trim() || EMAIL_PATTERN.test(buyerEmail.trim());
  const [confirmOffline, setConfirmOffline] = useState(false);
  // In an ordinary browser tab nothing can be sold without the backend: the desk must not
  // take money it cannot book
  const connected = useConnected();
  const blocked = offline.disconnected && !offline.available;
  /**
   * A sale sent without an answer, e.g. the connection broke meanwhile: it may be booked.
   * Sent again with the same ID, so the backend answers for the first one.
   */
  const [unanswered, setUnanswered] = useState<{
    request: SellRequest;
    /** Kept, as the items show as sold meanwhile */
    change: number | null;
    tries: number;
  } | null>(null);
  // Card payments run over the organizer's terminal; the desk records how it was paid
  const cardPayments = !!event && resolveEventFeatures(event).cardPayments;
  const [chosenMethod, setChosenMethod] = useState<PaymentMethod>('cash');
  const paymentMethod: PaymentMethod = cardPayments ? chosenMethod : 'cash';
  const byCard = paymentMethod === 'card';
  // The same total can cost a different commission after a price change (#362).
  const saleKey = JSON.stringify([
    eventId,
    paymentMethod,
    taken,
    ready.map((line) => [line.productId, line.price]),
  ]);
  if (paidFor !== null && paidFor !== saleKey) setPaidFor(null);
  const moneyReceived = paidFor === saleKey;
  // In the app with a SumUp login the desk charges the card itself and books afterwards;
  // the confirmation of the terminal takes the place of the tick "received"
  const sumUp = useSumUp(cardPayments, eventId as Id<'events'> | undefined);
  // Without the SDK (in the browser, e.g. on a PC) a SumUp Solo takes the card, over
  // SumUp's cloud and the organizer's account
  const solo = useSumUpSolo(cardPayments && !sumUp.available, eventId as Id<'events'> | undefined);
  const viaSolo = byCard && !sumUp.available && solo.ready && !offline.offline;
  // Offline SumUp cannot charge; the desk records a card payment by hand as before
  const viaSumUp =
    (byCard && sumUp.available && sumUp.loggedIn === true && !offline.offline) || viaSolo;
  // At a direct sale the card pays only the commission
  const belowSumUpMinimum = viaSumUp && allReady && taken < SUMUP_MIN_AMOUNT;
  /** A card payment SumUp could not confirm; the cashier says whether it went through */
  const [unclear, setUnclear] = useState<{
    deskSaleId: string;
    ready: Extract<ResolvedLine, { ok: true }>[];
    total: number;
  } | null>(null);
  const [bookingUnclear, setBookingUnclear] = useState(false);

  // Wakes the reader with the first item, so the payment starts without waiting
  const { prepare: prepareSumUp } = sumUp;
  const hasItems = cart.length > 0;
  useEffect(() => {
    if (viaSumUp && hasItems) prepareSumUp();
  }, [viaSumUp, hasItems, prepareSumUp]);
  // What the buyer pays at this desk, and the change for what they handed over
  const due = directSale ? taken : total;
  const givenAmount = parseAmount(given);
  const givenInvalid = given.trim() !== '' && givenAmount === null;
  const change = givenAmount === null ? null : Math.round((givenAmount - due) * 100) / 100;
  // More change than the biggest note: rather a typo, e.g. a label scanned into this field
  const changeUnlikely = change !== null && allReady && change >= LARGEST_NOTE;
  const changeText =
    change === null || !allReady
      ? ''
      : change < 0
        ? t('checkout.missing', { amount: formatPrice(-change) })
        : t('checkout.change', { amount: formatPrice(change) });
  // Read out once the typing pauses, not at every key
  const [announcedChange, setAnnouncedChange] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setAnnouncedChange(changeText), 400);
    return () => clearTimeout(timer);
  }, [changeText]);
  // The step the desk is at: scan, take the money, complete. With SumUp the terminal
  // takes the money once the desk starts the payment, so that tap is the last step
  const canCollect = allReady && emailValid;
  const step = !canCollect ? 1 : moneyReceived || (viaSumUp && !belowSumUpMinimum) ? 3 : 2;

  const nextBuyer = () => {
    setUnanswered(null);
    setPaying(false);
    setChoices({});
    setBuyerEmail('');
    setEmailOpen(false);
    setCart([]);
    setResolved({});
    setGiven('');
    setChosenMethod('cash');
    if (eventId) clearCachedCart(eventId);
    if (handScanner) codeInput.current?.focus({ preventScroll: true });
  };

  /**
   * Keeps the sale on the device; the money is taken, so it is done for the buyer.
   * `sumUp`: charged with SumUp, with its transaction code if it gave one.
   */
  const queueSale = async (
    deskSaleId: string,
    ready: Extract<ResolvedLine, { ok: true }>[],
    sumUp?: { transactionCode?: string }
  ) => {
    const card = byCard || !!sumUp;
    // What this cart takes from each seller's fee cap, so the next offline cart starts
    // from the rest
    const feeCapSpent: Record<string, number> = {};
    if (directSale) {
      for (const line of ready) {
        const commission = commissionOfLine.get(line.productId);
        if (line.sellerId === undefined || line.feeCapLeft === undefined || !commission) continue;
        feeCapSpent[line.sellerId] =
          Math.round(((feeCapSpent[line.sellerId] ?? 0) + commission) * 100) / 100;
      }
    }
    await enqueueSale(
      eventId!,
      {
        deskSaleId,
        soldAt: Date.now(),
        buyerEmail: buyerEmail.trim() || undefined,
        proofs: proofs.length ? proofs : undefined,
        paymentMethod: card ? 'card' : undefined,
        cardTransactionCode: sumUp?.transactionCode,
        // The desk took the money this way; it is booked so even if the event changes
        directSale,
        items: ready.map((line) => ({
          eventProductId: line.request.eventProductId,
          productId: line.productId,
          title: line.title,
          paid: line.price,
          priceSource: line.source,
          offerId: line.request.offerId,
        })),
      },
      feeCapSpent,
      taken
    );
    if (proofs.length && !buyerEmail.trim()) toast.info(t('purchaseProof.pending'));
    setLastSale({
      count: ready.length,
      total: taken,
      queued: true,
      change: !card && change !== null && change >= 0 ? change : null,
      card,
    });
    nextBuyer();
  };

  const book = async (request: SellRequest, change: number | null) => {
    const result = await sellProducts(request);
    const card = request.paymentMethod === 'card';
    setLastSale({
      count: result.purchaseIds.length,
      // Older backends do not send what the desk took
      total: result.taken ?? result.total,
      queued: false,
      proofToken: result.proofToken,
      change: !card && change !== null && change >= 0 ? change : null,
      card,
    });
    if (request.buyerEmail) toast.success(t('checkout.receiptSent'));
    nextBuyer();
  };

  // Once the connection is back, ask for the sale without an answer
  const bookRef = useRef(book);
  bookRef.current = book;
  useEffect(() => {
    if (!unanswered || !connected) return;
    let stale = false;
    const timer = setTimeout(() => {
      bookRef.current(unanswered.request, unanswered.change).catch((error: unknown) => {
        if (stale) return;
        if (isNetworkError(error)) {
          setUnanswered({ ...unanswered, tries: unanswered.tries + 1 });
        } else {
          setUnanswered(null);
          toast.error(getUserFacingErrorMessage(error));
        }
      });
    }, RESEND_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [unanswered, connected]);

  const submit = async () => {
    const ready = lines.flatMap((line) => (line?.ok ? [line] : []));
    // The same ID for a retry, so a sale whose reply got lost is not booked twice
    const deskSaleId = crypto.randomUUID();
    const request: SellRequest = {
      items: ready.map((line) => line.request),
      buyerEmail: buyerEmail.trim() || undefined,
      proofs: proofs.length ? proofs : undefined,
      deskSaleId,
      // Left out for cash, which is what a backend from before card payments books
      paymentMethod: byCard ? 'card' : undefined,
    };
    setIsSubmitting(true);
    try {
      if (offline.offline) {
        await queueSale(deskSaleId, ready);
        return;
      }
      await book(request, change);
    } catch (error) {
      // No answer from the backend: in the app the sale goes into the queue. Other errors
      // show, the team must not take money for a sale that may be refused later
      if (offline.available && isNetworkError(error)) {
        try {
          await queueSale(deskSaleId, ready);
          return;
        } catch {
          // Not even stored on the device: the cart stays
        }
      } else if (isNetworkError(error)) {
        setUnanswered({ request, change, tries: 1 });
        return;
      }
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Books a cart SumUp has charged. The money is on the organizer's account, so the sale
   * must not get lost: whatever the backend refuses (an item sold at another desk in the
   * meantime) goes to the queue, which books the rest and leaves the refused items as
   * conflicts for the team, with SumUp's code for a refund.
   */
  const bookCardSale = async (
    deskSaleId: string,
    ready: Extract<ResolvedLine, { ok: true }>[],
    cardTransactionCode?: string
  ) => {
    try {
      const result = await sellProducts({
        items: ready.map((line) => line.request),
        buyerEmail: buyerEmail.trim() || undefined,
        proofs: proofs.length ? proofs : undefined,
        deskSaleId,
        paymentMethod: 'card',
        cardTransactionCode,
      });
      setLastSale({
        count: result.purchaseIds.length,
        total: result.taken ?? result.total,
        queued: false,
        proofToken: result.proofToken,
        change: null,
        card: true,
      });
      if (buyerEmail.trim()) toast.success(t('checkout.receiptSent'));
      nextBuyer();
    } catch (error) {
      try {
        await queueSale(deskSaleId, ready, { transactionCode: cardTransactionCode });
      } catch {
        // Not even on the device: the cashier has to note it, the card is charged
        toast.error(t('checkout.sumup.notSaved', { code: cardTransactionCode ?? deskSaleId }), {
          duration: Infinity,
        });
        return;
      }
      if (!isNetworkError(error)) {
        toast.warning(t('checkout.sumup.conflict', { error: getUserFacingErrorMessage(error) }), {
          duration: 15000,
        });
      }
    }
  };

  const failedPayment = (outcome: SumUpOutcome) => {
    const code = SUMUP_FAILURES.find((known) => known === outcome.code);
    toast.error(
      code
        ? t(`checkout.sumup.failed.${code}`)
        : outcome.message || t('checkout.sumup.failed.other')
    );
  };

  /** Charges the cart with SumUp, then books it. */
  const chargeWithSumUp = async () => {
    const ready = lines.flatMap((line) => (line?.ok ? [line] : []));
    // Also SumUp's foreign transaction ID: a payment can be found by its sale
    const deskSaleId = crypto.randomUUID();
    setIsSubmitting(true);
    try {
      const outcome = viaSolo
        ? await solo.charge({ total: taken, foreignTransactionId: deskSaleId })
        : await sumUp.charge({
            total: taken,
            foreignTransactionId: deskSaleId,
            title: event?.title,
          });
      if (outcome.status === 'successful') {
        await bookCardSale(deskSaleId, ready, outcome.transactionCode);
      } else if (outcome.status === 'unknown') {
        setUnclear({ deskSaleId, ready, total: taken });
      } else {
        failedPayment(outcome);
      }
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!eventId) return null;

  const methods = cardPayments && (
    <PaymentMethodToggle value={paymentMethod} onChange={setChosenMethod} disabled={isSubmitting} />
  );
  const payment = (
    <>
      <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 max-lg:pr-7">
        <StepHeading step={2} active={step === 2}>
          {t(mobile ? 'checkout.steps.pay' : 'checkout.steps.money')}
        </StepHeading>
        {!mobile && methods}
      </div>
      {directSale && (
        <div className="flex w-full items-baseline justify-between text-sm text-muted-foreground">
          <span>{t('checkout.direct.paidToSeller')}</span>
          <span className="ml-2 shrink-0 whitespace-nowrap tabular-nums">
            {formatPrice(total)} €
          </span>
        </div>
      )}
      <div className="flex w-full items-baseline justify-between">
        <span>
          {directSale
            ? ready.some(
                (line) =>
                  (line.commissionPercent !== undefined &&
                    line.commissionPercent !== commissionPercent) ||
                  leastCommissionApplies(line.price, commissionPercent, line.minCommission)
              )
              ? // Sellers of fee groups pay their own percentage, cheap items the least
                t('checkout.direct.sumMixed', { count: ready.length })
              : t('checkout.direct.sum', {
                  count: ready.length,
                  percent: commissionPercent,
                })
            : // Only what the sum holds: marked items are not part of it
              t('checkout.sum', { count: ready.length })}
        </span>
        <span className="shrink-0 whitespace-nowrap font-display text-2xl font-extrabold tabular-nums lg:text-4xl">
          {formatPrice(taken)} €
        </span>
      </div>
      {mobile && methods}
      {byCard ? (
        // Card: what the terminal is, instead of the change for cash
        <>
          {sumUp.available && (
            <SumUpPanel sumUp={sumUp} disabled={isSubmitting} eventId={eventId} />
          )}
          {solo.oauth && !offline.offline && (
            <SumUpSoloPanel solo={solo} disabled={isSubmitting} eventId={eventId} />
          )}
          {!viaSumUp && (
            <p className="flex w-full items-center gap-2 text-sm text-muted-foreground">
              <CreditCard className="h-4 w-4 shrink-0" aria-hidden="true" />
              {t('checkout.cardHint', { amount: formatPrice(taken) })}
            </p>
          )}
        </>
      ) : (
        <div className="flex w-full flex-wrap items-center gap-2 sm:gap-3">
          <Label htmlFor="checkout-given" className="min-w-0 text-sm text-muted-foreground">
            {t('checkout.given')}
          </Label>
          <div className="relative shrink-0">
            <Input
              id="checkout-given"
              inputMode="decimal"
              autoComplete="off"
              className="h-10 w-24 pr-7 text-right tabular-nums sm:w-28"
              value={given}
              onChange={(e) => setGiven(e.target.value)}
              aria-invalid={givenInvalid || undefined}
              aria-describedby={givenInvalid ? 'checkout-given-hint' : undefined}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
            >
              €
            </span>
          </div>
          {givenInvalid && (
            <span id="checkout-given-hint" className="ml-auto text-sm text-destructive">
              {t('checkout.givenInvalid')}
            </span>
          )}
          {/* Read out as it changes: the change is what the helper hands back */}
          <span className="ml-auto shrink-0 empty:hidden">
            {change !== null && allReady && (
              <span
                aria-hidden="true"
                data-testid="checkout-change"
                className={cn(
                  'block whitespace-nowrap rounded-lg px-2.5 py-1.5 font-display text-base font-extrabold tabular-nums sm:px-3 sm:text-lg',
                  change < 0
                    ? 'bg-danger-soft text-danger-soft-foreground'
                    : 'bg-tag-soft text-tag-soft-foreground'
                )}
              >
                {changeText}
              </span>
            )}
          </span>
          <span aria-live="polite" className="sr-only">
            {announcedChange}
          </span>
        </div>
      )}
      {mobile && !byCard && (
        <div className="flex w-full flex-wrap gap-1">
          {[5, 10, 20, 50].map((amount) => (
            <Button
              key={amount}
              variant="outline"
              className="flex-1 px-2"
              onClick={() => setGiven(String(amount))}
            >
              {amount} €
            </Button>
          ))}
          <Button
            variant="soft"
            className="flex-1 px-2"
            onClick={() =>
              setGiven(
                due.toLocaleString(dateLocale(), {
                  useGrouping: false,
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })
              )
            }
          >
            {t('checkout.exact')}
          </Button>
        </div>
      )}
      {/* A sale is only one tap away otherwise; a changed cart or way to pay asks
          again. SumUp confirms the payment itself, before the sale is booked */}
      {!viaSumUp && (
        <Label
          htmlFor="checkout-money-received"
          className={cn(
            'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-lg border bg-card px-3 py-2 text-base font-semibold',
            moneyReceived && 'border-success bg-success-soft text-success-soft-foreground'
          )}
        >
          <Checkbox
            id="checkout-money-received"
            checked={moneyReceived}
            disabled={!allReady || blocked || !!unanswered || isSubmitting}
            onCheckedChange={(checked) => setPaidFor(checked ? saleKey : null)}
            className="size-5"
          />
          {byCard
            ? t('checkout.receivedCard', { total: formatPrice(taken) })
            : directSale
              ? t('checkout.direct.received', { total: formatPrice(taken) })
              : t('checkout.received', { total: formatPrice(total) })}
        </Label>
      )}
      {belowSumUpMinimum && (
        <p className="flex items-center gap-2 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {t('checkout.sumup.minimum', { min: formatPrice(SUMUP_MIN_AMOUNT) })}
        </p>
      )}
      <div className="flex w-full gap-2">
        {viaSumUp ? (
          <Button
            loading={isSubmitting}
            aria-current={step === 3 ? 'step' : undefined}
            size="lg"
            className="h-auto min-h-12 min-w-0 flex-1 whitespace-normal text-base"
            disabled={
              !allReady ||
              !emailValid ||
              blocked ||
              belowSumUpMinimum ||
              isSubmitting ||
              sumUp.busy ||
              solo.busy
            }
            onClick={() => void chargeWithSumUp()}
          >
            {!isSubmitting && <StepNumber step={3} active={step === 3} onPrimary />}
            {isSubmitting ? t('checkout.sumup.charging') : t('checkout.sumup.charge')}
          </Button>
        ) : (
          <Button
            loading={isSubmitting || !!unanswered}
            aria-current={step === 3 ? 'step' : undefined}
            size="lg"
            className="h-auto min-h-12 min-w-0 flex-1 whitespace-normal text-base"
            disabled={
              !allReady || !emailValid || !moneyReceived || blocked || !!unanswered || isSubmitting
            }
            onClick={() =>
              offline.offline && proofs.length && !buyerEmail.trim()
                ? setConfirmOffline(true)
                : void submit()
            }
          >
            {!isSubmitting && !unanswered && <StepNumber step={3} active={step === 3} onPrimary />}
            {isSubmitting || unanswered ? t('checkout.selling') : t('checkout.complete')}
          </Button>
        )}
        {!mobile && (
          <Button
            size="lg"
            variant="outline"
            onClick={clearCart}
            disabled={isSubmitting || !!unanswered}
          >
            {t('checkout.clear')}
          </Button>
        )}
      </div>
      {unanswered ? (
        <Notice variant="warning" className="w-full" title={t('checkout.unanswered.title')}>
          {t('checkout.unanswered.text')}
        </Notice>
      ) : (
        blocked && (
          <p className="flex items-center gap-2 text-sm text-destructive">
            <WifiOff className="h-4 w-4 shrink-0" />
            {t('checkout.offline.browserTitle')}
          </p>
        )
      )}
      {/* The tick stays by hand (#251); a contradiction only gets a word */}
      {!byCard && moneyReceived && change !== null && change < 0 && (
        <p className="flex items-center gap-2 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {t('checkout.missingButReceived', { amount: formatPrice(-change) })}
        </p>
      )}
      {!byCard && changeUnlikely && (
        <p className="flex items-center gap-2 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {t('checkout.changeUnlikely')}
        </p>
      )}
      {!unanswered && !allReady && lines.some((line) => line && !line.ok) && (
        <p className="flex items-center gap-2 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4" />
          {t('checkout.removeMarked')}
        </p>
      )}
    </>
  );

  const desk = (
    <>
      <ConfirmDialog
        open={confirmOffline}
        onOpenChange={setConfirmOffline}
        title={t('purchaseProof.noEmail')}
        description={t('purchaseProof.offline')}
        confirmLabel={t('checkout.complete')}
        disabled={!canCollect || !moneyReceived || blocked || isSubmitting}
        onConfirm={() => void submit()}
      />
      <OfflineCheckoutBanner {...offline} eventId={eventId} />
      {offline.refusedWith && offline.pending > 0 && (
        <OfflineQueueRefused
          message={offline.refusedWith}
          pending={t('checkout.offline.pending', { count: offline.pending })}
          retry={offline.retry}
        />
      )}

      {/* grid-cols-1: an implicit column would grow with the widest line on a phone */}
      <div
        className={cn(
          'grid grid-cols-1 gap-3 lg:gap-6',
          fullscreen
            ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]'
            : 'lg:grid-cols-[minmax(0,320px)_1fr]'
        )}
      >
        <section className="min-w-0 space-y-1 self-start rounded-2xl border bg-card p-2 shadow-sm lg:space-y-3 lg:p-4">
          <div className="flex items-center justify-between gap-2">
            <StepHeading step={1} active={step === 1}>
              {t('checkout.steps.scan')}
            </StepHeading>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={toggleSound}
                title={soundEnabled ? t('checkout.soundOff') : t('checkout.soundOn')}
                aria-label={soundEnabled ? t('checkout.soundOff') : t('checkout.soundOn')}
              >
                {soundEnabled ? (
                  <Volume2 className="size-4 text-primary" />
                ) : (
                  <VolumeX className="size-4 text-muted-foreground" />
                )}
              </Button>
              <Button
                type="button"
                size="icon"
                variant={scannerSettings || handScanner ? 'soft' : 'ghost'}
                aria-expanded={scannerSettings}
                aria-controls="scanner-settings"
                aria-label={t('checkout.scannerSettings')}
                title={t('checkout.scannerSettings')}
                onClick={() => {
                  setScannerSettings(!scannerSettings);
                  if (scannerSettings && handScanner)
                    codeInput.current?.focus({ preventScroll: true });
                }}
              >
                <SlidersHorizontal className="size-4" />
              </Button>
            </div>
          </div>
          {scannerSettings && (
            <div
              id="scanner-settings"
              className="flex items-start gap-3 rounded-xl bg-muted/60 p-3"
            >
              <LabelWithInfo
                className="flex-1"
                htmlFor="hand-scanner"
                info={t('checkout.handScannerHint')}
              >
                {t('checkout.handScanner')}
              </LabelWithInfo>
              <Switch
                id="hand-scanner"
                checked={handScanner}
                onCheckedChange={(value) => {
                  const enabled = value === true;
                  setHandScanner(enabled);
                  setHandScannerEnabled(enabled);
                  if (enabled) codeInput.current?.focus({ preventScroll: true });
                }}
              />
            </div>
          )}
          <div className="flex gap-2 lg:block lg:space-y-3">
            {fullscreen && !mobile && !cameraOn ? (
              // Full screen: the scanner is the big thing on the left, one tap turns it on
              <button
                type="button"
                aria-pressed={false}
                onClick={toggleCamera}
                className="flex aspect-[2/1] w-full flex-col sm:aspect-[4/3] items-center justify-center gap-3 rounded-xl border-2 border-dashed border-input bg-muted/40 text-muted-foreground transition-colors hover:border-primary hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
              >
                <Camera className="size-10" />
                <span className="font-semibold">{t('checkout.cameraOn')}</span>
              </button>
            ) : (
              <Button
                type="button"
                variant={cameraOn ? 'outline' : 'soft'}
                className="w-full gap-2 max-lg:size-10 max-lg:px-0"
                aria-label={cameraOn ? t('checkout.cameraOff') : t('checkout.cameraOn')}
                aria-pressed={cameraOn}
                onClick={toggleCamera}
              >
                {cameraOn ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                {!mobile && (cameraOn ? t('checkout.cameraOff') : t('checkout.cameraOn'))}
              </Button>
            )}

            <form
              className="flex min-w-0 flex-1 gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                lastScan.current = null;
                addCode(manualCode);
                setManualCode('');
                if (handScanner) codeInput.current?.focus({ preventScroll: true });
                else codeInput.current?.blur();
              }}
            >
              <Input
                ref={codeInput}
                autoFocus={handScanner}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="go"
                className="h-10 rounded-xl"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={t('checkout.codePlaceholder')}
                aria-label={t('checkout.code')}
              />
              <Button
                type="submit"
                variant={manualCode.trim() ? 'default' : 'secondary'}
                size="icon"
                className="size-10 rounded-xl"
                disabled={!manualCode.trim()}
                aria-label={t('checkout.add')}
              >
                <ArrowRight className="size-5" />
              </Button>
            </form>
          </div>
          {cameraOn && !paying && (
            <QRCodeScanner onScanSuccess={addCode} compact={cart.length > 0} />
          )}
        </section>

        {/* A column of flex items: on phones the receipt button moves above the sum bar */}
        <section className="flex min-w-0 flex-col gap-2 lg:gap-4">
          {eventId && cart.length === 0 && !!offline.proofHistory?.length && (
            <SyncedProofs key={eventId} eventId={eventId} sales={offline.proofHistory} />
          )}
          {lastSale && cart.length === 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-success/30 bg-success-soft p-4 text-success-soft-foreground">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <p className="min-w-0 flex-1 basis-48">
                <Trans
                  i18nKey={
                    directSale
                      ? lastSale.queued
                        ? 'checkout.offline.queuedDirect'
                        : 'checkout.soldDirect'
                      : lastSale.queued
                        ? 'checkout.offline.queued'
                        : 'checkout.sold'
                  }
                  ns="organizer"
                  count={lastSale.count}
                  values={{ total: formatPrice(lastSale.total) }}
                  components={{ b: <b /> }}
                />
                {lastSale.card && <> {t('checkout.paidByCard')}</>}
                {/* The change stays in sight after the tap: the helper may still count it out */}
                {lastSale.change !== null && lastSale.change > 0 && (
                  <span className="ml-1 font-semibold">
                    {t('checkout.changeGiven', { amount: formatPrice(lastSale.change) })}
                  </span>
                )}
              </p>
              {lastSale.proofToken && <ProofAccess token={lastSale.proofToken} />}
            </div>
          )}

          {cart.length === 0 ? (
            // Wide screens: the cart keeps its place at full height, waiting for the first item
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed bg-card/50 p-10 text-center text-muted-foreground lg:min-h-[calc(100svh-16rem)]">
              <span className="flex size-16 items-center justify-center rounded-full bg-muted">
                <ShoppingCart className="h-8 w-8" />
              </span>
              <p>{t('checkout.empty')}</p>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <h2 className="flex flex-1 items-center gap-2 text-base font-bold">
                  <ShoppingCart className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  {t('checkout.steps.cart')}
                  <span className="ml-auto font-sans text-sm font-normal text-muted-foreground">
                    {t('checkout.items', { count: cart.length })}
                  </span>
                </h2>
                {mobile && (
                  <Button variant="ghost" size="sm" onClick={clearCart} disabled={isSubmitting}>
                    {t('checkout.clear')}
                  </Button>
                )}
              </div>
              <ul className="divide-y rounded-xl border bg-card">
                {cart.map((entry) => (
                  <CartLine
                    key={entry.productId}
                    eventId={eventId as Id<'events'>}
                    entry={entry}
                    offline={offline.offline}
                    blocked={blocked}
                    snapshot={offline.snapshot}
                    directSale={directSale}
                    commissionPercent={commissionPercent}
                    commission={commissionOfLine.get(entry.productId)}
                    onChange={(change) => updateEntry(entry.productId, change)}
                    onRemove={() => removeEntry(entry.productId)}
                    onResolved={onResolved}
                  />
                ))}
              </ul>
            </>
          )}

          {cart.length > 0 && (
            <>
              {mobile ? (
                <StickyActionBar className="order-last gap-2">
                  <div className="min-w-fit flex-1">
                    <div className="text-sm text-muted-foreground">
                      {directSale
                        ? t('checkout.collectCommission')
                        : t('checkout.items', { count: ready.length })}
                    </div>
                    <strong className="whitespace-nowrap font-display text-xl tabular-nums">
                      {formatPrice(taken)} €
                    </strong>
                  </div>
                  <Sheet
                    open={paying}
                    onOpenChange={(open) => {
                      if (!isSubmitting) setPaying(open);
                    }}
                  >
                    <SheetTrigger asChild>
                      <Button
                        size="lg"
                        className="h-12 gap-2.5 px-4"
                        disabled={!canCollect || blocked || isSubmitting}
                        aria-current={canCollect && !paying ? 'step' : undefined}
                      >
                        <StepNumber step={2} active={canCollect} onPrimary />
                        {t('checkout.collect')}
                      </Button>
                    </SheetTrigger>
                    <SheetContent
                      side="bottom"
                      aria-describedby={undefined}
                      onOpenAutoFocus={(e) => {
                        e.preventDefault();
                        if (e.target instanceof HTMLElement) e.target.focus();
                      }}
                      className="max-h-[90dvh] overflow-y-auto rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
                    >
                      <SheetTitle className="sr-only">{t('checkout.steps.pay')}</SheetTitle>
                      <div className="flex flex-wrap items-center gap-3">{payment}</div>
                    </SheetContent>
                  </Sheet>
                  {blocked ? (
                    <p className="w-full text-sm text-destructive">
                      {t('checkout.offline.browserTitle')}
                    </p>
                  ) : (
                    !allReady &&
                    lines.some((line) => line && !line.ok) && (
                      <p className="w-full text-sm text-destructive">
                        {t('checkout.removeMarked')}
                      </p>
                    )
                  )}
                </StickyActionBar>
              ) : (
                <StickyActionBar className="lg:bottom-4 lg:mx-0 lg:gap-3 lg:rounded-xl lg:border lg:bg-card lg:p-4 lg:shadow-lg lg:backdrop-blur-none">
                  {payment}
                </StickyActionBar>
              )}
              {policy && policy.mode !== 'off' && (
                <ProofPicker
                  selected={proofs}
                  policy={policy}
                  lines={ready}
                  choices={choices}
                  onChange={setChoices}
                  offline={offline.offline}
                  disabled={isSubmitting}
                />
              )}
              {emailOpen || buyerEmail || proofs.length ? (
                <div className="space-y-1 rounded-xl border bg-card p-4">
                  <Label htmlFor="checkout-email">{t('checkout.email')}</Label>
                  <Input
                    id="checkout-email"
                    type="email"
                    autoFocus={emailOpen}
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    placeholder={t('checkout.emailPlaceholder')}
                  />
                  {!emailValid && (
                    <p className="text-xs text-destructive">{t('checkout.emailInvalid')}</p>
                  )}
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="gap-2"
                  onClick={() => setEmailOpen(true)}
                >
                  <Mail className="h-4 w-4" /> {t('checkout.addEmail')}
                </Button>
              )}
            </>
          )}
        </section>
      </div>
      <SumUpUnclearDialog
        open={unclear !== null}
        total={unclear?.total ?? 0}
        booking={bookingUnclear}
        onNotPaid={() => setUnclear(null)}
        onPaid={() => {
          if (!unclear) return;
          setBookingUnclear(true);
          void bookCardSale(unclear.deskSaleId, unclear.ready).finally(() => {
            setBookingUnclear(false);
            setUnclear(null);
          });
        }}
      />
    </>
  );

  if (fullscreen) {
    return (
      <div className="flex min-h-svh flex-col">
        <DeskBar
          eventTitle={event?.title}
          offline={offline.disconnected}
          onLeave={() => navigate(`/events/view/${eventId}/checkout`)}
        />
        <div className="mx-auto w-full max-w-[96rem] flex-1 space-y-6 p-4 lg:p-6">{desk}</div>
      </div>
    );
  }
  return (
    <div className="page-wide space-y-2 lg:space-y-6">
      <PageHeader
        className="flex-row items-center justify-between"
        title={
          <span className="flex items-center gap-2">
            {showBack && (
              <Button asChild size="icon" variant="ghost">
                <Link
                  to={fromProducts}
                  replace
                  aria-label={t('offlineChanges.back', { ns: 'common' })}
                >
                  <ArrowLeft className="h-5 w-5" />
                </Link>
              </Button>
            )}
            {t('checkout.title')}
            {mobile && !offline.disconnected && (
              <span className="flex items-center gap-1.5 text-sm font-normal text-muted-foreground">
                <span className="size-2 rounded-full bg-success" />
                {t('checkout.online')}
              </span>
            )}
          </span>
        }
        actions={
          <Button
            asChild
            variant="outline"
            className="max-sm:size-10 max-sm:px-0"
            aria-label={t('checkout.fullscreen')}
          >
            <Link to={`/events/view/${eventId}/checkout/fullscreen`}>
              <Maximize2 className="h-4 w-4" />
              <span className="max-sm:hidden">{t('checkout.fullscreen')}</span>
            </Link>
          </Button>
        }
      />
      {desk}
    </div>
  );
}

/**
 * The bar of the full-screen desk: which bazaar, whether the desk is online, and the
 * way back. Dark petrol in both themes, so the desk reads as its own place.
 */
function DeskBar({
  eventTitle,
  offline,
  onLeave,
}: {
  eventTitle: string | undefined;
  offline: boolean;
  onLeave: () => void;
}) {
  const { t } = useTranslation('organizer');
  return (
    <header className="flex items-center gap-3 bg-primary-shade dark:bg-brand-panel px-4 py-2.5 text-white sm:gap-4 sm:px-6">
      <BrandMark onDark className="h-7 w-7" />
      <p className="min-w-0 flex-1 truncate text-sm">
        <span className="font-bold">{t('checkout.title')}</span>
        {eventTitle && <span className="text-white/75"> · {eventTitle}</span>}
      </p>
      <span className="flex shrink-0 items-center gap-2 text-sm text-white/85">
        <span
          aria-hidden="true"
          className={cn('size-2 rounded-full', offline ? 'bg-on-dark-warn' : 'bg-on-dark-ok')}
        />
        {offline ? t('checkout.offlineShort') : t('checkout.online')}
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={onLeave}
        className="shrink-0 border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white dark:bg-white/10"
      >
        <Minimize2 className="h-4 w-4" />
        <span className="max-sm:sr-only">{t('checkout.leave')}</span>
      </Button>
    </header>
  );
}

/** The commission of a direct-sale line; below its full amount the seller's fee cap is reached. */
function DirectCommission({
  full,
  taken = full,
  least,
}: {
  full: number;
  taken?: number;
  /** The least commission per item, not the percentage (#362) */
  least: boolean;
}) {
  const { t } = useTranslation('organizer');
  const capped = taken < full;
  return (
    <span
      className={cn(
        // On a phone it wraps, so it leaves the title its room
        'max-w-28 text-right text-xs tabular-nums sm:max-w-none sm:whitespace-nowrap',
        capped ? 'text-success-soft-foreground' : 'text-muted-foreground'
      )}
      data-testid="checkout-commission"
    >
      {least && !capped ? (
        <span className="inline-flex items-center gap-1">
          <span className="lg:hidden">
            {t('checkout.direct.leastShort', { amount: formatPrice(taken) })}
          </span>
          <span className="max-lg:hidden">
            {t('checkout.direct.commissionLeast', { amount: formatPrice(taken) })}
          </span>
          <InfoTip label={t('checkout.direct.commissionLeast', { amount: formatPrice(taken) })}>
            {t('checkout.direct.leastHint')}
          </InfoTip>
        </span>
      ) : capped && taken === 0 ? (
        t('checkout.direct.capReached')
      ) : (
        t(capped ? 'checkout.direct.commissionCapped' : 'checkout.direct.commission', {
          amount: formatPrice(taken),
        })
      )}
    </span>
  );
}

/** One scanned item: live data (offline: the copy on the device), price choice and its problems. */
function CartLine({
  eventId,
  entry,
  offline,
  blocked,
  snapshot,
  directSale,
  commissionPercent,
  commission,
  onChange,
  onRemove,
  onResolved,
}: {
  eventId: Id<'events'>;
  entry: CartEntry;
  offline: boolean;
  /** No connection and no copy: a new item cannot be looked up yet */
  blocked: boolean;
  snapshot: CheckoutSnapshot | null;
  /** The buyer paid the seller: the desk enters the agreed price, takes the commission */
  directSale: boolean;
  commissionPercent: number;
  /** What the desk takes for it at a direct sale, after the seller's fee cap */
  commission?: number;
  onChange: (change: Partial<CartEntry>) => void;
  onRemove: () => void;
  onResolved: (productId: Id<'products'>, line: ResolvedLine | undefined) => void;
}) {
  const { t } = useTranslation('organizer');
  const liveItem = useQuery(
    api.purchases.getCheckoutItem,
    offline ? 'skip' : { eventId, productId: entry.productId }
  );
  const liveOffers = useQuery(
    api.offers.getAcceptedOffersForEventProduct,
    !offline && liveItem ? { eventProductId: liveItem.eventProductId } : 'skip'
  );
  const offlineItem = offline ? lookupOffline(snapshot, entry.productId) : undefined;
  const item = offline ? offlineItem : liveItem;
  const offers = offline ? offlineItem?.offers : liveOffers;

  const negotiated = Number(entry.negotiatedInput.replace(',', '.'));
  const line = useMemo<ResolvedLine | undefined>(() => {
    if (offline && !snapshot) return { ok: false, problem: t('checkout.problem.noOfflineCopy') };
    if (item === undefined) return undefined;
    if (item === null) return { ok: false, problem: t('checkout.problem.otherEvent') };
    if (item.sellerPaidOut) return { ok: false, problem: t('checkout.problem.sellerPaid') };
    if (item.status === 'sold') return { ok: false, problem: t('checkout.problem.sold') };
    if (item.status !== 'available') {
      return { ok: false, problem: t('checkout.problem.notAccepted') };
    }
    const request = { eventProductId: item.eventProductId };
    const sale = {
      title: item.title,
      productId: entry.productId,
      sellerId: item.sellerId,
      feeCapLeft: item.feeCapLeft,
      commissionPercent: item.commissionPercent,
      minCommission: item.minCommission,
      categoryId: item.categoryId,
    };
    if (entry.choice === 'negotiated') {
      // At a direct sale any price up to the label counts, seller and buyer agreed on it
      const min = directSale ? 0.01 : item.minimumPrice;
      if (min === undefined) return { ok: false, problem: t('checkout.problem.noNegotiation') };
      if (!Number.isFinite(negotiated) || negotiated < min || negotiated > item.listPrice) {
        return {
          ok: false,
          problem: t('checkout.problem.priceRange', {
            min: formatPrice(min),
            max: formatPrice(item.listPrice),
          }),
        };
      }
      const price = Math.round(negotiated * 100) / 100;
      return {
        ok: true,
        price,
        ...sale,
        source: 'negotiated',
        request: { ...request, negotiatedPrice: price },
      };
    }
    if (entry.choice !== 'list') {
      const offer = offers?.find((candidate) => candidate._id === entry.choice);
      if (!offer) return { ok: false, problem: t('checkout.problem.offerGone') };
      return {
        ok: true,
        price: Math.min(offer.amount, item.listPrice),
        ...sale,
        source: 'offer',
        request: { ...request, offerId: offer._id },
      };
    }
    return { ok: true, price: item.listPrice, ...sale, source: 'list', request };
  }, [item, offers, entry.choice, entry.productId, negotiated, offline, snapshot, directSale, t]);

  useEffect(() => onResolved(entry.productId, line), [entry.productId, line, onResolved]);

  const [expanded, setExpanded] = useState(false);
  const hasOptions =
    !!item && (directSale || (offers?.length ?? 0) > 0 || item.minimumPrice !== undefined);

  return (
    <li className="flex gap-2 p-2 lg:gap-3 lg:p-3" data-testid="checkout-line">
      <Link
        to={`/products/view/${entry.productId}`}
        className="size-10 lg:size-14 shrink-0 overflow-hidden rounded-md bg-muted transition-opacity hover:opacity-80"
        aria-label={item ? item.title : t('checkout.details')}
      >
        {item && (
          <ImageWithFallback
            storageId={item.image ?? undefined}
            alt=""
            className="h-full w-full object-cover"
          />
        )}
      </Link>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-2 max-[360px]:flex-wrap">
          <div className="min-w-0">
            {item === undefined && blocked ? (
              <p className="text-sm text-muted-foreground">{t('checkout.offline.itemWaits')}</p>
            ) : item === undefined ? (
              <Skeleton className="my-0.5 h-5 w-40 max-w-full" />
            ) : (
              <p className="line-clamp-2 break-words font-medium">
                <Link
                  to={`/products/view/${entry.productId}`}
                  className="text-foreground hover:underline"
                >
                  {item ? item.title : t('checkout.unknown')}
                </Link>
              </p>
            )}
            {item && item.attributes.length > 0 && (
              <>
                <ul className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  {item.attributes.map((attribute, index) => (
                    <li
                      key={attribute.label}
                      className={cn(
                        '[overflow-wrap:anywhere]',
                        index > 0 && !expanded && 'max-lg:hidden'
                      )}
                    >
                      {categoryFieldText(attribute, 'label') ?? attribute.label}: {attribute.value}
                    </li>
                  ))}
                </ul>
                {item.attributes.length > 1 && (
                  <button
                    type="button"
                    aria-expanded={expanded}
                    className="min-h-7 text-xs font-medium text-primary lg:hidden"
                    onClick={() => setExpanded(!expanded)}
                  >
                    {expanded
                      ? t('checkout.less')
                      : t('checkout.more', { count: item.attributes.length - 1 })}
                  </button>
                )}
              </>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {line?.ok && (
              <span className="flex flex-col items-end">
                <span className="whitespace-nowrap font-semibold tabular-nums">
                  {formatPrice(line.price)} €
                </span>
                {directSale && (
                  <DirectCommission
                    full={commissionOf(
                      line.price,
                      line.commissionPercent ?? commissionPercent,
                      line.minCommission
                    )}
                    least={leastCommissionApplies(
                      line.price,
                      line.commissionPercent ?? commissionPercent,
                      line.minCommission
                    )}
                    taken={commission}
                  />
                )}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={onRemove}
              aria-label={t('checkout.remove')}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {item?.internalNote && (
          <p className="flex items-start gap-1 text-sm text-warning-soft-foreground">
            <StickyNote className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{item.internalNote}</span>
          </p>
        )}

        {item?.discountPercent ? (
          // The discount as a yellow tag, as on the product page and the cards
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="line-through tabular-nums">{formatItemPrice(item.price)}</span>
            <span className="rounded-md bg-tag px-1.5 py-0.5 font-bold text-tag-foreground">
              −{item.discountPercent} %
            </span>
          </p>
        ) : null}

        {hasOptions && item && (
          <div
            className={cn(
              'flex flex-wrap items-center gap-2 text-sm',
              directSale &&
                entry.choice === 'negotiated' &&
                'max-[380px]:-ml-12 max-[380px]:flex-nowrap'
            )}
          >
            <select
              className="min-w-0 max-w-full rounded-md border bg-background px-2 py-1 max-lg:min-h-10"
              value={entry.choice}
              aria-label={t('checkout.price')}
              onChange={(e) => onChange({ choice: e.target.value as PriceChoice })}
            >
              <option value="list">
                {t('checkout.labelPrice', { price: formatPrice(item.listPrice) })}
              </option>
              {offers?.map((offer) => (
                <option key={offer._id} value={offer._id}>
                  {t('checkout.offer', {
                    name: offer.buyerName,
                    price: formatPrice(Math.min(offer.amount, item.listPrice)),
                  })}
                </option>
              ))}
              {directSale ? (
                <option value="negotiated">{t('checkout.direct.agreed')}</option>
              ) : (
                item.minimumPrice !== undefined && (
                  <option value="negotiated">
                    {t('checkout.negotiated', { min: formatPrice(item.minimumPrice) })}
                  </option>
                )
              )}
            </select>
            {entry.choice === 'negotiated' && (
              <Input
                className="h-10 w-24 shrink-0 max-[380px]:w-20 lg:h-8 lg:w-28"
                inputMode="decimal"
                value={entry.negotiatedInput}
                onChange={(e) => onChange({ negotiatedInput: e.target.value })}
                aria-label={
                  directSale ? t('checkout.direct.agreedPrice') : t('checkout.negotiatedPrice')
                }
                placeholder={t('checkout.price')}
              />
            )}
          </div>
        )}

        {line && !line.ok && (
          <p className="flex items-center gap-1 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {line.problem}
          </p>
        )}
      </div>
    </li>
  );
}
