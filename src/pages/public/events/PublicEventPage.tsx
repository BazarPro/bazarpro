import { EmptyState } from '../../../components/ui/empty-state';
import { pictureSources } from '../../../lib/pictures';
import { usePublicQuery } from '../../../hooks/usePublicQuery';
import { Suspense, useEffect, useState } from 'react';
import { Skeleton } from '../../../components/ui/skeleton';
import {
  ArrowRight,
  Ban,
  CalendarClock,
  Check,
  Clock,
  EyeOff,
  Inbox,
  MapPin,
  Plus,
  Tag,
  Users,
  KeyRound,
} from 'lucide-react';
import { eventApproval } from '../../../lib/eventApproval';
import { useMutation, useQuery, useAuthState } from '../../../lib/api/react';
import { api } from '../../../lib/api/functions';

import { Button } from '../../../components/ui/button';
import { Badge } from '../../../components/ui/badge';
import type { Id } from '../../../lib/api/types';
import { lazyDialog, lazyPart, visitorPage, visitorPart } from '../../../lib/lazyPage';
import { EventHero } from '../../../components/EventHero';
import { EventPageSidebar } from '../../organizer/events/components/EventPageSidebar';
import { EventProductPreview } from '../../../components/events/EventProductPreview';
import { ConditionFacts } from '../../../components/events/SellerConditions';
import { Seo } from '../../../components/seo/Seo';
import {
  buildSeoDescription,
  DEFAULT_SEO_IMAGE,
  formatDateRange,
  toAbsoluteUrl,
} from '../../../lib/seo';
import { eventJsonLd, eventTown, formatEventPlace } from '../../../shared/eventJsonLd';
import { BackButton } from '../../../components/navigation/BackButton';
import { EventLoginHint } from '../../../components/events/EventLoginHint';
import { ShareButtons } from '../../../components/ui/shareButtons';
import { PageSkeleton } from '../../../components/ui/loading';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AdminModerationBox } from '../../../components/moderation/LazyAdminModerationBox';
import { ModerationNotice } from '../../../components/moderation/ModerationNotice';
import { ReportButton } from '../../../components/moderation/ReportDialog';
import { Footer } from '../../../components/layout/Footer';
import { MadeWithBazarPro } from '../../../components/events/MadeWithBazarPro';
import type { StoredEventFeatures } from '../../../shared/eventFeatures';
import { useInstanceConfig } from '../../../hooks/useInstanceConfig';
import { useRegistrationOpen } from '../../../hooks/useFeatureFlags';
import { loginPath } from '../../../lib/loginRedirect';
import { useTranslation } from 'react-i18next';
import { eventCategoryNames } from '../../../i18n/categories';
import { useServiceLabel } from '../../../i18n/services';
import { useNowPassing } from '../../../hooks/useNowPassing';
import { registrationTimes, resolveEventFeatures } from '../../../shared/eventFeatures';
import { whenLabel } from '../../../lib/eventWhen';
import { describeRegistration } from '../../../components/participation/registrationText';
import { eventPhase } from '../../../shared/eventPhase';
import { publication } from '../../../lib/publication';
import { Notice } from '../../../components/ui/notice';
import { isPending, STATUS_LOOK } from '../../../components/applications/applicationStatus';
import { RegionMapLink } from '../../../components/events/RegionMap';
import { myBazaarPath, settingOfHash } from '../../../lib/myBazaarPath';

// The Markdown parser is a third of the page: it loads at once, but the page does not wait
const loadMarkdown = () => import('../../../components/markdown/SafeMarkdown');
const SafeMarkdown = visitorPage(loadMarkdown, 'SafeMarkdown', /./);

const EventRegistrationDialog = lazyDialog(
  () => import('../../../components/events/EventRegistrationDialog'),
  'EventRegistrationDialog'
);
// Only for bazaars with documents
const DocumentList = lazyPart(
  () => import('../../../components/documents/DocumentList'),
  'DocumentList'
);

const PostRegistrationSuccessDialog = lazyDialog(
  () => import('../../../components/events/PostRegistrationSuccessDialog'),
  'PostRegistrationSuccessDialog'
);

// Only for bazaars with time slots or further dates
const EventSchedule = visitorPart(
  () => import('../../../components/slots/EventSchedule'),
  'EventSchedule'
);
// Only for bazaars whose team chooses its sellers
const MyApplication = lazyPart(
  () => import('../../../components/applications/MyApplication'),
  'MyApplication'
);

/** For sellers and helpers: to the messages of the team and what they set for this bazaar */
function MailboxButton({
  eventId,
  unread,
  outline,
}: {
  eventId: string;
  unread: number;
  /** Beside the button to join, which comes first */
  outline?: boolean;
}) {
  const { t } = useTranslation('events');
  return (
    <Button
      asChild
      size="lg"
      variant={outline ? 'outline' : 'default'}
      className={
        outline
          ? 'border-white/40 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20 hover:text-white'
          : undefined
      }
    >
      <Link to={myBazaarPath(eventId)}>
        <Inbox className="h-4 w-4" />
        {t('inbox.open.page')}
        {unread > 0 && (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-xs font-semibold text-destructive-foreground tabular-nums">
            {unread}
            <span className="sr-only"> {t('inbox.new', { count: unread })}</span>
          </span>
        )}
      </Link>
    </Button>
  );
}

/**
 *  Main Landingpage for a Public Event
 */

interface PublicEventLandingProps {
  eventId: string | null;
  onNavigate: (page: string, state?: unknown) => void;
}

export function PublicEventLanding({ eventId, onNavigate }: PublicEventLandingProps) {
  const { isAuthenticated, isLoading: authLoading } = useAuthState();
  const registrationOpen = useRegistrationOpen();
  const [showRegistrationDialog, setShowRegistrationDialog] = useState(false);
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);
  const navigate = useNavigate();
  const { brand, isSingle } = useInstanceConfig();
  const { t } = useTranslation(['events', 'common']);
  const serviceLabel = useServiceLabel();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const event = usePublicQuery(
    api.events.getPublicEventForViewer,
    eventId ? { id: eventId as Id<'events'> } : 'skip'
  );
  const categoryList = usePublicQuery(api.categories.getAllCategories, {});
  const coverImageUrls = usePublicQuery(
    api.products.getImageUrls,
    event?.coverImage ? { storageIds: [event.coverImage] } : 'skip'
  );
  const sellerNumber = useQuery(
    api.sellerNumbers.getMySellerNumber,
    isAuthenticated && eventId ? { eventId: eventId as Id<'events'> } : 'skip'
  );
  const isSeller = useQuery(
    api.eventSeller.isEventSellerForEvent,
    eventId ? { eventId: eventId as Id<'events'> } : 'skip'
  );
  const exclusion = useQuery(
    api.eventExclusions.getMine,
    isAuthenticated && eventId ? { eventId: eventId as Id<'events'> } : 'skip'
  );
  // Organizer and helpers join as sellers at any time, also while the registration is closed
  const myRoles = useQuery(
    api.eventRoles.getMyRolesForEvent,
    isAuthenticated && eventId ? { eventId: eventId as Id<'events'> } : 'skip'
  );
  const isTeam = !!myRoles?.some((role) => role === 'organizer' || role === 'coorganizer');
  // Helpers need not sell (#471): they get their way to the team, and may start to sell here
  const isHelper = !!myRoles?.includes('coorganizer');
  // Where the team chooses its sellers (#419): the own application, or an invitation
  const mine = useQuery(
    api.eventApplications.getMine,
    isAuthenticated && event && resolveEventFeatures(event).applications
      ? { eventId: event._id }
      : 'skip'
  );
  const application = !isSeller && isPending(mine?.status) ? mine.status : undefined;
  // What the team wrote and the own settings are on a page of their own
  const takesPart = !!isSeller || isHelper;
  const newMessages =
    useQuery(api.broadcasts.getMyUnreadMessages, takesPart ? {} : 'skip')?.[eventId as Id<'events'>]
      ?.count ?? 0;
  // Read here, e.g. from the mail: the marker at "Basare" goes
  const markSeen = useMutation(api.notifications.markNoticesSeen);
  const unreadNotices = useQuery(
    api.notifications.getUnreadNoticeCounts,
    isAuthenticated ? {} : 'skip'
  );
  // Excluded, or the answer to an application
  const unreadNotice = (!!exclusion || !!mine?.status) && (unreadNotices?.participation ?? 0) > 0;
  useEffect(() => {
    if (!unreadNotice || !eventId) return;
    void markSeen({ area: 'participation', eventId: eventId as Id<'events'> }).catch(() => {});
  }, [unreadNotice, eventId, markSeen]);

  const currentPage = location.pathname;

  // Mails sent before the settings had a page of their own lead here
  const linkedSetting = settingOfHash(location.hash);
  useEffect(() => {
    if (!takesPart || !linkedSetting || !eventId) return;
    navigate(myBazaarPath(eventId, linkedSetting), { replace: true });
  }, [takesPart, linkedSetting, eventId, navigate]);

  // Joined by an invitation a moment ago: the next step opens here, once
  const justJoined = !!(location.state as { justJoined?: boolean } | null)?.justJoined;
  useEffect(() => {
    if (!justJoined || !isSeller) return;
    setShowSuccessDialog(true);
    navigate({ pathname: location.pathname, search: location.search }, { replace: true });
  }, [justJoined, isSeller, location.pathname, location.search, navigate]);

  // After signing up to join, the page opens the join dialog once. The URL parameter is
  // taken away at once, so a reload does not open the dialog again.
  const [joinDialogRequested, setJoinDialogRequested] = useState(false);
  useEffect(() => {
    if (searchParams.get('openJoinDialog') !== '1') return;
    setJoinDialogRequested(true);
    const nextSearchParams = new URLSearchParams(searchParams);
    nextSearchParams.delete('openJoinDialog');
    const nextSearch = nextSearchParams.toString();
    navigate(
      {
        pathname: location.pathname,
        search: nextSearch ? `?${nextSearch}` : '',
      },
      { replace: true }
    );
  }, [location.pathname, navigate, searchParams]);

  useEffect(() => {
    if (!joinDialogRequested || !event || !isAuthenticated) return;
    if (isSeller === undefined) return;
    setJoinDialogRequested(false);

    if (isSeller) {
      onNavigate('my-products', { eventSelectEventId: event._id });
      return;
    }

    setShowRegistrationDialog(true);
  }, [event, isAuthenticated, isSeller, joinDialogRequested, onNavigate]);
  // Start and end show without a reload; the event data does not change then
  // The registration opens and closes the same way
  const now = useNowPassing([
    event?.publishAt,
    event?.startDate,
    event?.endDate,
    ...(event ? registrationTimes(event) : []),
  ]);

  if (!eventId) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Seo title={t('page.notFoundTitle', { brand })} noIndex={true} />
        <p className="text-muted-foreground">{t('page.noId')}</p>
      </div>
    );
  }

  // While the session loads the answer is that of a visitor; it follows once it is known
  if (event === undefined || (!event && authLoading)) {
    return (
      <>
        <Seo title={t('page.loadingTitle', { brand })} />
        <PageSkeleton variant="detail" className="px-4 py-8" />
      </>
    );
  }

  if (!event) {
    return (
      <div className="container mx-auto px-4 py-20">
        <Seo title={t('page.notFoundTitle', { brand })} noIndex={true} />
        <EmptyState title={t('page.notFound')}>
          {!isAuthenticated && <EventLoginHint />}
          <Button onClick={() => navigate('/')}>{t('offers.backHome')}</Button>
        </EmptyState>
      </div>
    );
  }

  const coverImageUrl = coverImageUrls?.[0];
  const dateRange = formatDateRange(event.startDate, event.endDate);
  const description = buildSeoDescription(
    event.description,
    t('page.seoFallback', { location: eventTown(event), date: dateRange })
  );
  const canonical = `/public-events/${event._id}`;
  const canonicalUrl = toAbsoluteUrl(canonical) ?? canonical;
  const jsonLd = eventJsonLd({
    ...event,
    description,
    url: canonicalUrl,
    image: coverImageUrl ?? toAbsoluteUrl(DEFAULT_SEO_IMAGE) ?? DEFAULT_SEO_IMAGE,
  });

  // Only its team gets to see the page then
  const unpublished = publication(event, now) !== 'published';
  const features = resolveEventFeatures(event);
  const phase = eventPhase(event, now);
  const isPast = phase === 'ended';
  const status = whenLabel(event, now, phase === 'running');
  const registration = describeRegistration(
    event,
    now,
    isTeam ? 'team' : mine?.invited ? 'listed' : undefined
  );
  const closedText = registration.blocked;
  const StatusIcon = application ? STATUS_LOOK[application].icon : Clock;

  const handleJoinAsVendor = async () => {
    if (isPast) return;

    if (!isAuthenticated) {
      if (registrationOpen) {
        onNavigate(`register?joinEventId=${encodeURIComponent(event._id)}`);
      } else {
        // Without registration only an existing account can join: back here after logging in
        navigate(loginPath(`/public-events/${event._id}?openJoinDialog=1`));
      }
      return;
    }

    if (isSeller) {
      onNavigate('my-products', { eventSelectEventId: event._id });
      return;
    }

    setShowRegistrationDialog(true);
  };

  return (
    <div>
      <Seo
        title={`${event.title} in ${eventTown(event)} | ${brand}`}
        description={description}
        canonical={canonical}
        image={coverImageUrl}
        jsonLd={jsonLd}
        jsonLdId={`event-jsonld-${event._id}`}
        noIndex={event.visibility !== 'public'}
      />

      <div className="flex items-center justify-between mb-6 max-w-5xl mx-auto">
        {/* On a self-hosted instance this page is the start page: nothing to go back to */}
        {isSingle ? <span /> : <BackButton variant="ghost" />}
        <ShareButtons url={currentPage} title={event.title} variant="ghost" />
      </div>

      <div className="max-w-5xl mx-auto">
        {unpublished && (
          <Notice icon={EyeOff} title={t('page.previewTitle')} className="mb-6">
            {t('page.previewText')}
          </Notice>
        )}
        <EventHero
          title={event.title}
          coverImage={event.coverImage}
          startDate={event.startDate}
          endDate={event.endDate}
          location={formatEventPlace(event)}
          isPast={isPast}
          status={status}
          maxHeightClassName="min-h-[340px] md:min-h-[400px]"
        >
          {isSeller ? (
            <div className="flex flex-col gap-3 md:items-end">
              {exclusion && !isPast ? (
                // Excluded with items handed in: still here for the return
                <span className="inline-flex items-center gap-1.5 self-start whitespace-nowrap rounded-full bg-white/15 px-3 py-1.5 text-sm font-medium text-white backdrop-blur-sm md:self-end">
                  <Ban className="h-4 w-4" />
                  {t('page.excluded')}
                  {sellerNumber
                    ? ` · ${t('common:sellerNumberShort', { number: sellerNumber })}`
                    : ''}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 self-start whitespace-nowrap rounded-full bg-success-soft px-3 py-1.5 text-sm font-medium text-success-soft-foreground md:self-end">
                  <Check className="h-4 w-4" />
                  {isPast ? t('page.soldHere') : t('page.sellingHere')}
                  {sellerNumber
                    ? ` · ${t('common:sellerNumberShort', { number: sellerNumber })}`
                    : ''}
                </span>
              )}
              <div className="flex flex-col gap-3 sm:flex-row lg:justify-end">
                <MailboxButton eventId={event._id} unread={newMessages} />
                {!isPast && (
                  <Button
                    size="lg"
                    variant="outline"
                    className="border-white/40 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20 hover:text-white"
                    // Only the filter on this bazaar; editing its items is a step of its own there
                    onClick={() => onNavigate('my-products', { filterEvent: event._id })}
                  >
                    {t('page.myProducts')}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          ) : isPast ? null : exclusion || (closedText && !application) ? (
            // Who cannot join learns why, instead of a button that only fails
            <span className="inline-flex items-start gap-1.5 self-start rounded-2xl bg-white/15 px-3 py-1.5 text-sm font-medium text-white backdrop-blur-sm">
              {exclusion ? (
                <Ban className="mt-0.5 h-4 w-4 shrink-0" />
              ) : registration.invitationHelps ? (
                <Clock className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <Users className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              {exclusion ? t('page.excluded') : closedText}
            </span>
          ) : application ? (
            <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-white/15 px-3 py-1.5 text-sm font-medium text-white backdrop-blur-sm">
              <StatusIcon className="h-4 w-4 shrink-0" />
              {t(`application.badge.${application}`)}
            </span>
          ) : (
            <div className="flex flex-col items-start gap-2 md:items-end">
              {isHelper && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-success-soft px-3 py-1.5 text-sm font-medium text-success-soft-foreground">
                    <Check className="h-4 w-4" />
                    {t('helping.badge')}
                  </span>
                  <MailboxButton eventId={event._id} unread={newMessages} outline />
                </div>
              )}
              <Button
                size="lg"
                // Wraps with large text instead of running out of the picture
                className="h-auto min-h-11 whitespace-normal"
                onClick={handleJoinAsVendor}
              >
                <Plus className="mr-2 h-5 w-5" />
                {t(registration.applies ? 'application.applyLong' : 'page.join')}
              </Button>
              {/* How long and how many: who hesitates sees it is worth hurrying */}
              {(registration.until ||
                registration.spots ||
                registration.applies ||
                registration.region ||
                event.accessCode) && (
                <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-white/85 md:justify-end">
                  {registration.until && (
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarClock className="h-3.5 w-3.5" />
                      {registration.until}
                    </span>
                  )}
                  {registration.spots && (
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" />
                      {registration.spots}
                    </span>
                  )}
                  {registration.applies && (
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" />
                      {registration.applies}
                    </span>
                  )}
                  {event.accessCode && (
                    <span className="inline-flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5" />
                      {t('page.needsCode')}
                    </span>
                  )}
                  {registration.region && (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5" />
                      <RegionMapLink
                        image={event.regionMapImage}
                        codes={registration.regionCodes}
                        className="text-white"
                      >
                        {registration.region}
                      </RegionMapLink>
                    </span>
                  )}
                </p>
              )}
            </div>
          )}
        </EventHero>

        <div className="mb-6 space-y-4 empty:hidden">
          <ModerationNotice moderation={event.moderation} target="event" />
          <AdminModerationBox
            target={{
              type: 'event',
              id: event._id,
              label: event.title,
              hidden: !!event.moderation,
              pending: eventApproval(event) === 'pending',
            }}
          />
        </div>

        {exclusion && !isPast && (
          <div className="mb-6 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
            <p className="font-medium">{t('join.excluded')}</p>
            {exclusion.reason && (
              <p className="mt-1 text-muted-foreground">
                {t('join.excludedReason', { reason: exclusion.reason })}
              </p>
            )}
            {isSeller && <p className="mt-1 text-muted-foreground">{t('join.excludedHandedIn')}</p>}
          </div>
        )}
        {application && !exclusion && !isPast && (
          <div className="mb-6">
            <MyApplication event={event} status={application} answer={mine?.answer} />
          </div>
        )}
        {!exclusion && closedText && !application && !isSeller && !isPast && (
          <p className="mb-6 rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
            {closedText}. {registration.hint}
          </p>
        )}

        {event.visibility === 'approved' && !isSeller && !isTeam && !application && !isPast && (
          <p className="mb-6 rounded-lg border bg-muted/40 p-4 text-sm text-muted-foreground">
            {t('page.linkOnlyHint')}
          </p>
        )}

        {/* The conditions in a few words; the sidebar has them in full */}
        {!isPast && (
          <div className="mb-6">
            <ConditionFacts event={event} detailsId="seller-conditions" />
          </div>
        )}

        <EventProductPreview
          eventId={event._id}
          comingSoon={phase === 'running' && features.publicCatalog}
        />

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="md:col-span-2 space-y-6">
            <div className="bg-card rounded-xl border p-5 sm:p-6">
              <Suspense fallback={<Skeleton className="h-40 w-full" />}>
                <SafeMarkdown
                  content={event.description}
                  className="text-foreground/90 leading-7 
                    [&_p]:mb-5 [&_p:last-child]:mb-0 
                    [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:mb-5 [&_ol]:mb-5 [&_li]:ml-5 [&_li]:mb-2
                    [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:mt-8 [&_h1]:mb-4 
                    [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:mt-8 [&_h2]:mb-3 
                    [&_h3]:text-lg [&_h3]:font-medium [&_h3]:mt-6 [&_h3]:mb-3 
                    [&_hr]:my-8 [&_hr]:border-border/60
                    [&_strong]:font-semibold [&_strong]:text-foreground"
                />
              </Suspense>
              {/* What is sold and what else there is, under the text that tells about it */}
              <dl className="mt-6 grid gap-4 border-t pt-5 sm:grid-cols-2">
                <div>
                  <dt className="mb-2 text-sm font-semibold text-muted-foreground">
                    {t('page.categories')}
                  </dt>
                  <dd className="flex flex-wrap gap-1.5">
                    {(
                      eventCategoryNames(event.categories, categoryList) ?? event.categoryLabels
                    )?.map((category: string) => (
                      <Badge key={category} variant="secondary">
                        <Tag className="mr-1 h-3 w-3" />
                        {category}
                      </Badge>
                    ))}
                  </dd>
                </div>
                {event.services.length > 0 && (
                  <div>
                    <dt className="mb-2 text-sm font-semibold text-muted-foreground">
                      {t('page.services')}
                    </dt>
                    <dd className="flex flex-wrap gap-1.5">
                      {event.services.map((service: string) => (
                        <Badge key={service} variant="outline">
                          {serviceLabel(service)}
                        </Badge>
                      ))}
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            {event.eventMapImageUrl && (
              <div className="bg-card rounded-xl border p-5 sm:p-6">
                <h2 className="text-lg font-semibold mb-3">{t('page.map')}</h2>
                <a
                  href={event.eventMapImageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block rounded-lg border overflow-hidden hover:opacity-95 transition-opacity"
                >
                  <img
                    loading="lazy"
                    {...pictureSources(event.eventMapImageUrl, '(min-width: 1088px) 700px, 100vw')}
                    alt={t('page.mapAlt', { title: event.title })}
                    className="w-full h-auto object-cover"
                  />
                </a>
              </div>
            )}

            {!!event.documents?.length && (
              <section className="bg-card rounded-xl border p-5 sm:p-6">
                <h2 className="text-lg font-semibold mb-3">{t('page.documents')}</h2>
                <DocumentList documents={event.documents} />
              </section>
            )}
          </div>
          {/* On phones conditions and contact come before the long description */}
          <div className="group/dates space-y-6 max-md:order-first">
            {(features.timeSlots || !!features.extraDates?.length) && (
              <EventSchedule event={event} />
            )}
            <EventPageSidebar
              event={event}
              conditions={event}
              withWhenWhere={false}
              eventId={isSeller ? event._id : undefined}
            />
          </div>
        </div>
        <div className="mt-8 flex justify-end">
          <ReportButton targetType="event" targetId={event._id} label={t('page.report')} />
        </div>

        <EventRegistrationDialog
          open={showRegistrationDialog}
          onOpenChange={setShowRegistrationDialog}
          eventId={event._id}
          eventTitle={event.title}
          hasAccessCode={!!event.accessCode}
          conditions={event}
          onSuccess={() => setShowSuccessDialog(true)}
        />

        <PostRegistrationSuccessDialog
          open={showSuccessDialog}
          onOpenChange={setShowSuccessDialog}
          eventTitle={event.title}
          eventId={event._id}
        />
      </div>
      {/* Impressum, Datenschutz and AGB; the event page is the start page of a self-hosted instance */}
      <div className="mt-16">
        <div className="container mx-auto mb-8 px-4">
          <MadeWithBazarPro
            eventType={(event.features as StoredEventFeatures | undefined)?.eventType}
          />
        </div>
        <Footer />
      </div>
    </div>
  );
}
