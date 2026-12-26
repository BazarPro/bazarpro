import { Notice } from '../../../components/ui/notice';
import { ErrorState } from '../../../components/ui/error-state';
import { CalendarDays, Hash, MailX, MapPin } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { lazyDialog } from '../../../lib/lazyPage';
import { SellerConditions } from '../../../components/events/SellerConditions';
import { Button } from '../../../components/ui/button';
import { PageSkeleton } from '../../../components/ui/loading';
import { usePublicQuery } from '../../../hooks/usePublicQuery';
import { dateLocale } from '../../../i18n/format';
import { api } from '../../../lib/api/functions';
import { useAuthActions, useAuthState, useMutation, useQuery } from '../../../lib/api/react';
import { formatDateTimeDE } from '../../../lib/utils';
import { loginPath } from '../../../lib/loginRedirect';
import { useRegistrationOpen } from '../../../hooks/useFeatureFlags';
import { formatEventPlace } from '../../../shared/eventJsonLd';
import { useChange } from '../../../hooks/useChange';

// With the profile form and its validation: only for those who register
const EventRegistrationDialog = lazyDialog(
  () => import('../../../components/events/EventRegistrationDialog'),
  'EventRegistrationDialog'
);

const HelperInvitationDialog = lazyDialog(
  () => import('../../../components/invitations/HelperInvitationDialog'),
  'HelperInvitationDialog'
);

/** Where the link of an invitation mail leads: the bazaar, then signing in and accepting. */
export function InvitePage() {
  const { t } = useTranslation('events');
  const registrationOpen = useRegistrationOpen();
  const { token = '' } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { isAuthenticated } = useAuthState();
  const { signOut } = useAuthActions();
  const invitation = usePublicQuery(api.eventInvitations.getByToken, { token });
  const viewer = useQuery(api.users.viewer);
  const decline = useMutation(api.eventInvitations.decline);
  const { run, busy: declining } = useChange();
  const [dialogOpen, setDialogOpen] = useState(false);

  const sayNo = async () => {
    await run(async () => {
      await decline({ token });
    });
  };

  if (invitation === undefined) return <PageSkeleton />;

  if (!invitation) {
    return (
      <ErrorState
        icon={MailX}
        title={t('invitation.goneTitle')}
        description={t('invitation.goneText')}
      />
    );
  }

  const {
    event,
    email,
    helper,
    walkIn,
    firstName,
    sellerNumber,
    sellerNumberUntil,
    feeGroup,
    declined,
  } = invitation;
  const here = `/invite/${encodeURIComponent(token)}`;
  const place = formatEventPlace(event);
  const wrongAccount =
    isAuthenticated && !!viewer && viewer.email?.toLowerCase() !== email.toLowerCase();

  return (
    <div className="mx-auto max-w-lg space-y-5 rounded-xl border bg-card p-6 sm:p-8">
      <div className="space-y-2">
        <p className="text-sm font-medium text-primary">
          {firstName ? t('invitation.headingName', { name: firstName }) : t('invitation.heading')}
        </p>
        <h1 className="break-words text-2xl font-semibold">{event.title}</h1>
        <p>
          {t(
            helper ? 'invitation.asHelper' : walkIn ? 'invitation.asWalkIn' : 'invitation.asSeller'
          )}
        </p>
      </div>
      <ul className="space-y-2 text-sm">
        <li className="flex items-start gap-2">
          <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          {new Date(event.startDate).toLocaleString(dateLocale(), {
            dateStyle: 'full',
            timeStyle: 'short',
          })}
        </li>
        {place && (
          <li className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 break-words">{place}</span>
          </li>
        )}
      </ul>
      {sellerNumber !== undefined && (
        <Notice icon={Hash} title={t('invitation.number', { number: sellerNumber })}>
          {sellerNumberUntil !== undefined && (
            <p>{t('invitation.numberUntil', { date: formatDateTimeDE(sellerNumberUntil) })}</p>
          )}
          {feeGroup && <p>{t('invitation.feeGroup', { group: feeGroup })}</p>}
        </Notice>
      )}
      {!helper && <SellerConditions event={event} className="rounded-lg border bg-muted/30 p-4" />}

      {wrongAccount ? (
        <Notice
          variant="warning"
          action={
            <Button variant="outline" onClick={() => void signOut()}>
              {t('invitation.logout')}
            </Button>
          }
        >
          {t('invitation.otherAccount', { account: viewer.email ?? '', email })}
        </Notice>
      ) : isAuthenticated ? (
        <Button className="w-full" size="lg" onClick={() => setDialogOpen(true)}>
          {t('invitation.accept')}
        </Button>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {registrationOpen
              ? t('invitation.sentTo', { email })
              : t('invitation.registrationClosed')}
          </p>
          {registrationOpen && (
            <Button asChild className="w-full" size="lg">
              <Link
                to={`/register?redirect=${encodeURIComponent(here)}&email=${encodeURIComponent(email)}`}
              >
                {t('invitation.register')}
              </Link>
            </Button>
          )}
          <Button
            asChild
            variant={registrationOpen ? 'outline' : 'default'}
            size={registrationOpen ? 'default' : 'lg'}
            className="w-full"
          >
            <Link to={loginPath(here)}>{t('invitation.login')}</Link>
          </Button>
        </div>
      )}

      {!helper &&
        (declined ? (
          <p role="status" className="text-center text-sm text-muted-foreground">
            {t('invitation.declined')}
          </p>
        ) : (
          <Button
            variant="ghost"
            className="w-full text-muted-foreground"
            loading={declining}
            disabled={declining}
            onClick={() => void sayNo()}
          >
            {t('invitation.decline')}
          </Button>
        ))}

      {helper ? (
        <HelperInvitationDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          eventId={event._id}
          eventTitle={event.title}
          invitation={token}
          onSuccess={() => navigate(`/events/view/${event._id}`)}
        />
      ) : (
        <EventRegistrationDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          eventId={event._id}
          eventTitle={event.title}
          hasAccessCode={false}
          invitation={token}
          // The bazaar decided on their group when it recorded them
          assignedFeeGroup={!!feeGroup || walkIn}
          conditions={event}
          // The page of the bazaar goes on with what the organizer says and the next step
          onSuccess={() => navigate(`/public-events/${event._id}`, { state: { justJoined: true } })}
        />
      )}
    </div>
  );
}
