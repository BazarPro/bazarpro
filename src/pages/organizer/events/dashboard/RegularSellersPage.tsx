import { useMemo, useState } from 'react';
import { sellerPath } from '../../../../lib/sellerPath';
import { BellRing, FileSpreadsheet, History, Plus, Users, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { EventNotFound } from '../../../../components/events/EventNotFound';
import { FromEventDialog } from '../../../../components/regulars/FromEventDialog';
import { InvitationPlan } from '../../../../components/regulars/InvitationPlan';
import { SellerImportDialog } from '../../../../components/regulars/SellerImportDialog';
import { spotsLeft } from '../../../../components/participation/registrationText';
import { SellerNumberBadge } from '../../../../components/sellers/SellerNumberBadge';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { ConfirmDialog } from '../../../../components/ui/confirm-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu';
import { EmptyState } from '../../../../components/ui/empty-state';
import { PageSkeleton } from '../../../../components/ui/loading';
import { PageHeader } from '../../../../components/ui/page-header';
import { SearchInput } from '../../../../components/ui/search-input';
import { Tabs, TabsList, TabsTrigger } from '../../../../components/ui/tabs';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { useNowPassing } from '../../../../hooks/useNowPassing';
import { api } from '../../../../lib/api/functions';
import { useMutation, useQuery } from '../../../../lib/api/react';
import type { Id, InvitationListEntry, InvitationStatus } from '../../../../lib/api/types';
import { getUserFacingErrorMessage } from '../../../../lib/errors';
import { formatDateDEShort } from '../../../../lib/utils';
import {
  getRegistrationState,
  registrationTimes,
  resolveEventFeatures,
} from '../../../../shared/eventFeatures';

type Filter = 'all' | 'waiting' | 'invited' | 'joined' | 'declined';
const FILTERS: Filter[] = ['all', 'waiting', 'invited', 'joined', 'declined'];

const BADGES: Record<InvitationStatus, 'outline' | 'info' | 'success' | 'secondary'> = {
  waiting: 'outline',
  invited: 'info',
  joined: 'success',
  left: 'secondary',
  declined: 'secondary',
};

const matches = (filter: Filter, status: InvitationStatus) =>
  filter === 'all' || filter === status || (filter === 'declined' && status === 'left');

const nameOf = (entry: InvitationListEntry) =>
  [entry.firstName, entry.lastName].filter(Boolean).join(' ');

/**
 * The regular sellers of a bazaar: where they come from (a file or an earlier bazaar), when
 * they are invited, and who is in.
 */
export function RegularSellersPage() {
  const { t } = useTranslation('organizer');
  const eventId = useParams().eventId as Id<'events'>;
  const { isLoading, canLead } = useEventAccess(eventId);
  const event = useQuery(api.events.getEvent, canLead ? { id: eventId } : 'skip');
  const list = useQuery(api.invitationLists.get, canLead ? { eventId } : 'skip');
  const myEvents = useQuery(api.events.getMyEvents, canLead ? { includePast: true } : 'skip');
  const remind = useMutation(api.invitationLists.remind);
  const remove = useMutation(api.invitationLists.remove);
  const [dialog, setDialog] = useState<'file' | 'event' | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [reminding, setReminding] = useState(false);
  const [confirmRemind, setConfirmRemind] = useState(false);
  const [removing, setRemoving] = useState<InvitationListEntry | null>(null);

  const now = useNowPassing(event ? registrationTimes(event) : []);

  const feeGroups = useMemo(() => event?.features?.feeGroups ?? [], [event]);
  const others = useMemo(
    () =>
      (myEvents ?? [])
        .filter((other) => other._id !== eventId)
        .sort((a, b) => b.startDate - a.startDate),
    [myEvents, eventId]
  );

  if (isLoading) return <PageSkeleton />;
  if (!canLead) return <div className="p-8 text-center">{t('sellers.noAccess')}</div>;
  if (event === null) return <EventNotFound />;
  if (!event || !list || !myEvents) return <PageSkeleton />;

  const { entries } = list;
  const numbered = resolveEventFeatures(event).labelMark === 'sellerNumber';
  const over = event.endDate < Date.now();
  // Free places the people on the list have not been promised yet
  const left = spotsLeft(event);
  const places =
    left === undefined
      ? undefined
      : Math.max(
          0,
          left - entries.filter(({ status }) => status === 'waiting' || status === 'invited').length
        );
  // Open for everyone from the start: an invitation gives nobody a head start then
  const together = !over && getRegistrationState(event, now).open;
  const counts = Object.fromEntries(
    FILTERS.map((option) => [option, entries.filter((e) => matches(option, e.status)).length])
  ) as Record<Filter, number>;
  const query = search.trim().toLowerCase();
  const shown = entries.filter(
    (entry) =>
      matches(filter, entry.status) &&
      (!query ||
        nameOf(entry).toLowerCase().includes(query) ||
        entry.email.includes(query) ||
        String(entry.sellerNumber ?? '') === query.replace(/^nr\.?\s*/, ''))
  );

  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      toast.success(done);
    } catch (error) {
      toast.error(getUserFacingErrorMessage(error));
    }
  };

  const detail = (entry: InvitationListEntry) =>
    entry.status !== 'invited' || entry.sentAt === undefined
      ? undefined
      : entry.remindedAt !== undefined
        ? t('regulars.remindedAt', { date: formatDateDEShort(entry.remindedAt) })
        : t('regulars.sentAt', { date: formatDateDEShort(entry.sentAt) });

  const sources = (
    <>
      <DropdownMenuItem onSelect={() => setDialog('file')}>
        <FileSpreadsheet className="mr-2 h-4 w-4" /> {t('regulars.fromFile')}
      </DropdownMenuItem>
      {others.length > 0 && (
        <DropdownMenuItem onSelect={() => setDialog('event')}>
          <History className="mr-2 h-4 w-4" /> {t('regulars.fromPast')}
        </DropdownMenuItem>
      )}
    </>
  );

  return (
    <div className="page-wide space-y-6 pb-20">
      <PageHeader
        trail={[{ label: t('sellers.title'), to: `/events/view/${eventId}/sellers` }]}
        title={t('regulars.title')}
        description={t(
          together
            ? numbered
              ? 'regulars.textTogetherNumbered'
              : 'regulars.textTogether'
            : numbered
              ? 'regulars.textNumbered'
              : 'regulars.text'
        )}
        actions={
          entries.length > 0 &&
          !over && (
            <div className="flex gap-2">
              {list.remindable > 0 && (
                <Button variant="outline" onClick={() => setConfirmRemind(true)}>
                  <BellRing className="h-4 w-4" />
                  {t('regulars.remind', { count: list.remindable })}
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant={counts.waiting > 0 ? 'outline' : 'default'}
                    className="max-sm:flex-1"
                  >
                    <Plus className="h-4 w-4" /> {t('sellers.add')}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">{sources}</DropdownMenuContent>
              </DropdownMenu>
            </div>
          )
        }
      />

      {entries.length === 0 ? (
        <EmptyState
          icon={Users}
          title={t(over ? 'regulars.emptyOver' : 'regulars.empty')}
          text={over ? undefined : t('regulars.emptyText')}
        >
          {!over && (
            <>
              <Button onClick={() => setDialog('file')}>
                <FileSpreadsheet className="h-4 w-4" /> {t('regulars.fromFile')}
              </Button>
              {others.length > 0 && (
                <Button variant="outline" onClick={() => setDialog('event')}>
                  <History className="h-4 w-4" /> {t('regulars.fromPast')}
                </Button>
              )}
            </>
          )}
        </EmptyState>
      ) : (
        <>
          {!over && <InvitationPlan event={event} list={list} />}
          <section className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Tabs
                value={filter}
                onValueChange={(value) => setFilter(value as Filter)}
                className="w-full min-w-0 sm:w-auto"
              >
                <TabsList className="flex h-auto w-full justify-start overflow-x-auto scroll-edges *:shrink-0">
                  {FILTERS.map((option) => (
                    <TabsTrigger key={option} value={option} className="gap-1.5">
                      {t(`regulars.filter.${option}`)}
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {counts[option]}
                      </span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <SearchInput
                className="w-full sm:w-72"
                placeholder={t('sellers.search')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {shown.length === 0 ? (
              <EmptyState title={t('regulars.noneShown')} />
            ) : (
              <ul className="divide-y rounded-xl border bg-card shadow-xs">
                {shown.map((entry) => {
                  const name = nameOf(entry);
                  return (
                    <li key={entry._id} className="flex items-center gap-3 px-4 py-3 text-sm">
                      {numbered && (
                        <span className="w-14 shrink-0">
                          {entry.numberReleased && entry.sellerNumber ? (
                            <span
                              className="opacity-60 [&>span]:line-through"
                              title={t('regulars.numbers.released')}
                            >
                              <SellerNumberBadge number={entry.sellerNumber} />
                              <span className="sr-only no-underline">
                                {t('regulars.numbers.released')}
                              </span>
                            </span>
                          ) : (
                            <SellerNumberBadge number={entry.sellerNumber} />
                          )}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        {entry.userId ? (
                          <Link
                            to={sellerPath(eventId, entry.userId)}
                            className="block truncate font-medium hover:underline"
                          >
                            {name || entry.email}
                          </Link>
                        ) : (
                          <span className="block truncate font-medium">{name || entry.email}</span>
                        )}
                        <span className="block truncate text-muted-foreground">
                          {[
                            // Of those not here yet: nobody else gets this number
                            numbered &&
                              entry.sellerNumber &&
                              !entry.numberReleased &&
                              (entry.status === 'waiting' || entry.status === 'invited') &&
                              t('regulars.numbers.kept'),
                            name && entry.email,
                            entry.feeGroup,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-0.5">
                        <Badge variant={BADGES[entry.status]}>
                          {t(`regulars.status.${entry.status}`)}
                        </Badge>
                        {detail(entry) && (
                          <span className="text-xs text-muted-foreground">{detail(entry)}</span>
                        )}
                      </span>
                      <span className="w-9 shrink-0">
                        {entry.status !== 'joined' && entry.status !== 'left' && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-muted-foreground"
                            title={t('regulars.remove')}
                            aria-label={t('regulars.removeName', { name: name || entry.email })}
                            onClick={() => setRemoving(entry)}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      <SellerImportDialog
        eventId={eventId}
        feeGroups={feeGroups}
        numbered={numbered}
        open={dialog === 'file'}
        onOpenChange={(open) => setDialog(open ? 'file' : null)}
      />
      <FromEventDialog
        eventId={eventId}
        events={others}
        numbered={numbered}
        places={places}
        open={dialog === 'event'}
        onOpenChange={(open) => setDialog(open ? 'event' : null)}
      />
      <ConfirmDialog
        open={confirmRemind}
        onOpenChange={setConfirmRemind}
        title={t('regulars.remindTitle', { count: list.remindable })}
        description={t('regulars.remindText')}
        confirmLabel={t('regulars.remindConfirm')}
        disabled={reminding}
        onConfirm={() => {
          setReminding(true);
          void run(() => remind({ eventId }), t('regulars.reminded')).finally(() =>
            setReminding(false)
          );
        }}
      />
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t('regulars.removeTitle', {
          name: removing ? nameOf(removing) || removing.email : '',
        })}
        description={t(
          removing?.status === 'waiting'
            ? 'regulars.removeText'
            : numbered
              ? 'regulars.removeSentTextNumbered'
              : 'regulars.removeSentText'
        )}
        confirmLabel={t('regulars.remove')}
        destructive
        onConfirm={() => {
          if (!removing) return;
          void run(() => remove({ eventId, invitationIds: [removing._id] }), t('regulars.removed'));
        }}
      />
    </div>
  );
}
