import { useState } from 'react';
import {
  Ban,
  Mail,
  MoreHorizontal,
  Pencil,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import {
  HelperRoleDialog,
  type HelperAction,
} from '../../../../../components/helpers/HelperRoleDialog';
import { helpsOnly } from '../../../../../components/helpers/volunteerNames';
import { InviteDialog } from '../../../../../components/invitations/InviteDialog';
import { ExclusionDialog } from '../../../../../components/participation/ExclusionDialog';
import { FeeGroupSubMenu } from '../../../../../components/sellers/FeeGroupBadge';
import { Button } from '../../../../../components/ui/button';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../../components/ui/dropdown-menu';
import { WalkInSellerDialog } from '../../../../../components/walkIn/WalkInSellerDialog';
import { useChange } from '../../../../../hooks/useChange';
import { api } from '../../../../../lib/api/functions';
import { useMutation } from '../../../../../lib/api/react';
import type { VendorWithCalculations } from '../../../../../lib/api/types';
import { sellersPath } from '../../../../../lib/sellerPath';
import type { ItemCounts } from '../../../../../components/sellers/details/sellerSteps';
import type { Inventory } from '../components/useInventory';

type OpenDialog = 'details' | 'invite' | 'delete' | 'exclude' | null;

/** What is rarely done with a seller: details, helper rights, fee group, taking them out */
export function SellerMenu({
  inventory,
  vendor,
  items,
}: {
  inventory: Inventory;
  vendor: VendorWithCalculations;
  items: ItemCounts;
}) {
  const { t } = useTranslation('organizer');
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [helperAction, setHelperAction] = useState<HelperAction | null>(null);
  const deleteSeller = useMutation(api.walkInSellers.deleteWalkInSeller);
  const { run, busy } = useChange();
  const { eventId, event, vendors, now, disconnected } = inventory;
  const { can, canLead } = inventory.access;

  const running = !!event && event.endDate >= now;
  const isOwner = event?.organizerId === vendor._id;
  const walkIn = vendor.managedByEventId === eventId;
  const open = !vendor.paid && running;
  // Their details, which nobody else can correct (#473)
  const canEdit =
    walkIn &&
    open &&
    can('intake') &&
    // Without the right to the sellers' data they are only known until the first acceptance
    (can('sellerData') || vendor.detailsRecorded === false);
  // Created twice or by mistake; what the bazaar took in stays
  const canDelete = walkIn && open && can('intake');
  const canInvite = walkIn && running && canLead;
  const hasAccount = !vendor.managedByEventId && !isOwner;
  // Appointing helpers and taking somebody out: organizer only, sellers with an account
  const canHelp = canLead && hasAccount;
  const canExclude = canLead && hasAccount && !helpsOnly(vendor) && !vendor.excluded;
  const canChooseFeeGroup =
    canLead &&
    !vendor.paid &&
    !helpsOnly(vendor) &&
    !!event?.features?.feeGroups?.some((group) => group.assignment !== 'shifts');
  if (!canEdit && !canDelete && !canInvite && !canHelp && !canExclude && !canChooseFeeGroup) {
    return null;
  }
  const close = (next: boolean) => !next && setDialog(null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            aria-label={t('sellers.moreFor', { name: vendor.name })}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-w-xs">
          {canEdit && (
            <DropdownMenuItem disabled={disconnected} onSelect={() => setDialog('details')}>
              <Pencil /> {t('walkIn.edit')}
            </DropdownMenuItem>
          )}
          {canInvite && (
            <DropdownMenuItem disabled={disconnected} onSelect={() => setDialog('invite')}>
              <Mail /> {t('walkIn.invite')}
            </DropdownMenuItem>
          )}
          {canChooseFeeGroup && (
            <FeeGroupSubMenu
              eventId={eventId}
              vendor={vendor}
              groups={event?.features?.feeGroups ?? []}
            />
          )}
          {canHelp && vendor.ownPermissions && (
            <DropdownMenuItem onSelect={() => setHelperAction({ mode: 'edit', vendor })}>
              <SlidersHorizontal /> {t('sellers.editPermissions')}
            </DropdownMenuItem>
          )}
          {canHelp && !vendor.ownPermissions && !vendor.excluded && (
            <DropdownMenuItem onSelect={() => setHelperAction({ mode: 'add', vendor })}>
              <ShieldCheck /> {t('sellers.appointHelper')}
            </DropdownMenuItem>
          )}
          {canDelete && (
            <>
              <DropdownMenuSeparator className="first:hidden" />
              <DropdownMenuItem
                variant="destructive"
                disabled={disconnected || items.accepted > 0}
                onSelect={() => setDialog('delete')}
              >
                <Trash2 />
                <span className="flex flex-col">
                  {t('walkIn.delete')}
                  {items.accepted > 0 && (
                    <span className="text-xs text-muted-foreground">
                      {t('walkIn.deleteHasItems')}
                    </span>
                  )}
                </span>
              </DropdownMenuItem>
            </>
          )}
          {canExclude && (
            <>
              <DropdownMenuSeparator className="first:hidden" />
              {/* Announced items would be lost: the team rejects them first */}
              <DropdownMenuItem
                variant="destructive"
                disabled={!running || items.announced > 0}
                onSelect={() => setDialog('exclude')}
              >
                <Ban />
                <span className="flex flex-col">
                  {t('sellers.exclude')}
                  {items.announced > 0 && (
                    <span className="text-xs text-muted-foreground">
                      {t('sellers.excludeHasItems', { count: items.announced })}
                    </span>
                  )}
                </span>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {canEdit && (
        <WalkInSellerDialog
          eventId={eventId}
          seller={vendor}
          withContact={can('sellerData')}
          open={dialog === 'details'}
          onOpenChange={close}
        />
      )}
      {canInvite && (
        <InviteDialog
          eventId={eventId}
          vendors={vendors ?? []}
          walkIn={vendor}
          open={dialog === 'invite'}
          onOpenChange={close}
        />
      )}
      <ConfirmDialog
        open={dialog === 'delete'}
        onOpenChange={(next) => !busy && close(next)}
        title={t('walkIn.deleteSellerTitle', { name: vendor.name })}
        description={t('walkIn.deleteSellerText')}
        confirmLabel={t('walkIn.delete')}
        destructive
        loading={busy}
        onConfirm={(e) => {
          // Open while deleting, so a double click does not ask twice
          e.preventDefault();
          void run(async () => {
            await deleteSeller({ eventId, sellerId: vendor._id });
            toast.success(t('walkIn.sellerDeleted', { name: vendor.name }));
            navigate(sellersPath(eventId), { replace: true });
          });
        }}
      />
      <ExclusionDialog
        eventId={eventId}
        seller={vendor}
        mode={dialog === 'exclude' ? 'exclude' : null}
        onOpenChange={close}
      />
      <HelperRoleDialog eventId={eventId} action={helperAction} onActionChange={setHelperAction} />
    </>
  );
}
