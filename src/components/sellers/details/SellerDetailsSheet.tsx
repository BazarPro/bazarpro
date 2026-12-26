import { useMemo, useRef, useState } from 'react';
import { Crown, Mail, Phone, ShieldCheck, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useNowPassing } from '../../../hooks/useNowPassing';
import { api } from '../../../lib/api/functions';
import { useOptionalQuery, useQuery, useQueryResult } from '../../../lib/api/react';
import type { Doc, Id, VendorWithCalculations } from '../../../lib/api/types';
import type { HelperPermission } from '../../../shared/constants';
import { resolveEventFeatures } from '../../../shared/eventFeatures';
import type { VolunteerPlan } from '../../../shared/volunteers';
import { helpsOnly, needsRelease } from '../../helpers/volunteerNames';
import { ExcludedBadge } from '../../participation/ExcludedBadge';
import { SellerPayoutChoice } from '../../payouts/SellerPayoutChoice';
import { Button } from '../../ui/button';
import { ConfirmDialog } from '../../ui/confirm-dialog';
import { Notice } from '../../ui/notice';
import { Sheet, SheetClose, SheetContent, SheetTitle } from '../../ui/sheet';
import { Skeleton } from '../../ui/skeleton';
import { WalkInBadge } from '../../walkIn/WalkInBadge';
import { SellerInitials } from '../SellerInitials';
import { SellerNumberBadge } from '../SellerNumberBadge';
import { SellerPrintMenu } from '../SellerPrintMenu';
import {
  HelpSection,
  ItemsSection,
  ParticipationSection,
  SettlementSection,
  StepsSection,
} from './SellerSections';
import { mayWriteNotes, SellerNotesSection, type NoteDrafts } from './SellerNotesSection';
import { countItems, promisedBy, sellerSteps } from './sellerSteps';

const NO_DRAFTS: NoteDrafts = {};

/** The button of the seller's row that shows: the table and the cards of phones both have one */
function rowButton(sellerId: string | null): HTMLElement | undefined {
  if (!sellerId) return;
  const rows = document.querySelectorAll<HTMLElement>(
    `[data-seller-trigger="${CSS.escape(sellerId)}"]`
  );
  return [...rows].find((row) => row.getClientRects().length > 0);
}

/**
 * Everything about one seller at the bazaar next to the list (#432): what is open, items,
 * fees, settlement, help and notes. It reads only; accepting, giving back and paying out stay
 * on their page. Amounts and the status are the settlement's own.
 */
export function SellerDetailsSheet({
  eventId,
  event,
  sellerId,
  onClose,
  vendors,
  plan,
  can,
  onEditRights,
}: {
  eventId: Id<'events'>;
  event?: Doc<'events'> | null;
  /** Whose details are open, or none */
  sellerId: string | null;
  onClose: () => void;
  vendors?: VendorWithCalculations[];
  /** The volunteer plan, for whom may see it */
  plan?: VolunteerPlan;
  can: (permission: HelperPermission) => boolean;
  /** Changes what a helper may do; for the organizer */
  onEditRights?: (vendor: VendorWithCalculations) => void;
}) {
  const { t } = useTranslation('organizer');
  const heading = useRef<HTMLHeadingElement>(null);
  const [drafts, setDrafts] = useState<Record<string, NoteDrafts>>({});
  const [discardOpen, setDiscardOpen] = useState(false);
  // While it slides out it still shows the seller
  const [shownId, setShownId] = useState(sellerId);
  if (sellerId && sellerId !== shownId) setShownId(sellerId);
  const vendor = vendors?.find((candidate) => candidate._id === shownId);
  const written = (shownId && drafts[shownId]) || NO_DRAFTS;

  const close = () => {
    if (written.team || written.seller) setDiscardOpen(true);
    else onClose();
  };

  return (
    <Sheet open={!!sellerId} onOpenChange={(open) => !open && close()}>
      <SheetContent
        aria-describedby={undefined}
        // The name, not the first button: a screen reader says whose details these are
        onOpenAutoFocus={(focus) => {
          focus.preventDefault();
          heading.current?.focus();
        }}
        onCloseAutoFocus={(focus) => {
          focus.preventDefault();
          rowButton(shownId)?.focus({ preventScroll: true });
        }}
        // Its own, larger close button is in the header
        className="w-full gap-0 sm:max-w-md [&>button:last-child]:hidden"
      >
        <div className="flex items-start gap-3 border-b px-5 pb-4 pt-[calc(1rem+env(safe-area-inset-top))]">
          {vendor && (
            <div className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              {event?.organizerId === vendor._id ? (
                <Crown className="size-5" />
              ) : (
                <SellerInitials name={vendor.name} />
              )}
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-1 self-center">
            <div className="flex flex-wrap items-center gap-1.5">
              <SheetTitle
                ref={heading}
                tabIndex={-1}
                className="text-lg leading-tight outline-none [overflow-wrap:anywhere]"
              >
                {vendor
                  ? vendor.name
                  : t(vendors ? 'sellerDetails.unknown' : 'sellerDetails.loading')}
              </SheetTitle>
              <SellerNumberBadge number={vendor?.sellerNumber} />
              {vendor?.managedByEventId && <WalkInBadge />}
              {vendor?.excluded && <ExcludedBadge exclusion={vendor.excluded} />}
            </div>
            {vendor && can('sellerData') && <Contact vendor={vendor} />}
          </div>
          <SheetClose asChild>
            <Button
              variant="ghost"
              size="icon"
              className="-mr-2 -mt-1 size-11 shrink-0"
              aria-label={t('sellerDetails.close')}
            >
              <X className="size-5" />
            </Button>
          </SheetClose>
        </div>

        {vendor && event ? (
          <Details
            key={vendor._id}
            eventId={eventId}
            event={event}
            vendor={vendor}
            vendors={vendors!}
            plan={plan}
            can={can}
            onEditRights={onEditRights}
            drafts={written}
            onDrafts={(next) => setDrafts((all) => ({ ...all, [vendor._id]: next }))}
          />
        ) : (
          <div className="space-y-3 p-5">
            {vendors ? (
              <Notice>{t('sellerDetails.unknownText')}</Notice>
            ) : (
              <>
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-32 w-full" />
              </>
            )}
          </div>
        )}
        <ConfirmDialog
          open={discardOpen}
          onOpenChange={setDiscardOpen}
          title={t('sellerNote.discardTitle')}
          description={t('sellerNote.discardText')}
          confirmLabel={t('sellerNote.discard')}
          destructive
          onConfirm={() => {
            if (shownId) setDrafts((all) => ({ ...all, [shownId]: NO_DRAFTS }));
            onClose();
          }}
        />
      </SheetContent>
    </Sheet>
  );
}

function Contact({ vendor }: { vendor: VendorWithCalculations }) {
  const mail = vendor.email ?? vendor.contactEmail;
  if (!mail && !vendor.phone) return null;
  const link = 'inline-flex min-w-0 items-center gap-1.5 hover:text-foreground hover:underline';
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
      {vendor.phone && (
        <a href={`tel:${vendor.phone}`} className={link}>
          <Phone aria-hidden className="size-3.5 shrink-0" /> {vendor.phone}
        </a>
      )}
      {mail && (
        <a href={`mailto:${mail}`} className={link}>
          <Mail aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 break-all">{mail}</span>
        </a>
      )}
    </div>
  );
}

function Details({
  eventId,
  event,
  vendor,
  vendors,
  plan,
  can,
  onEditRights,
  drafts,
  onDrafts,
}: {
  eventId: Id<'events'>;
  event: Doc<'events'>;
  vendor: VendorWithCalculations;
  vendors: VendorWithCalculations[];
  plan?: VolunteerPlan;
  can: (permission: HelperPermission) => boolean;
  onEditRights?: (vendor: VendorWithCalculations) => void;
  drafts: NoteDrafts;
  onDrafts: (drafts: NoteDrafts) => void;
}) {
  const { t } = useTranslation('organizer');
  const products = useQuery(api.eventProducts.getProductsForEventManagement, { eventId });
  const notes = useQueryResult(api.sellerNotes.listForEvent, { eventId });
  const payoutChoice = useOptionalQuery(
    api.payouts.getForSeller,
    can('payout') && resolveEventFeatures(event).bankTransfer
      ? { eventId, sellerId: vendor._id }
      : 'skip'
  );
  const now = useNowPassing([event.endDate]);
  const own = useMemo(
    () => products?.filter((product) => product.vendorId === vendor._id),
    [products, vendor._id]
  );
  const items = useMemo(() => countItems(own ?? []), [own]);

  // Nothing about items, money or notes: these belong to who sells
  const onlyHelps = helpsOnly(vendor);
  const base = `/events/view/${eventId}`;
  const itemsPath = `${base}/products?vendor=${encodeURIComponent(vendor._id)}`;
  const paths = {
    items: itemsPath,
    settlement: `${itemsPath}&mode=payout`,
    plan: `${base}/volunteers`,
  };
  const openShifts = plan
    ? promisedBy(plan, vendor._id)
        .filter(({ entry, task }) => needsRelease(entry, task, vendors, event.organizerId))
        .map(({ entry, task }) => ({ id: entry.id, title: task.title }))
    : [];

  return (
    <>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain">
        {own ? (
          <>
            <StepsSection
              steps={sellerSteps(vendor, items, now >= event.endDate)}
              shifts={openShifts}
              vendor={vendor}
              can={can}
              paths={paths}
            />
            {!onlyHelps && <ItemsSection items={items} />}
          </>
        ) : (
          <div className="p-5">
            <Skeleton className="h-32 w-full" />
          </div>
        )}
        {!onlyHelps && (
          <SettlementSection
            vendor={vendor}
            soldCount={items.sold}
            path={can('payout') ? paths.settlement : undefined}
          >
            {payoutChoice && !vendor.paid && (
              <SellerPayoutChoice
                eventId={eventId}
                sellerId={vendor._id}
                name={vendor.name ?? t('settle.seller')}
                choice={payoutChoice}
              />
            )}
          </SettlementSection>
        )}
        <ParticipationSection vendor={vendor} isOwner={event.organizerId === vendor._id} />
        {plan && plan.tasks.length > 0 && (
          <HelpSection
            vendor={vendor}
            plan={plan}
            vendors={vendors}
            ownerId={event.organizerId}
            path={paths.plan}
          />
        )}
        {/* Not without what is there already: a new text must not hide it */}
        {notes.value && !onlyHelps && (
          <SellerNotesSection
            eventId={eventId}
            canWrite={mayWriteNotes(can)}
            vendor={vendor}
            notes={notes.value.find((entry) => entry.sellerId === vendor._id)}
            drafts={drafts}
            onDraft={(audience, draft) => onDrafts({ ...drafts, [audience]: draft })}
          />
        )}
      </div>
      <div className="flex gap-2 border-t px-5 empty:hidden pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
        {onlyHelps ? (
          onEditRights && (
            <Button variant="outline" className="flex-1" onClick={() => onEditRights(vendor)}>
              <ShieldCheck className="size-4" /> {t('sellers.editPermissions')}
            </Button>
          )
        ) : (
          <>
            <Button asChild className="flex-1">
              <Link to={paths.items}>{t('sellerDetails.manageItems')}</Link>
            </Button>
            <SellerPrintMenu
              eventId={eventId}
              event={event}
              seller={vendor}
              items={own ?? []}
              vendors={vendors}
            />
          </>
        )}
      </div>
    </>
  );
}
