import { useState } from 'react';
import { sellerPath } from '../../../../lib/sellerPath';
import { Check, EllipsisVertical, Hourglass, Inbox, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { DecisionDialog, type Decision } from '../../../../components/applications/DecisionDialog';
import { EventNotFound } from '../../../../components/events/EventNotFound';
import { spotsLeft } from '../../../../components/participation/registrationText';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { Checkbox } from '../../../../components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu';
import { EmptyState } from '../../../../components/ui/empty-state';
import { PageSkeleton } from '../../../../components/ui/loading';
import { Notice } from '../../../../components/ui/notice';
import { PageHeader } from '../../../../components/ui/page-header';
import { SearchInput } from '../../../../components/ui/search-input';
import { Tabs, TabsList, TabsTrigger } from '../../../../components/ui/tabs';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import type { EventApplication, Id } from '../../../../lib/api/types';
import { formatDateDEShort } from '../../../../lib/utils';
import { resolveEventFeatures } from '../../../../shared/eventFeatures';

type Tab = EventApplication['status'];
const TABS: Tab[] = ['open', 'waiting', 'accepted', 'declined'];

/** What can be decided from each state; whoever has a place is on the page of the sellers */
const DECISIONS: Record<Tab, Decision[]> = {
  open: ['accept', 'wait', 'decline'],
  waiting: ['accept', 'decline'],
  declined: ['accept', 'wait'],
  accepted: [],
};
const ICONS = { accept: Check, wait: Hourglass, decline: X };

/** As many as the server decides at once */
const MAX_CHOSEN = 200;

/** The applications of a bazaar whose team chooses its sellers (#419): one, or many at once. */
export function ApplicationsPage() {
  const { t } = useTranslation('organizer');
  const eventId = useParams().eventId as Id<'events'>;
  const { isLoading, canLead } = useEventAccess(eventId);
  const event = useQuery(api.events.getEvent, canLead ? { id: eventId } : 'skip');
  const list = useQuery(api.eventApplications.list, canLead ? { eventId } : 'skip');
  const [picked, setPicked] = useState<Tab>();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [deciding, setDeciding] = useState<Decision>();
  // Kept while the dialog closes
  const [asked, setAsked] = useState<EventApplication[]>([]);

  if (isLoading) return <PageSkeleton />;
  if (!canLead) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;
  if (event === null) return <EventNotFound />;
  if (!event || !list) return <PageSkeleton />;

  const { applications: active, feeGroups = [] } = resolveEventFeatures(event);
  const settings = `/events/view/${eventId}/settings?tab=registration`;
  const over = event.endDate < Date.now();
  const places = spotsLeft(event);
  const of = (tab: Tab) => list.filter((application) => application.status === tab);
  const waiting = of('waiting').length;
  // What is to do comes first; an empty first tab would look like nothing ever came in
  const tab = picked ?? (of('open').length === 0 && waiting > 0 ? 'waiting' : 'open');
  const query = search.trim().toLowerCase();
  const shown = of(tab).filter(
    (application) =>
      !query ||
      [application.name, application.email, application.zipCode, application.city]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(query))
  );
  const decisions = over ? [] : DECISIONS[tab];
  const selected = shown.filter((application) => chosen.has(application._id));
  const allChosen = shown.length > 0 && selected.length === Math.min(shown.length, MAX_CHOSEN);

  const ask = (decision: Decision, applications: EventApplication[]) => {
    setAsked(applications);
    setDeciding(decision);
  };
  const toggle = (id: string, on: boolean) =>
    setChosen((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const tooMany = (count: number) => places !== undefined && count > places;

  return (
    <div className="page-wide space-y-6 pb-20">
      <PageHeader
        trail={[{ label: t('sellers.title'), to: `/events/view/${eventId}/sellers` }]}
        title={t('applications.title')}
        description={t('applications.intro')}
      />

      {!active && (
        <Notice
          action={
            <Button asChild variant="outline">
              <Link to={settings}>{t('applications.toSettings')}</Link>
            </Button>
          }
        >
          {t('applications.off')}
        </Notice>
      )}
      {active && !over && places !== undefined && (
        <Notice
          variant={places > 0 && waiting > 0 ? 'success' : 'default'}
          title={
            places > 0
              ? t('applications.places', { count: places, limit: event.vendorLimit })
              : t('applications.full', { limit: event.vendorLimit })
          }
          action={
            places === 0 && (
              <Button asChild variant="outline">
                <Link to={settings}>{t('applications.raiseLimit')}</Link>
              </Button>
            )
          }
        >
          {places > 0
            ? waiting > 0
              ? t('applications.refill', { count: waiting })
              : undefined
            : t('applications.fullText')}
        </Notice>
      )}

      {list.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={t('applications.empty')}
          text={active && !over ? t('applications.emptyText') : undefined}
        />
      ) : (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Tabs
              value={tab}
              onValueChange={(value) => {
                setPicked(value as Tab);
                setChosen(new Set());
              }}
              className="w-full min-w-0 sm:w-auto"
            >
              <TabsList className="flex h-auto w-full justify-start overflow-x-auto scroll-edges *:shrink-0">
                {TABS.map((option) => (
                  <TabsTrigger key={option} value={option} className="gap-1.5">
                    {t(`applications.tab.${option}`)}
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {of(option).length}
                    </span>
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <SearchInput
              className="w-full sm:w-72"
              placeholder={t('applications.search')}
              aria-label={t('applications.search')}
              value={search}
              onChange={(change) => setSearch(change.target.value)}
            />
          </div>

          {shown.length === 0 ? (
            <EmptyState title={t(query ? 'regulars.noneShown' : `applications.none.${tab}`)} />
          ) : (
            <div className="overflow-clip rounded-xl border bg-card shadow-xs">
              {decisions.length > 0 && (
                <div className="sticky top-0 z-10 flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-4 py-2 text-sm">
                  <label className="flex cursor-pointer items-center gap-3 font-medium">
                    <Checkbox
                      checked={allChosen ? true : selected.length > 0 ? 'indeterminate' : false}
                      onCheckedChange={() =>
                        setChosen(
                          new Set(allChosen ? [] : shown.slice(0, MAX_CHOSEN).map(({ _id }) => _id))
                        )
                      }
                    />
                    <span aria-live="polite">
                      {selected.length > 0
                        ? t('applications.chosen', { count: selected.length })
                        : t('applications.chooseAll')}
                    </span>
                  </label>
                  {selected.length > 0 && (
                    <span className="flex flex-wrap gap-2 max-sm:w-full sm:ml-auto">
                      {decisions.map((decision) => {
                        const Icon = ICONS[decision];
                        return (
                          <Button
                            key={decision}
                            size="sm"
                            variant={decision === 'accept' ? 'default' : 'outline'}
                            disabled={decision === 'accept' && tooMany(selected.length)}
                            onClick={() => ask(decision, selected)}
                          >
                            <Icon className="size-4 max-sm:hidden" />
                            {t(`applications.${decision}.confirm`)}
                          </Button>
                        );
                      })}
                    </span>
                  )}
                  {decisions.includes('accept') && tooMany(selected.length) && (
                    <p role="status" className="w-full pl-7 text-xs text-warning-soft-foreground">
                      {t('applications.tooMany', { count: places })}
                    </p>
                  )}
                </div>
              )}
              <ul className="divide-y">
                {shown.map((application) => {
                  const name = application.name || application.email || '';
                  const group = feeGroups.find(({ id }) => id === application.feeGroupId);
                  const place = [application.zipCode, application.city].filter(Boolean).join(' ');
                  return (
                    <li
                      key={application._id}
                      data-testid="application"
                      className="flex items-start gap-3 px-4 py-3 text-sm"
                    >
                      {decisions.length > 0 && (
                        <Checkbox
                          className="mt-1"
                          aria-label={t('applications.choose', { name })}
                          checked={chosen.has(application._id)}
                          onCheckedChange={(checked) => toggle(application._id, checked === true)}
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {tab === 'accepted' ? (
                            <Link
                              to={sellerPath(eventId, application.userId)}
                              className="break-words font-medium hover:underline"
                            >
                              {name}
                            </Link>
                          ) : (
                            <span className="break-words font-medium">{name}</span>
                          )}
                          {application.earlier > 0 && (
                            <Badge variant="success">
                              {t('applications.earlier', { count: application.earlier })}
                            </Badge>
                          )}
                          {group && <Badge variant="outline">{group.label}</Badge>}
                        </p>
                        <p className="text-muted-foreground">
                          {application.name && application.email && (
                            <>
                              <span className="break-words max-sm:block max-sm:truncate">
                                {application.email}
                              </span>
                              <span className="max-sm:hidden"> · </span>
                            </>
                          )}
                          {[
                            place,
                            t('applications.since', {
                              date: formatDateDEShort(application.appliedAt),
                            }),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        {application.message && (
                          <p className="whitespace-pre-line break-words">{application.message}</p>
                        )}
                      </div>
                      {decisions.length > 0 && (
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            className="max-sm:size-9 max-sm:p-0"
                            disabled={tooMany(1)}
                            aria-label={t('applications.acceptName', { name })}
                            onClick={() => ask('accept', [application])}
                          >
                            <Check className="size-4" />
                            <span className="max-sm:hidden">
                              {t('applications.accept.confirm')}
                            </span>
                          </Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="text-muted-foreground"
                                aria-label={t('applications.more', { name })}
                              >
                                <EllipsisVertical className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {decisions
                                .filter((decision) => decision !== 'accept')
                                .map((decision) => {
                                  const Icon = ICONS[decision];
                                  return (
                                    <DropdownMenuItem
                                      key={decision}
                                      onSelect={() => ask(decision, [application])}
                                    >
                                      <Icon className="mr-2 size-4" />
                                      {t(`applications.${decision}.confirm`)}
                                    </DropdownMenuItem>
                                  );
                                })}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      )}

      <DecisionDialog
        eventId={eventId}
        decision={deciding}
        applications={asked}
        onClose={() => setDeciding(undefined)}
        onDone={() => setChosen(new Set())}
      />
    </div>
  );
}
