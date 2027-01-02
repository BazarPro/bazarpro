import { CalendarClock, Mail, Plus, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Doc, VendorWithCalculations } from '../../lib/api/types';
import { InviteDialog } from '../invitations/InviteDialog';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { Notice } from '../ui/notice';
import { PageHeader } from '../ui/page-header';
import { HelperPickerDialog } from './HelperPickerDialog';
import { HelperRoleDialog, type HelperAction } from './HelperRoleDialog';
import { helpersOf } from './volunteerNames';
import { VolunteerTeam } from './VolunteerTeam';

/** The helpers of a bazaar without a volunteer plan: who may do what in the app */
export function HelpersWithoutPlan({
  event,
  vendors,
}: {
  event: Doc<'events'>;
  vendors: VendorWithCalculations[];
}) {
  const { t } = useTranslation('volunteers');
  const { t: tOrganizer } = useTranslation('organizer');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [action, setAction] = useState<HelperAction | null>(null);
  const over = event.endDate < Date.now();
  return (
    <div className="page-wide space-y-6">
      <PageHeader
        title={t('helpers')}
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>
                <Plus /> {t('add')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={over} onSelect={() => setInviteOpen(true)}>
                <Mail /> {t('inviteHelper')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setPickerOpen(true)}>
                <ShieldCheck /> {t('addRights')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
      {!over && (
        <Notice
          icon={CalendarClock}
          title={t('planOffTitle')}
          action={
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-auto min-h-8 max-w-full whitespace-normal"
            >
              <Link to={`/events/view/${event._id}/settings?tab=registration`}>
                {tOrganizer('features.volunteerPlanOpen')}
              </Link>
            </Button>
          }
        >
          {t('planOffText')}
        </Notice>
      )}
      <VolunteerTeam
        eventId={event._id}
        helpers={helpersOf({ entries: [], tasks: [], vendors, ownerId: event.organizerId })}
        filtered={false}
        onRights={setAction}
      />
      <HelperPickerDialog
        vendors={vendors}
        ownerId={event.organizerId}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onPick={(vendor) => {
          setPickerOpen(false);
          setAction({ mode: 'add', vendor });
        }}
      />
      <HelperRoleDialog eventId={event._id} action={action} onActionChange={setAction} />
      <InviteDialog
        eventId={event._id}
        vendors={vendors}
        initialRole="helper"
        open={inviteOpen}
        onOpenChange={setInviteOpen}
      />
    </div>
  );
}
