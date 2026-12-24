import { Crown, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Id } from '../../lib/api/types';
import { OpenInvitations } from '../invitations/OpenInvitations';
import { SellerNumberBadge } from '../sellers/SellerNumberBadge';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { UserAvatar } from '../ui/user-avatar';
import type { HelperAction } from './HelperRoleDialog';
import { HelperRoles } from './HelperRoles';
import type { Helper } from './volunteerNames';

/** The helpers of the bazaar: their tasks, and what each may do in the app. */
export function VolunteerTeam({
  eventId,
  helpers,
  filtered,
  onRights,
}: {
  eventId: Id<'events'>;
  helpers: Helper[];
  /** The list is filtered: empty does not mean that nobody helps */
  filtered: boolean;
  onRights: (action: HelperAction) => void;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  return (
    <>
      <section
        aria-label={t('helpers')}
        className="overflow-hidden rounded-xl border bg-card shadow-xs"
      >
        <div className="border-b bg-muted/50 px-4 py-2.5 sm:px-5">
          <h2 className="font-sans text-sm font-semibold">{t('helpers')}</h2>
          <p className="text-xs text-muted-foreground">{t('teamHint')}</p>
        </div>
        {helpers.length === 0 ? (
          <p className="p-8 text-center text-sm italic text-muted-foreground">
            {t(filtered ? 'noneForFilter' : 'noTeam')}
          </p>
        ) : (
          <ul className="divide-y">
            {helpers.map((helper) => (
              <li key={helper.key}>
                <HelperRow helper={helper} onRights={onRights} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <OpenInvitations eventId={eventId} helpersOnly />
    </>
  );
}

function HelperRow({
  helper: { name, vendor, owner, tasks },
  onRights,
}: {
  helper: Helper;
  onRights: (action: HelperAction) => void;
}) {
  const { t } = useTranslation('events', { keyPrefix: 'volunteers' });
  // Rights need an account; the owner has them all
  const editable = vendor && !vendor.managedByEventId && !owner ? vendor : undefined;
  return (
    <div className="flex items-center gap-3 px-4 py-3 text-sm sm:px-5">
      <UserAvatar name={name} />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="break-words font-medium">{name}</span>
          <SellerNumberBadge number={vendor?.sellerNumber} />
          {owner && (
            <Badge className="gap-1">
              <Crown /> {t('owner')}
            </Badge>
          )}
          {!vendor && <Badge variant="outline">{t('noAccount')}</Badge>}
        </div>
        <HelperRoles vendor={vendor} tasks={tasks} />
      </div>
      {editable && (
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          aria-label={t('rightsFor', { name })}
          onClick={() =>
            onRights({ mode: editable.ownPermissions ? 'edit' : 'add', vendor: editable })
          }
        >
          <ShieldCheck />
          {t(editable.ownPermissions ? 'changeRights' : 'giveRightsShort')}
        </Button>
      )}
    </div>
  );
}
