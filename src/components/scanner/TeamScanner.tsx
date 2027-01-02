import { useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { ArrowRight, DoorOpen } from 'lucide-react';
import { useEventAccess } from '../../hooks/useEventAccess';
import { api } from '../../lib/api/functions';
import { useApiClient, useQuery } from '../../lib/api/react';
import type { Id, VendorWithCalculations } from '../../lib/api/types';
import { sellerOfId } from '../../lib/checkInCode';
import { addToCachedCart, productIdFromCode } from '../../lib/checkout';
import { isNetworkError } from '../../lib/offlineMode';
import { pickupTokenFromCode } from '../../lib/pickupPass';
import { usePendingChanges } from '../../lib/pendingChanges';
import { sellerPath, type SellerView } from '../../lib/sellerPath';
import { trainingItemOf } from '../../lib/trainingLabels';
import { resolveEventFeatures } from '../../shared/eventFeatures';
import { slotCodeOf } from '../../shared/timeSlots';
import { FoundBookings } from '../slots/FoundBookings';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Notice } from '../ui/notice';
import { Skeleton } from '../ui/skeleton';
import { QRCodeScanner } from '../ui/QRCodeScanner';
import { PickupPassCard } from './PickupPassCard';
import { ScannedItemCard } from './ScannedItemCard';

/** The same code stays in front of the camera for a moment */
const REPEAT_SCAN_MS = 2500;
const DESKTOP_WIDTH = 1024;

/**
 * The team's scanner, from the tab bar, the header and the items page: fills the phone's screen, a
 * dialog on the desktop. A seller's ID leads to their page. An item shows on a card over the
 * running camera, so a pile of labels is accepted one after the other (#412).
 * With `onSeller` it only finds a seller (#434): by the ID or by any label of an item, which
 * stays as it is.
 */
export function TeamScanner({
  eventId,
  open,
  onOpenChange,
  onSeller,
  sellerView,
}: {
  eventId: Id<'events'>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSeller?: (sellerId: Id<'users'>) => void;
  /** What a scanned ID opens; the page of the seller by default */
  sellerView?: SellerView;
}) {
  const { t } = useTranslation('organizer');
  const client = useApiClient();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const location = useLocation();
  const input = useRef<HTMLInputElement>(null);
  const [scannedId, setScannedId] = useState<string | null>(null);
  /** A scanned pickup pass (#420); it and an item take each other's place */
  const [passToken, setPassToken] = useState<string | null>(null);
  /** The code of a visitor's reserved entry (#427) */
  const [entryCode, setEntryCode] = useState<string | null>(null);
  /** Why the last scan led to nothing; it takes the place of the card before (#495) */
  const [problem, setProblem] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  /** Asked once per opened scanner, not at every label (#490) */
  const [earlyConfirmed, setEarlyConfirmed] = useState(false);
  const args = open ? { eventId } : ('skip' as const);
  const { can } = useEventAccess(eventId);
  const event = useQuery(api.events.getEvent, open ? { id: eventId } : 'skip');
  const vendors = useQuery(api.eventRoles.getVendorsForEvent, args) as
    | VendorWithCalculations[]
    | undefined;
  // Live, and on the device without internet: a card follows what the others do
  const products = useQuery(api.eventProducts.getProductsForEventManagement, args);
  const places = useQuery(api.eventLocationCategories.listForEvent, args);
  const changes = usePendingChanges(eventId);
  const scanned = scannedId ? products?.find((product) => product._id === scannedId) : undefined;
  // Scanned on the page of the item's seller: the desk leads back there
  const openSellerId = location.pathname.split(/\/(?:sellers|intake|settle)\//)[1];
  const busy = useRef(false);
  const lastScan = useRef<{ code: string; at: number } | null>(null);

  const productsPath = `/events/view/${eventId}/products`;

  const close = (next: boolean) => {
    if (!next) {
      setScannedId(null);
      setPassToken(null);
      setEntryCode(null);
      setProblem(null);
      setEarlyConfirmed(false);
    }
    onOpenChange(next);
  };

  const finish = (path: string, message?: string, state?: object) => {
    close(false);
    setCode('');
    navigate(path, { state });
    if (message) toast.success(message);
  };

  // The item before is gone: its card would answer for the label in front of the camera
  const fail = (message: string) => {
    setProblem(message);
    setScannedId(null);
    setPassToken(null);
    setEntryCode(null);
  };

  const findSeller = (id: Id<'users'>, name?: string | null) => {
    if (onSeller) {
      // Only who takes part here; an ID may be of a seller at another bazaar
      if (vendors && !vendors.some((vendor) => vendor._id === id)) {
        fail(t('scanner.sellerUnknown'));
        return;
      }
      close(false);
      setCode('');
      onSeller(id);
      return;
    }
    finish(
      sellerPath(eventId, id, sellerView),
      t('products.sellerFound', {
        name: name ?? vendors?.find((vendor) => vendor._id === id)?.name ?? '',
      })
    );
  };

  const show = (productId: string) => {
    setScannedId(productId);
    setPassToken(null);
    setEntryCode(null);
    setProblem(null);
    setCode('');
  };

  const unknown = t(onSeller ? 'scanner.sellerUnknown' : 'products.scanUnknown');

  const process = async (text: string) => {
    const value = text.trim();
    const now = Date.now();
    if (!value || busy.current) return;
    if (lastScan.current?.code === value && now - lastScan.current.at < REPEAT_SCAN_MS) return;
    lastScan.current = { code: value, at: now };
    if (trainingItemOf(value)) {
      fail(t('training.labelAtDesk'));
      return;
    }
    busy.current = true;
    try {
      const pass = pickupTokenFromCode(value);
      if (pass) {
        setPassToken(pass);
        setScannedId(null);
        setEntryCode(null);
        setProblem(null);
        setCode('');
        return;
      }
      const entry = slotCodeOf(value);
      if (entry && !onSeller) {
        setEntryCode(entry);
        setScannedId(null);
        setPassToken(null);
        setProblem(null);
        setCode('');
        return;
      }
      const seller = await sellerOfId(client, eventId, value);
      if (seller === 'unknown') {
        fail(t('products.idUnknownOffline'));
        return;
      }
      if (seller) {
        findSeller(seller.id, seller.name);
        return;
      }
      const productId = productIdFromCode(value);
      if (productId) {
        const product = products?.find((candidate) => candidate._id === productId);
        if (product) {
          if (onSeller) findSeller(product.vendorId);
          else show(productId);
          return;
        }
        // Not loaded yet, or a label from before the current IDs: the backend knows both
        try {
          const item = await client.query(api.purchases.getCheckoutItem, { eventId, productId });
          if (!item) fail(unknown);
          else if (onSeller) findSeller(item.sellerId);
          else show(item.productId);
        } catch (error) {
          if (!isNetworkError(error)) throw error;
          fail(t('scanner.itemUnknownOffline'));
        }
        return;
      }
      // Could still be a seller's token without the protocol
      const user = await client
        .query(api.users.getUserByCheckInToken, { token: value, eventId })
        .catch(() => null);
      if (user) findSeller(user._id, user.name);
      else fail(unknown);
    } catch {
      fail(unknown);
    } finally {
      busy.current = false;
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    lastScan.current = null;
    void process(code);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        aria-describedby={undefined}
        // A hand scanner types into the field on a desk; a phone must not open its keyboard
        onOpenAutoFocus={(event) => {
          if (window.innerWidth < DESKTOP_WIDTH) event.preventDefault();
        }}
        className="sm:max-w-md max-lg:inset-0 max-lg:w-full max-lg:left-0 max-lg:top-0 max-lg:block max-lg:h-dvh max-lg:max-h-none max-lg:max-w-none max-lg:translate-x-0 max-lg:translate-y-0 max-lg:overflow-hidden max-lg:rounded-none max-lg:border-0 max-lg:bg-black max-lg:p-0 max-lg:text-white max-lg:duration-0 max-lg:[&>button:last-child]:right-2 max-lg:[&>button:last-child]:top-[calc(0.5rem+env(safe-area-inset-top))] max-lg:[&>button:last-child]:z-30 max-lg:[&>button:last-child]:flex max-lg:[&>button:last-child]:size-11 max-lg:[&>button:last-child]:items-center max-lg:[&>button:last-child]:justify-center max-lg:[&>button:last-child]:rounded-full max-lg:[&>button:last-child]:bg-black/50 max-lg:[&>button:last-child]:text-white max-lg:[&>button:last-child]:opacity-100 max-lg:[&>button:last-child>svg]:size-6"
      >
        <DialogTitle className="max-lg:absolute max-lg:left-4 max-lg:top-[calc(1rem+env(safe-area-inset-top))] max-lg:z-20 max-lg:text-white max-lg:drop-shadow">
          {t(onSeller ? 'scanner.sellerTitle' : 'scanner.title')}
        </DialogTitle>
        {open && (
          <QRCodeScanner
            onScanSuccess={(value) => void process(value)}
            fullOnPhones
            hint={
              onSeller
                ? t('scanner.sellerHint')
                : !scannedId && !passToken && !entryCode && !problem
            }
          />
        )}
        <div className="space-y-3 max-lg:absolute max-lg:inset-x-4 max-lg:bottom-[calc(1rem+env(safe-area-inset-bottom))] max-lg:z-20">
          {problem && (
            <Notice variant="destructive" data-testid="scan-problem">
              {problem}
            </Notice>
          )}
          {passToken && (
            <PickupPassCard
              key={passToken}
              eventId={eventId}
              token={passToken}
              eventEnd={event?.endDate}
              canReturn={can('return')}
              onOpenSeller={(id) => findSeller(id)}
            />
          )}
          {entryCode && (
            <section
              aria-label={t('slots.checkIn')}
              className="space-y-3 rounded-2xl border bg-card p-3 text-card-foreground shadow-lg"
              data-testid="scanned-entry"
            >
              <p className="flex items-center gap-3 font-semibold">
                <DoorOpen className="size-5 shrink-0 text-primary" aria-hidden />
                {t('slots.checkIn')}
              </p>
              <FoundBookings
                key={entryCode}
                eventId={eventId}
                search={{ text: entryCode }}
                directSale={!!event && resolveEventFeatures(event).directSale}
              />
            </section>
          )}
          {scannedId && !scanned && <Skeleton className="h-32 w-full rounded-2xl" />}
          {scanned && (
            <ScannedItemCard
              key={scanned._id}
              event={event}
              item={scanned}
              sold={changes.sold.has(scanned.eventProductId)}
              vendor={vendors?.find((vendor) => vendor._id === scanned.vendorId)}
              can={can}
              locations={places ?? []}
              location={place}
              onLocationChange={setPlace}
              earlyConfirmed={earlyConfirmed}
              onEarlyConfirmed={() => setEarlyConfirmed(true)}
              // The next label of a hand scanner goes into the field again
              onAccepted={() => {
                if (window.innerWidth >= DESKTOP_WIDTH) input.current?.focus();
              }}
              onCheckout={() => {
                addToCachedCart(eventId, scanned._id);
                finish(`/events/view/${eventId}/checkout`, undefined, {
                  // An open cash desk has its cart already
                  addProductId: scanned._id,
                  ...(location.pathname === productsPath || scanned.vendorId === openSellerId
                    ? { fromProducts: location.pathname + location.search }
                    : {}),
                });
              }}
              onShowReceipt={() => finish(`/events/view/${eventId}/receipts?item=${scanned._id}`)}
              onOpenList={() => finish(`${productsPath}?q=${encodeURIComponent(scanned._id)}`)}
            />
          )}
          <form onSubmit={submit} className="flex gap-2">
            <Input
              ref={input}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder={t('scanner.placeholder')}
              aria-label={t('scanner.manual')}
              className="max-lg:border-white/30 max-lg:bg-black/60 max-lg:focus-visible:bg-black/80 max-lg:text-white max-lg:placeholder:text-white/70"
            />
            <Button
              type="submit"
              size="icon"
              variant="secondary"
              className="shrink-0"
              aria-label={t('scanner.process')}
            >
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
