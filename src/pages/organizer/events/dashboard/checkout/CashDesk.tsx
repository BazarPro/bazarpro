import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CameraOff,
  CheckCircle2,
  CreditCard,
  Mail,
  ShoppingCart,
  SlidersHorizontal,
  Undo2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import {
  PaymentMethodToggle,
  StepHeading,
  StepNumber,
} from '../../../../../components/events/CheckoutControls';
import { Badge } from '../../../../../components/ui/badge';
import { Button } from '../../../../../components/ui/button';
import { Checkbox } from '../../../../../components/ui/checkbox';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { LabelWithInfo } from '../../../../../components/ui/info-tip';
import { Input } from '../../../../../components/ui/input';
import { Label } from '../../../../../components/ui/label';
import { Notice } from '../../../../../components/ui/notice';
import { QRCodeScanner } from '../../../../../components/ui/QRCodeScanner';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '../../../../../components/ui/sheet';
import { StickyActionBar } from '../../../../../components/ui/sticky-action-bar';
import { Switch } from '../../../../../components/ui/switch';
import { dateLocale } from '../../../../../i18n/format';
import { api } from '../../../../../lib/api/functions';
import { useQuery } from '../../../../../lib/api/react';
import type { Id, PaymentMethod } from '../../../../../lib/api/types';
import {
  deskCommissions,
  deskTakes,
  getCheckoutCameraEnabled,
  getCheckoutSoundEnabled,
  getHandScannerEnabled,
  playErrorTone,
  playScanBeep,
  setCheckoutCameraEnabled,
  setCheckoutSoundEnabled,
  setHandScannerEnabled,
  type CartEntry,
} from '../../../../../lib/checkout';
import { parseAmount } from '../../../../../lib/amountText';
import { getUserFacingErrorMessage } from '../../../../../lib/errors';
import { isNetworkError } from '../../../../../lib/offlineMode';
import { quickAmounts } from '../../../../../lib/quickAmounts';
import { cn, formatPrice } from '../../../../../lib/utils';
import { SUMUP_MIN_AMOUNT, type SumUpOutcome } from '../../../../../native/sumup';
import { leastCommissionApplies } from '../../../../../shared/commission';
import { EMAIL_PATTERN } from '../../../../../shared/constants';
import { resolveEventFeatures } from '../../../../../shared/eventFeatures';
import { RegisterBar } from '../../../../../components/registers/RegisterBar';
import { DeskConflicts } from '../components/DeskConflicts';
import { OfflineCheckoutBanner } from '../components/OfflineCheckoutBanner';
import { OfflineQueueRefused } from '../components/OfflineQueueRefused';
import { ProofAccess, ProofPicker, SyncedProofs } from '../components/ProofPicker';
import { selectProofs, type Choices } from '../components/proofSelection';
import { SumUpPanel, SumUpUnclearDialog } from '../components/SumUpPanel';
import { SumUpSoloPanel } from '../components/SumUpSoloPanel';
import { CartLine } from './CartLine';
import { CalledUp, CallUpReservation } from './CallUpReservation';
import { DeskTimes } from './DeskTimes';
import type { Desk, DeskReservation, ReadyLine, ResolvedLine, SellRequest, SoldCart } from './desk';

/** The same code stays in front of the camera for a moment: ignore repeats meanwhile. */
const REPEAT_SCAN_MS = 2500;

/** The sticky header of the app (ResponsiveSidebar); a line above it is out of sight */
const HEADER_PX = 69;

/** Below this width the payment is a sheet and the sum a bar at the bottom */
const isPhoneDesk = () => window.innerWidth < 1024;

/** Between two tries to book a sale the backend did not answer for */
const RESEND_MS = 1500;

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

/**
 * Cash desk with a cart: scan every item of a buyer, check the total, take the money,
 * sell everything in one go. Items and sales go through `desk`: the bazaar's
 * (useLiveDesk.ts) or the memory of a training run (useTrainingDesk.ts).
 */
export function CashDesk({
  desk,
  fullscreen = false,
  incoming,
  scanKey,
  emptyAction,
}: {
  desk: Desk;
  fullscreen?: boolean;
  /** An item from the scanner of the tab bar, once per `key` */
  incoming?: { productId: string; key: string };
  /** Changes when "Scannen" in the tab bar or the header was tapped: the desk's own camera */
  scanKey?: string;
  /** Below the hint of the empty cart */
  emptyAction?: ReactNode;
}) {
  const { t } = useTranslation('organizer');
  const { eventId, event, offline, connected, storeCart, storeGiven } = desk;
  const [choices, setChoices] = useState<Choices>({});
  const [cart, setCart] = useState<CartEntry[]>(desk.stored.cart);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getCheckoutSoundEnabled());
  const [handScanner, setHandScanner] = useState(getHandScannerEnabled);
  const [mobile, setMobile] = useState(isPhoneDesk);
  const [paying, setPaying] = useState(false);
  useEffect(() => {
    const resize = () => {
      setMobile(isPhoneDesk());
      if (!isPhoneDesk()) setPaying(false);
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
  const [given, setGiven] = useState(desk.stored.given);
  useEffect(() => storeGiven(given), [storeGiven, given]);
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
  // Direct sale: the buyer paid the seller, the desk books it and takes the commission
  const directSale = !!event && resolveEventFeatures(event).directSale;
  const commissionPercent = event?.commission ?? 0;
  // The cart and the sum it was ticked for: anything else needs a new look at the money
  const [paidFor, setPaidFor] = useState<string | null>(null);

  /** When the camera last saw each code */
  const lastSeen = useRef(new Map<string, number>());
  /** Scanned, but not looked up yet: only these make a sound once they are */
  const unchecked = useRef(new Set<string>());
  /** What came of the last scan: read out, and shown when there is no new line to show it */
  const [scan, setScan] = useState<{ text: string; shown: boolean; at: number } | null>(null);
  /** The line the last scan is about lights up */
  const [flash, setFlash] = useState<{ productId: string; at: number } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const cartList = useRef<HTMLUListElement>(null);
  /** An item was just scanned; the field of an older line being filled in, and where it was */
  const added = useRef<{ edited: Element | null; top: number } | null>(null);
  // A hand scanner types into this field, so it keeps the focus between buyers
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => storeCart(cart), [storeCart, cart]);

  const cartRef = useRef(cart);
  cartRef.current = cart;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const resolvedRef = useRef(resolved);
  resolvedRef.current = resolved;
  const onStep = desk.onStep;
  /** This desk books a sale: its own items turn "sold" before the answer is here */
  const booking = useRef(false);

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

  useEffect(() => {
    if (!scanKey) return;
    setCheckoutCameraEnabled(true);
    setCameraOn(true);
    setPaying(false);
  }, [scanKey]);

  const refuse = useCallback((text: string) => {
    if (soundEnabledRef.current) playErrorTone();
    setScan({ text, shown: true, at: Date.now() });
  }, []);

  const read = desk.read;
  const addCode = useCallback(
    (code: string) => {
      const now = Date.now();
      const seen = lastSeen.current.get(code);
      // Counted from the last look at it: a label left in front of the camera is one scan
      lastSeen.current.set(code, now);
      if (seen !== undefined && now - seen < REPEAT_SCAN_MS) return;

      const result = read(code);
      if ('refused' in result) {
        refuse(result.refused);
        return;
      }
      const { productId } = result;
      if (cartRef.current.some((entry) => entry.productId === productId)) {
        const line = resolvedRef.current[productId];
        refuse(
          line?.title
            ? t('checkout.alreadyInCartNamed', { title: line.title })
            : t('checkout.alreadyInCart')
        );
        setFlash({ productId, at: now });
        onStep?.('duplicate', productId);
        return;
      }
      setLastSale(null);
      setScan(null);
      unchecked.current.add(productId);
      const focused = document.activeElement;
      const edited = cartList.current?.contains(focused) ? focused : null;
      added.current = { edited, top: edited?.getBoundingClientRect().top ?? 0 };
      setCart((current) =>
        current.some((entry) => entry.productId === productId)
          ? current
          : [...current, { productId, choice: 'list', negotiatedInput: '' }]
      );
    },
    [read, refuse, onStep, t]
  );

  /** The items of a reservation join the cart as normal lines, whatever is in there already */
  const callUp = (reservation: DeskReservation) => {
    const { _id: id, number, name, productIds } = reservation;
    const pickup = { id, number, name, count: productIds.length };
    setLastSale(null);
    setScan({
      text: t('checkout.reservation.calledUp', { number, count: productIds.length }),
      shown: false,
      at: Date.now(),
    });
    setCart((current) => [
      ...current.map((entry) =>
        productIds.includes(entry.productId) ? { ...entry, pickup } : entry
      ),
      ...productIds
        .filter((productId) => !current.some((entry) => entry.productId === productId))
        .map((productId) => ({
          productId,
          choice: 'list' as const,
          negotiatedInput: '',
          pickup,
        })),
    ]);
  };

  // The new line is the first one: into view when the cart was scrolled, unless someone is
  // filling in an older line, which then stays where it is
  useEffect(() => {
    if (!added.current) return;
    const { edited, top } = added.current;
    added.current = null;
    if (!edited) {
      const line = cartList.current?.firstElementChild;
      if (window.scrollY > 0 && line && line.getBoundingClientRect().top < HEADER_PX) {
        window.scrollTo({ top: 0 });
      }
      return;
    }
    // Most browsers hold the position themselves (scroll anchoring), Safari does not
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const moved = edited.isConnected ? edited.getBoundingClientRect().top - top : 0;
        if (Math.abs(moved) > 1) window.scrollBy(0, moved);
      })
    );
    return () => cancelAnimationFrame(frame);
  }, [cart]);

  const incomingId = incoming?.productId;
  useEffect(() => {
    if (incomingId && !cartRef.current.some((entry) => entry.productId === incomingId)) {
      addCode(incomingId);
    }
    // Once per way here, not again after the item left the cart
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming?.key]);

  /** A hand scanner types where the focus is */
  const focusCode = () => {
    if (handScanner) codeInput.current?.focus({ preventScroll: true });
  };

  const updateEntry = (productId: Id<'products'>, change: Partial<CartEntry>) =>
    setCart((current) =>
      current.map((entry) => (entry.productId === productId ? { ...entry, ...change } : entry))
    );

  const removeEntry = (productId: Id<'products'>) => {
    unchecked.current.delete(productId);
    setScan(null);
    setChoices((current) => ({ ...current, [productId]: undefined }));
    setCart((current) => current.filter((entry) => entry.productId !== productId));
    setResolved((current) => ({ ...current, [productId]: undefined }));
    // The button that had the focus is gone
    focusCode();
    onStep?.('removed', productId);
  };

  const clearCart = () => {
    unchecked.current.clear();
    setScan(null);
    setPaying(false);
    setChoices({});
    setBuyerEmail('');
    setEmailOpen(false);
    setCart([]);
    setResolved({});
    setGiven('');
  };

  // Lines report by value: an unchanged result must not cause another render
  const onResolved = useCallback(
    (productId: Id<'products'>, line: ResolvedLine | undefined) => {
      // The answer to a scan, once: not for a cart from before a reload or a changed price
      if (line && unchecked.current.delete(productId)) {
        const at = Date.now();
        if (soundEnabledRef.current) (line.ok ? playScanBeep : playErrorTone)();
        setFlash({ productId, at });
        const said = line.ok ? `${formatPrice(line.price)} €` : line.problem;
        setScan({ text: line.title ? `${line.title}: ${said}` : said, shown: false, at });
        if (line.ok) onStep?.('scanned', productId);
      } else if (line?.ok === false && line.outside && !booking.current) {
        // It could be sold a moment ago, e.g. before another desk sold it
        const before = resolvedRef.current[productId];
        if (before?.ok) {
          refuse(t('checkout.changed', { title: before.title, problem: line.problem }));
          setFlash({ productId, at: Date.now() });
        }
      }
      setResolved((current) =>
        JSON.stringify(current[productId]) === JSON.stringify(line)
          ? current
          : { ...current, [productId]: line }
      );
    },
    [onStep, refuse, t]
  );

  const lines = cart.map((entry) => resolved[entry.productId]);
  const allReady = cart.length > 0 && lines.every((line) => line?.ok);
  const total = lines.reduce((sum, line) => sum + (line?.ok ? line.price : 0), 0);
  // What can be sold now: the one count of the desk, items with a problem are told apart
  const ready = lines.flatMap((line) => (line?.ok ? [line] : []));
  const problems = lines.filter((line) => line && !line.ok).length;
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
  const registerMissing = desk.registerMissing ?? false;
  const offlineBlocked = offline.disconnected && !offline.available;
  const blocked = offlineBlocked || registerMissing;
  /**
   * A sale sent without an answer, e.g. the connection broke meanwhile: it may be booked.
   * Sent again with the same ID, so the backend answers for the first one.
   */
  const [unanswered, setUnanswered] = useState<{
    request: SellRequest;
    /** Kept, as the items show as sold meanwhile */
    sold: SoldCart;
    tries: number;
  } | null>(null);
  // Card payments run over the organizer's terminal; the desk records how it was paid
  const card = desk.card;
  const cardPayments = !!card && !!event && resolveEventFeatures(event).cardPayments;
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
  const sumUp = card?.sumUp;
  // Without the SDK (in the browser, e.g. on a PC) a SumUp Solo takes the card, over
  // SumUp's cloud and the organizer's account
  const solo = card?.solo;
  const viaSolo = byCard && !sumUp?.available && !!solo?.ready && !offline.offline;
  // Offline SumUp cannot charge; the desk records a card payment by hand as before
  const viaSumUp =
    (byCard && !!sumUp?.available && sumUp.loggedIn === true && !offline.offline) || viaSolo;
  // At a direct sale the card pays only the commission
  const belowSumUpMinimum = viaSumUp && allReady && taken < SUMUP_MIN_AMOUNT;
  /** A card payment SumUp could not confirm; the cashier says whether it went through */
  const [unclear, setUnclear] = useState<{
    deskSaleId: string;
    ready: ReadyLine[];
    total: number;
  } | null>(null);
  const [bookingUnclear, setBookingUnclear] = useState(false);
  booking.current = isSubmitting || !!unanswered || bookingUnclear;

  // Wakes the reader with the first item, so the payment starts without waiting
  const prepareSumUp = sumUp?.prepare;
  const hasItems = cart.length > 0;
  useEffect(() => {
    if (viaSumUp && hasItems) prepareSumUp?.();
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
    unchecked.current.clear();
    setScan(null);
    if (handScanner) codeInput.current?.focus({ preventScroll: true });
  };

  /**
   * Keeps the sale on the device; the money is taken, so it is done for the buyer.
   * `sumUp`: charged with SumUp, with its transaction code if it gave one.
   */
  const queueSale = async (
    deskSaleId: string,
    ready: ReadyLine[],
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
    await desk.queue(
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
          reservationId: line.request.reservationId,
          taken: directSale ? commissionOfLine.get(line.productId) : undefined,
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

  const book = async (request: SellRequest, sold: SoldCart) => {
    const result = await desk.sell(request, sold);
    const card = request.paymentMethod === 'card';
    setLastSale({
      count: result.purchaseIds.length,
      // Older backends do not send what the desk took
      total: result.taken ?? result.total,
      queued: false,
      proofToken: result.proofToken,
      change: !card && sold.change !== null && sold.change >= 0 ? sold.change : null,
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
      bookRef.current(unanswered.request, unanswered.sold).catch((error: unknown) => {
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
    const sold: SoldCart = { lines: ready, taken, given: givenAmount, change };
    setIsSubmitting(true);
    try {
      if (offline.offline) {
        await queueSale(deskSaleId, ready);
        return;
      }
      await book(request, sold);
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
        setUnanswered({ request, sold, tries: 1 });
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
    ready: ReadyLine[],
    cardTransactionCode?: string
  ) => {
    try {
      const result = await desk.sell(
        {
          items: ready.map((line) => line.request),
          buyerEmail: buyerEmail.trim() || undefined,
          proofs: proofs.length ? proofs : undefined,
          deskSaleId,
          paymentMethod: 'card',
          cardTransactionCode,
        },
        { lines: ready, taken, given: null, change: null }
      );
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
    if (!sumUp || !solo) return;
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

  const methods = cardPayments && (
    <PaymentMethodToggle value={paymentMethod} onChange={setChosenMethod} disabled={isSubmitting} />
  );
  const trainingBadge = desk.training && (
    <Badge className="bg-tag text-tag-foreground">{t('training.badge')}</Badge>
  );
  const payment = (
    <>
      <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 max-lg:pr-7">
        <StepHeading step={2} active={step === 2}>
          {t(mobile ? 'checkout.steps.pay' : 'checkout.steps.money')}
          {trainingBadge}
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
          {sumUp?.available && (
            <SumUpPanel sumUp={sumUp} disabled={isSubmitting} eventId={eventId} />
          )}
          {solo?.oauth && !offline.offline && (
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
          {quickAmounts(due).map((amount) => (
            <Button
              key={amount}
              // Filled: what stands in "Gegeben"
              variant={givenAmount === amount ? 'soft' : 'outline'}
              aria-pressed={givenAmount === amount}
              className="flex-1 px-2"
              onClick={() => setGiven(String(amount))}
            >
              {amount.toLocaleString(dateLocale())} €
            </Button>
          ))}
          <Button
            variant={givenAmount === due ? 'soft' : 'outline'}
            aria-pressed={givenAmount === due}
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
              sumUp?.busy ||
              solo?.busy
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
            onClick={() => setConfirmClear(true)}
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

  return (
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
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title={
          ready.length === 0
            ? t('checkout.clearProblemsTitle', { count: cart.length })
            : t('checkout.clearTitle')
        }
        description={
          ready.length === 0 ? undefined : (
            <>
              {t('checkout.clearText', { count: ready.length, total: formatPrice(total) })}
              {cart.length > ready.length && (
                <> {t('checkout.clearProblems', { count: cart.length - ready.length })}</>
              )}
            </>
          )
        }
        confirmLabel={t('checkout.clearConfirm')}
        destructive
        onConfirm={clearCart}
        onCloseAutoFocus={(e) => {
          // Not back to the button: the next scan of a hand scanner would press it again
          if (!handScanner) return;
          e.preventDefault();
          focusCode();
        }}
      />
      <OfflineCheckoutBanner {...offline} eventId={eventId} />
      {!desk.training && <RegisterBar eventId={desk.eventId as Id<'events'>} />}
      {!desk.training && <DeskTimes eventId={desk.eventId} event={event} />}
      {!desk.training && <DeskConflicts eventId={desk.eventId as Id<'events'>} />}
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
                lastSeen.current.delete(manualCode);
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
                variant={manualCode.trim() ? 'soft' : 'secondary'}
                size="icon"
                className="size-10 rounded-xl"
                disabled={!manualCode.trim()}
                aria-label={t('checkout.add')}
              >
                <ArrowRight className="size-5" />
              </Button>
            </form>
          </div>
          {desk.reservations && (
            <CallUpReservation
              reservations={desk.reservations}
              onCallUp={callUp}
              returnFocus={handScanner ? focusCode : undefined}
            />
          )}
          {cameraOn && !paying && (
            <QRCodeScanner
              onScanSuccess={addCode}
              compact={cart.length > 0}
              // On a phone the room is for the item just scanned
              hint={!mobile || cart.length === 0}
            />
          )}
          <div role="status">
            {scan &&
              (scan.shown ? (
                <Notice key={scan.at} variant="warning" className="animate-shake">
                  {scan.text}
                </Notice>
              ) : (
                <span key={scan.at} className="sr-only">
                  {scan.text}
                </span>
              ))}
          </div>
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
                  <span className="mt-1 block font-display text-2xl font-extrabold tabular-nums">
                    {t('checkout.changeGiven', { amount: formatPrice(lastSale.change) })}
                  </span>
                )}
              </p>
              {eventId && !lastSale.queued && !desk.training && (
                <Button asChild variant="ghost" size="sm" className="text-current">
                  <Link to={`/events/view/${eventId}/products?tab=sold`}>
                    <Undo2 /> {t('checkout.correct')}
                  </Link>
                </Button>
              )}
              {lastSale.proofToken && <ProofAccess token={lastSale.proofToken} />}
            </div>
          )}

          {cart.length === 0 ? (
            // Wide screens: the cart keeps its place at full height, waiting for the first item
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed bg-card/50 p-10 text-center text-muted-foreground lg:min-h-[calc(100svh-16rem)]">
              <span className="flex size-16 items-center justify-center rounded-full bg-muted">
                <ShoppingCart className="h-8 w-8" />
              </span>
              <p>{t(registerMissing ? 'registers.firstChoose' : 'checkout.empty')}</p>
              {/* On a new phone the camera is off: the way to turn it on must not be an icon only */}
              {mobile && !cameraOn && !handScanner && !registerMissing && (
                <Button size="lg" onClick={toggleCamera}>
                  <Camera /> {t('checkout.cameraOn')}
                </Button>
              )}
              {!lastSale && emptyAction}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <h2 className="flex flex-1 items-center gap-2 text-base font-bold">
                  <ShoppingCart className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                  {t('checkout.steps.cart')}
                  <span className="ml-auto font-sans text-sm font-normal text-muted-foreground">
                    {t('checkout.items', { count: ready.length })}
                    {problems > 0 && (
                      <span className="text-destructive">
                        {' · '}
                        {t('checkout.problems', { count: problems })}
                      </span>
                    )}
                  </span>
                </h2>
                {mobile && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setConfirmClear(true)}
                    disabled={isSubmitting || !!unanswered}
                  >
                    {t('checkout.clear')}
                  </Button>
                )}
              </div>
              <CalledUp cart={cart} />
              {/* The newest first: right below the scanner, not at the end of a long cart */}
              <ul ref={cartList} className="divide-y rounded-xl border bg-card">
                {[...cart].reverse().map((entry) => (
                  <CartLine
                    key={entry.productId}
                    useItem={desk.useItem}
                    linked={!desk.training}
                    entry={entry}
                    flash={flash?.productId === entry.productId ? flash.at : undefined}
                    directSale={directSale}
                    commissionPercent={commissionPercent}
                    commission={commissionOfLine.get(entry.productId)}
                    returnFocus={handScanner ? focusCode : undefined}
                    onCallUp={(id) => {
                      const held = desk.reservations?.find(({ _id }) => _id === id);
                      if (held) callUp(held);
                    }}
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
                      {directSale && <>{t('checkout.collectCommission')} · </>}
                      {t('checkout.items', { count: ready.length })} {trainingBadge}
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
                      {t(
                        offlineBlocked ? 'checkout.offline.browserTitle' : 'registers.firstChoose'
                      )}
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
              {desk.training ? null : emailOpen || buyerEmail || proofs.length ? (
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
}
