import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import {
  Check,
  Gift,
  HandHelping,
  Image as ImageIcon,
  List,
  MoreHorizontal,
  PackageX,
  Receipt,
  SearchX,
  ShoppingCart,
  StickyNote,
  Undo2,
} from 'lucide-react';
import i18n from '../../i18n';
import { useFeatureFlags } from '../../hooks/useFeatureFlags';
import { useInventoryActions } from '../../hooks/useInventoryActions';
import { useNowPassing } from '../../hooks/useNowPassing';
import { api } from '../../lib/api/functions';
import { useMutation } from '../../lib/api/react';
import type { Doc, FunctionReturnType, Id, VendorWithCalculations } from '../../lib/api/types';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { getEventProductStatusTitle } from '../../lib/eventProductStatus';
import { earlyIntake } from '../../lib/intakeTime';
import { useOfflineIntake } from '../../lib/offlineActions';
import { formatItemPrice } from '../../lib/productDisplay';
import type { HelperPermission } from '../../shared/constants';
import { awaitsDonation, isStillThere } from '../../lib/donations';
import { settlementEndsAt } from '../../lib/settlementTime';
import { lacksAddress, needsIdCheck } from '../../lib/walkInDetails';
import { discountedPrice, resolveEventFeatures } from '../../shared/eventFeatures';
import { FeeGroupCheck } from '../sellers/FeeGroupCheck';
import { SellerIdCheck } from '../sellers/SellerIdCheck';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { ConfirmDialog } from '../ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { StorageImage } from '../ui/StorageImage';
import { EarlyIntakeDialog } from './EarlyIntakeDialog';
import { IntakeOfflineNotice } from './IntakeOfflineNotice';
import { useChange } from '../../hooks/useChange';

export type ScannedItem = FunctionReturnType<
  typeof api.eventProducts.getProductsForEventManagement
>[number];

const NO_LOCATION = 'none';

/**
 * The item just scanned, over the running camera: accept it, take it to the cash desk or
 * see what became of it. The next label simply replaces it.
 */
export function ScannedItemCard({
  event,
  item,
  sold,
  vendor,
  can,
  locations,
  location,
  onLocationChange,
  earlyConfirmed,
  onEarlyConfirmed,
  onAccepted,
  onCheckout,
  onShowReceipt,
  onOpenList,
}: {
  event: Doc<'events'> | null | undefined;
  item: ScannedItem;
  /** Sold on this device and not booked yet */
  sold: boolean;
  vendor: VendorWithCalculations | undefined;
  can: (permission: HelperPermission) => boolean;
  locations: Doc<'eventLocationCategories'>[];
  /** Kept from item to item: a pile usually goes to the same place */
  location: string | null;
  onLocationChange: (location: string | null) => void;
  /** Days before the drop-off the first acceptance asks whether the item is really there */
  earlyConfirmed: boolean;
  onEarlyConfirmed: () => void;
  onAccepted: () => void;
  onCheckout: () => void;
  onShowReceipt: () => void;
  onOpenList: () => void;
}) {
  const { t } = useTranslation('organizer');
  const intake = useOfflineIntake(event?._id);
  const { performAction, isSubmitting } = useInventoryActions(intake);
  const reject = useMutation(api.eventProducts.rejectNotHandedIn);
  const setMissing = useMutation(api.eventProducts.setMissing);
  const { isUndoInventoryActionsEnabled } = useFeatureFlags();
  const [accepted, setAccepted] = useState<'online' | 'offline' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const { run, busy: rejecting } = useChange();
  const [earlyOpen, setEarlyOpen] = useState(false);
  const now = useNowPassing([event?.endDate]);

  const status = sold ? 'sold' : item.status;
  const paid = !!vendor?.paid;
  const announced = status === 'announced' && !paid && can('intake');
  // The intake compares the details with the ID card and checks a self-declared group first
  const idCheck = announced && !!vendor && needsIdCheck(vendor);
  const groupCheck = announced && !!vendor?.feeGroup?.pending;
  // Everything but the queue of the app needs the backend (#492)
  const disconnected = intake.offline || intake.blocked;
  // After the bazaar every item gets a clear answer: back to the seller (#468) or, where the
  // bazaar takes them, a donation (#423)
  const features = event ? resolveEventFeatures(event) : undefined;
  const mayDonate = !sold && can('return') && awaitsDonation(item, event?.endDate, now);
  const goesBack =
    !!event &&
    event.endDate < now &&
    settlementEndsAt(event.endDate) > now &&
    !sold &&
    isStillThere(item) &&
    !mayDonate &&
    !paid &&
    can('return');
  // Taken in by mistake: while nothing came of it yet; the backend also asks for reservations
  const canUndoAcceptance = !sold && isStillThere(item) && !paid && can('intake');
  const canUndoDonation =
    status === 'donated' && !paid && can('return') && isUndoInventoryActionsEnabled;
  const released =
    !sold && !!item.donationReleased && (status === 'announced' || isStillThere(item));
  const chosen = locations.some((l) => l._id === location) ? location : null;
  const seller = [
    vendor?.sellerNumber && i18n.t('sellerNumberShort', { number: vendor.sellerNumber }),
    vendor?.name,
  ]
    .filter(Boolean)
    .join(' · ');

  const saveNote = async () => {
    if (note === null) return;
    if (note.trim() === (item.internalNote ?? '')) return setNote(null);
    setSavingNote(true);
    try {
      await intake.run(
        {
          name: 'eventProducts.setEventProductNote',
          args: { eventProductId: item.eventProductId, note },
        },
        item.title
      );
      setNote(null);
    } catch (error) {
      toast.error(t('products.noteFailed'), { description: getUserFacingErrorMessage(error) });
    } finally {
      setSavingNote(false);
    }
  };

  const early = earlyIntake(event, now);
  const accept = async () => {
    const { success, queued } = await performAction('markAvailable', {
      eventProductId: item.eventProductId,
      label: item.title,
      ...(chosen ? { locationCategoryId: chosen as Id<'eventLocationCategories'> } : {}),
    });
    if (!success) return;
    setAccepted(queued ? 'offline' : 'online');
    onAccepted();
    await saveNote();
  };

  const undoAcceptance = async () => {
    const { success, queued } = await performAction('undoAcceptance', {
      eventProductId: item.eventProductId,
      label: item.title,
    });
    if (!success) return;
    setAccepted(null);
    toast.success(t(queued ? 'products.offline.saved' : 'scanner.acceptanceUndone'));
  };

  const found = async () => {
    try {
      await setMissing({ eventProductId: item.eventProductId, missing: false });
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    }
  };

  const donate = () =>
    performAction('donate', {
      eventId: event?._id,
      productId: item._id,
      label: item.title,
    });
  const undoDonation = () =>
    performAction('undoDonation', { eventProductId: item.eventProductId, label: item.title });
  const giveBack = async () => {
    const { queued } = await performAction('return', {
      eventProductId: item.eventProductId,
      label: item.title,
    });
    if (queued) toast.success(t('products.offline.saved'));
  };

  const rejectItem = async () => {
    if (!event) return;
    await run(async () => {
      await reject({ eventId: event._id, vendorId: item.vendorId, productIds: [item._id] });
      setRejectOpen(false);
    });
  };

  return (
    <section
      aria-label={item.title}
      className="max-h-[55dvh] space-y-3 overflow-y-auto rounded-2xl border bg-card p-3 text-card-foreground shadow-lg"
      data-testid="scanned-item"
    >
      <div className="flex items-start gap-3">
        <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
          {item.images[0] ? (
            <StorageImage
              storageId={item.images[0]}
              sizes="56px"
              alt=""
              className="size-full object-cover"
            />
          ) : (
            <ImageIcon className="size-6 text-muted-foreground/40" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 break-words font-semibold leading-snug">{item.title}</p>
          <p className="text-sm text-muted-foreground">
            <span className="font-semibold tabular-nums text-foreground">
              {formatItemPrice(discountedPrice(item.price, item.discountPercent))}
            </span>
            {seller && ` · ${seller}`}
          </p>
          {item.internalNote && note === null && (
            <p className="flex items-start gap-1 text-xs text-warning-soft-foreground">
              <StickyNote className="mt-0.5 size-3 shrink-0" />
              <span className="min-w-0 break-words">{item.internalNote}</span>
            </p>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="-mr-1 -mt-1 shrink-0"
              aria-label={t('products.moreActions')}
            >
              <MoreHorizontal className="size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              disabled={intake.blocked}
              onSelect={() => setNote(item.internalNote ?? '')}
            >
              <StickyNote /> {t('confirm.note')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onOpenList}>
              <List /> {t('scanner.showInList')}
            </DropdownMenuItem>
            {/* A late buyer: the card offers the way back first */}
            {goesBack && status === 'available' && can('sale') && (
              <DropdownMenuItem onSelect={onCheckout}>
                <ShoppingCart /> {t('list.sell')}
              </DropdownMenuItem>
            )}
            {canUndoAcceptance && (
              <DropdownMenuItem
                disabled={intake.blocked || isSubmitting}
                onSelect={() => void undoAcceptance()}
              >
                <Undo2 /> {t('list.undoAcceptance')}
              </DropdownMenuItem>
            )}
            {announced && !!event && event.endDate >= now && (
              <DropdownMenuItem
                className="text-destructive"
                // The seller is told by mail, so not from the queue
                disabled={disconnected}
                onSelect={() => setRejectOpen(true)}
              >
                <PackageX /> {t('products.rejectConfirm')}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {intake.blocked && <IntakeOfflineNotice />}
      {event && idCheck && (
        <SellerIdCheck eventId={event._id} seller={vendor} withContact={can('sellerData')} />
      )}
      {groupCheck && event && (
        <FeeGroupCheck
          eventId={event._id}
          seller={vendor}
          groups={event.features?.feeGroups ?? []}
        />
      )}

      {note !== null && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void saveNote();
          }}
        >
          <Input
            value={note}
            autoFocus
            maxLength={500}
            aria-label={t('confirm.note')}
            placeholder={t('confirm.notePlaceholder')}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button
            type="submit"
            variant="outline"
            size="icon"
            className="shrink-0"
            loading={savingNote}
            disabled={savingNote || intake.blocked}
            aria-label={t('scanner.saveNote')}
          >
            {!savingNote && <Check className="size-4" />}
          </Button>
        </form>
      )}

      {item.missing && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <p className="flex min-w-0 items-start gap-2 text-warning-soft-foreground">
            <SearchX className="mt-0.5 size-4 shrink-0" aria-hidden />
            {t('missing.wasMissing')}
          </p>
          {can('return') && (
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              disabled={disconnected}
              onClick={() => void found()}
            >
              {t('missing.found')}
            </Button>
          )}
        </div>
      )}

      {(mayDonate || goesBack || released || item.donationLabelOutdated) && (
        <div className="space-y-1 text-sm">
          {(mayDonate || released) && (
            <p className="flex items-start gap-2 font-medium">
              <Gift className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0">
                {t('team.released', { ns: 'leftovers' })}
                {features?.donationPurpose && (
                  <span className="block break-words font-normal text-muted-foreground">
                    {t('team.purpose', { ns: 'leftovers', purpose: features.donationPurpose })}
                  </span>
                )}
              </span>
            </p>
          )}
          {goesBack && (
            <p className="flex items-start gap-2 font-medium">
              <HandHelping className="mt-0.5 size-4 shrink-0" aria-hidden />
              {features?.donations
                ? t('team.goesBack', { ns: 'leftovers' })
                : t('scanner.goesBack')}
            </p>
          )}
          {item.donationLabelOutdated && (status === 'announced' || isStillThere(item)) && (
            <p className="text-warning-soft-foreground">
              {t('team.labelOutdated', { ns: 'leftovers' })}
            </p>
          )}
        </div>
      )}

      {mayDonate ? (
        <>
          {intake.offline && (
            <p className="text-sm text-warning-soft-foreground">
              {t('team.offline', { ns: 'leftovers' })}
            </p>
          )}
          <Button
            size="lg"
            className="h-12 w-full"
            loading={isSubmitting}
            // Only the backend knows what the seller wants by now
            disabled={isSubmitting || disconnected}
            onClick={() => void donate()}
          >
            {!isSubmitting && <Gift className="size-5" />} {t('team.confirm', { ns: 'leftovers' })}
          </Button>
        </>
      ) : goesBack ? (
        <Button
          size="lg"
          className="h-12 w-full"
          loading={isSubmitting}
          disabled={isSubmitting || intake.blocked}
          onClick={() => void giveBack()}
        >
          {!isSubmitting && <HandHelping className="size-5" />} {t('list.return')}
        </Button>
      ) : announced && !accepted ? (
        <div className="flex flex-wrap gap-2">
          {locations.length > 0 && (
            <Select
              value={chosen ?? NO_LOCATION}
              onValueChange={(value) => onLocationChange(value === NO_LOCATION ? null : value)}
            >
              <SelectTrigger
                aria-label={t('confirm.location')}
                className="min-w-36 flex-[5] data-[size=default]:h-12"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_LOCATION}>{t('confirm.noLocation')}</SelectItem>
                {locations.map((l) => (
                  <SelectItem key={l._id} value={l._id}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button
            size="lg"
            className="h-12 min-w-36 flex-[4]"
            loading={isSubmitting}
            disabled={groupCheck || lacksAddress(vendor) || isSubmitting || intake.blocked}
            onClick={() => (early && !earlyConfirmed ? setEarlyOpen(true) : void accept())}
          >
            {!isSubmitting && <Check className="size-5" />} {t('confirm.acceptAction')}
          </Button>
        </div>
      ) : accepted ? (
        <StatusLine
          done
          undo={canUndoAcceptance ? () => void undoAcceptance() : undefined}
          undoing={isSubmitting}
        >
          {t(accepted === 'offline' ? 'scanner.acceptedOffline' : 'scanner.accepted')}
        </StatusLine>
      ) : (
        <>
          <StatusLine
            done={status === 'available' || (status === 'returned' && !paid)}
            undo={canUndoDonation ? () => void undoDonation() : undefined}
            undoing={isSubmitting}
            undoBlocked={disconnected}
          >
            {status === 'available'
              ? t('scanner.alreadyAccepted')
              : getEventProductStatusTitle(status)}
            {status === 'available' && item.locationLabel && ` · ${item.locationLabel}`}
            {status === 'available' &&
              item.reserved &&
              ` · ${getEventProductStatusTitle('reserved')}`}
            {paid && ` · ${t('products.settledBadge')}`}
          </StatusLine>
          {status === 'available' && !paid && can('sale') && (
            <Button size="lg" variant="outline" className="h-12 w-full" onClick={onCheckout}>
              <ShoppingCart className="size-5" /> {t('list.sell')}
            </Button>
          )}
          {/* Not while it waits on this device: the backend has no receipt yet */}
          {status === 'sold' && !sold && (can('sale') || can('cashSummary')) && (
            <Button size="lg" variant="outline" className="h-12 w-full" onClick={onShowReceipt}>
              <Receipt className="size-5" /> {t('receipts.show')}
            </Button>
          )}
        </>
      )}

      <ConfirmDialog
        open={rejectOpen}
        onOpenChange={(open) => !rejecting && setRejectOpen(open)}
        title={t('products.rejectTitle', { count: 1 })}
        description={t('products.rejectText')}
        confirmLabel={t('products.rejectConfirm')}
        destructive
        loading={rejecting}
        onConfirm={(e) => {
          e.preventDefault();
          void rejectItem();
        }}
      >
        <p className="text-sm text-muted-foreground">
          {t('products.rejectMail', { count: 1 })} {t('products.rejectUndoHint')}
        </p>
      </ConfirmDialog>
      <EarlyIntakeDialog
        early={early}
        open={earlyOpen}
        onOpenChange={setEarlyOpen}
        onConfirm={() => {
          onEarlyConfirmed();
          void accept();
        }}
      />
    </section>
  );
}

/** What became of the item, with the way back where there is one. */
function StatusLine({
  done,
  undo,
  undoing,
  undoBlocked,
  children,
}: {
  done?: boolean;
  undo?: () => void;
  undoing?: boolean;
  undoBlocked?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation('organizer');
  return (
    <div
      className={cn(
        'flex min-h-12 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium',
        done ? 'bg-success-soft text-success-soft-foreground' : 'bg-muted'
      )}
    >
      {done && <Check className="size-5 shrink-0" aria-hidden />}
      <p role="status" className="min-w-0 flex-1">
        {children}
      </p>
      {undo && (
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 text-foreground"
          disabled={undoing || undoBlocked}
          onClick={undo}
        >
          <Undo2 className="size-4" /> {t('list.undo')}
        </Button>
      )}
    </div>
  );
}
