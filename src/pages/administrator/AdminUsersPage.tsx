import { ChevronRight } from 'lucide-react';
import { SearchInput } from '../../components/ui/search-input';
import { PageHeader } from '../../components/ui/page-header';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { useMemo, useState } from 'react';
import { Notice } from '../../components/ui/notice';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '../../lib/api/react';
import { toast } from 'sonner';
import { api } from '../../lib/api/functions';
import type { Id } from '../../lib/api/types';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table';
import {
  ModerationActionDialog,
  type ModerationRequest,
} from '../../components/moderation/ModerationActionDialog';
import { formatDateDEShort } from '../../lib/utils';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { MODERATION_ACTION_LABELS, formatDateTime } from '../../lib/moderation';
import { FilterTabs } from './components/AdminShared';
import { useTranslation } from 'react-i18next';
import i18n from '../../i18n';
import { PastEventsHandover } from '../../components/account/PastEventsHandover';
import { TableRowsSkeleton } from '../../components/ui/table-skeleton';
import { Pagination } from '../../components/ui/pagination';
import { usePagedItems } from '../../hooks/usePagedItems';

/** Status name in the current language; unknown values are shown as they are. */
function statusLabel(status: string): string {
  const key = `users.status.${status}`;
  return i18n.exists(key, { ns: 'admin' })
    ? (i18n.t(key as never, { ns: 'admin' }) as string)
    : status;
}

/** walkIn: sellers a bazaar recorded at the table. Nobody signs in there, so they are no users */
type StatusFilter = 'all' | 'active' | 'banned' | 'admin' | 'walkIn';

export function AdminUsersPage() {
  const { t } = useTranslation('admin');
  const users = useQuery(api.users.listUsersForAdmin, {});
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const selectedId = (params.get('user') ?? undefined) as Id<'users'> | undefined;

  const { filtered, walkInMatches } = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matching = (users ?? []).filter(
      (u) =>
        !term ||
        (u.name ?? '').toLowerCase().includes(term) ||
        (u.email ?? '').toLowerCase().includes(term) ||
        (u.phone ?? '').includes(term)
    );
    const listed = matching
      .filter((u) => {
        if (filter === 'walkIn' || u.isWalkIn) return filter === 'walkIn' && u.isWalkIn;
        const status = u.status ?? 'active';
        if (filter === 'active') return status === 'active';
        if (filter === 'banned') return status === 'banned';
        if (filter === 'admin') return u.systemRole === 'admin';
        return true;
      })
      .sort((a, b) => b._creationTime - a._creationTime);
    return {
      filtered: listed,
      // Somebody asks to be deleted and only a bazaar knows them: not to be missed
      walkInMatches: term && filter !== 'walkIn' ? matching.filter((u) => u.isWalkIn).length : 0,
    };
  }, [users, search, filter]);
  const walkIns = filter === 'walkIn';
  const { pageItems, page, totalPages, setPage } = usePagedItems(filtered, `${filter}:${search}`);

  const openUser = (userId: Id<'users'> | undefined) => {
    const next = new URLSearchParams(params);
    if (userId) next.set('user', userId);
    else next.delete('user');
    setParams(next, { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('users.title')} />

      <div
        id="admin-users-top"
        className="flex scroll-mt-20 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
      >
        <FilterTabs
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: t('users.all') },
            { value: 'active', label: t('users.active') },
            { value: 'banned', label: t('users.banned') },
            { value: 'admin', label: t('users.admins') },
            { value: 'walkIn', label: t('users.walkIns') },
          ]}
        />
        <SearchInput
          className="w-full lg:max-w-sm"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('users.search')}
          aria-label={t('users.searchLabel')}
        />
      </div>

      {walkIns && <p className="text-sm text-muted-foreground">{t('users.walkInsHint')}</p>}
      {walkInMatches > 0 && (
        <Notice
          action={
            <Button size="sm" variant="outline" onClick={() => setFilter('walkIn')}>
              {t('users.walkInMatchesShow')}
            </Button>
          }
        >
          {t('users.walkInMatches', { count: walkInMatches })}
        </Notice>
      )}

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <Table stacked>
          <TableHeader>
            <TableRow>
              <TableHead>{t(walkIns ? 'users.seller' : 'users.user')}</TableHead>
              {walkIns ? (
                <>
                  <TableHead>{t('users.bazaar')}</TableHead>
                  <TableHead>{t('users.recordedAt')}</TableHead>
                </>
              ) : (
                <>
                  <TableHead>{t('users.statusColumn')}</TableHead>
                  <TableHead>{t('users.registered')}</TableHead>
                  <TableHead>{t('users.lastLogin')}</TableHead>
                </>
              )}
              <TableHead className="w-0">
                <span className="sr-only">{t('users.action')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users === undefined ? (
              <TableRowsSkeleton columns={walkIns ? 4 : 5} />
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={walkIns ? 4 : 5}
                  className="py-6 text-center text-muted-foreground"
                >
                  {t(walkIns ? 'users.noWalkIns' : 'users.none')}
                </TableCell>
              </TableRow>
            ) : (
              pageItems.map((u) => {
                const status = u.status ?? 'active';
                return (
                  <TableRow
                    key={u._id}
                    className="group cursor-pointer"
                    onClick={() => openUser(u._id)}
                  >
                    {/* From zero, or a long name pushes the arrow onto a line of its own */}
                    <TableCell
                      data-inline
                      className="@max-4xl:min-w-0 @max-4xl:flex-1 @max-4xl:basis-0!"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className="cursor-pointer text-left font-medium outline-none focus-visible:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            openUser(u._id);
                          }}
                        >
                          {u.name || t('users.unknown')}
                        </button>
                        {u.systemRole === 'admin' && (
                          <Badge variant="info">{t('users.admin')}</Badge>
                        )}
                        {status !== 'active' && (
                          <Badge
                            variant={status === 'banned' ? 'danger' : 'outline'}
                            className="@4xl:hidden"
                          >
                            {statusLabel(status)}
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {u.email || u.phone || t('users.noContact')}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground @4xl:hidden">
                        {u.isWalkIn
                          ? [
                              u.eventTitle,
                              `${t('users.recordedAt')} ${formatDateDEShort(u._creationTime)}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : `${t('users.registered')} ${formatDateDEShort(u._creationTime)}`}
                        {u.lastLoginAt &&
                          ` · ${t('users.lastLogin')} ${formatDateDEShort(u.lastLoginAt)}`}
                      </div>
                    </TableCell>
                    <TableCell className="@max-4xl:hidden!">
                      {u.isWalkIn ? (
                        (u.eventTitle ?? '—')
                      ) : status === 'active' ? (
                        <span className="text-muted-foreground">{statusLabel(status)}</span>
                      ) : (
                        <Badge variant={status === 'banned' ? 'danger' : 'outline'}>
                          {statusLabel(status)}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="tabular-nums @max-4xl:hidden!">
                      {formatDateDEShort(u._creationTime)}
                    </TableCell>
                    {!walkIns && (
                      <TableCell className="tabular-nums text-muted-foreground @max-4xl:hidden!">
                        {u.lastLoginAt ? formatDateDEShort(u.lastLoginAt) : '—'}
                      </TableCell>
                    )}
                    <TableCell data-inline className="w-0 @max-4xl:w-auto @max-4xl:self-center">
                      <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <Pagination
        currentPage={page}
        totalPages={totalPages}
        onPageChange={setPage}
        scrollRefId="admin-users-top"
      />

      {selectedId && <UserDetail userId={selectedId} onClose={() => openUser(undefined)} />}
    </div>
  );
}

function UserDetail({ userId, onClose }: { userId: Id<'users'>; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const summary = useQuery(api.moderation.getUserSummary, { userId });
  const viewer = useQuery(api.users.viewer);
  const unbanUser = useMutation(api.moderation.unbanUser);
  const [request, setRequest] = useState<ModerationRequest | null>(null);
  const [deleting, setDeleting] = useState(false);

  const facts = summary
    ? [
        { label: t('users.email'), value: summary.email ?? '—' },
        { label: t('users.phone'), value: summary.phone ?? '—' },
        ...(summary.isWalkIn
          ? [
              {
                label: t('users.bazaar'),
                value: summary.managedByEvent ? (
                  <Link
                    to={`/events/view/${summary.managedByEvent._id}`}
                    className="wrap-anywhere underline"
                  >
                    {summary.managedByEvent.title}
                  </Link>
                ) : (
                  '—'
                ),
              },
              { label: t('users.recordedAt'), value: formatDateDEShort(summary.createdAt) },
            ]
          : [
              { label: t('users.registered'), value: formatDateDEShort(summary.createdAt) },
              {
                label: t('users.lastLogin'),
                value: summary.lastLoginAt ? formatDateTime(summary.lastLoginAt) : '—',
              },
            ]),
        {
          label: t('users.items'),
          value: summary.hiddenProductCount
            ? t('users.itemsHidden', {
                count: summary.productCount,
                hidden: summary.hiddenProductCount,
              })
            : String(summary.productCount),
        },
        ...(summary.isWalkIn
          ? []
          : [
              { label: t('users.questions'), value: String(summary.questionCount) },
              { label: t('users.sellerEvents'), value: String(summary.sellerEventCount) },
              { label: t('users.reportsAbout'), value: String(summary.reportCount) },
            ]),
      ]
    : [];

  const canBan =
    summary &&
    // Nobody signs in there; the bazaar decides on its sellers itself
    !summary.isWalkIn &&
    summary.status !== 'banned' &&
    summary.systemRole !== 'admin' &&
    viewer?._id !== summary._id;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{summary?.name ?? summary?.email ?? t('users.user')}</DialogTitle>
          <DialogDescription>
            {!summary
              ? t('users.loadingShort')
              : summary.isWalkIn
                ? t('users.walkIn')
                : `${statusLabel(summary.status)}${summary.systemRole === 'admin' ? t('users.administrator') : ''}`}
          </DialogDescription>
        </DialogHeader>

        {summary && (
          <div className="space-y-6">
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {facts.map((fact) => (
                <div key={fact.label} className="flex justify-between gap-4 border-b py-1.5">
                  <dt className="text-muted-foreground">{fact.label}</dt>
                  <dd className="text-right font-medium">{fact.value}</dd>
                </div>
              ))}
            </dl>

            {summary.events.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">{t('users.organizerEvents')}</h3>
                <ul className="space-y-1 text-sm">
                  {summary.events.map((event) => (
                    <li key={event._id} className="flex items-center gap-2">
                      <Link to={`/events/view/${event._id}`} className="underline">
                        {event.title}
                      </Link>
                      {event.hidden && <Badge variant="danger">{t('users.blocked')}</Badge>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to={`/admin/content?user=${summary._id}`}>{t('users.viewItems')}</Link>
              </Button>
              {!summary.isWalkIn && (
                <Button variant="outline" size="sm" asChild>
                  <Link to={`/admin/content?tab=questions&user=${summary._id}`}>
                    {t('users.viewQuestions')}
                  </Link>
                </Button>
              )}
              {canBan && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() =>
                    setRequest({
                      kind: 'banUser',
                      id: summary._id,
                      label: summary.name ?? summary.email ?? t('users.user'),
                    })
                  }
                >
                  {t('users.ban')}
                </Button>
              )}
              {summary.status === 'banned' && (
                <ConfirmDialog
                  trigger={
                    <Button variant="secondary" size="sm">
                      {t('users.unban')}
                    </Button>
                  }
                  title={t('users.unbanTitle')}
                  description={[
                    t('users.unbanText'),
                    summary.banHidProducts + summary.banHidQuestions > 0 &&
                      t('users.unbanContent', {
                        what: [
                          summary.banHidProducts > 0 &&
                            t('moderate.ban.products', { count: summary.banHidProducts }),
                          summary.banHidQuestions > 0 &&
                            t('moderate.ban.questions', { count: summary.banHidQuestions }),
                        ]
                          .filter(Boolean)
                          .join(t('moderate.ban.and')),
                      }),
                    summary.hiddenProductCount > summary.banHidProducts &&
                      t('users.unbanStaysHidden', {
                        count: summary.hiddenProductCount - summary.banHidProducts,
                      }),
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  confirmLabel={t('users.unban')}
                  onConfirm={async () => {
                    try {
                      await unbanUser({ userId: summary._id });
                      toast.success(t('users.unbanned'));
                    } catch (error) {
                      toast.error(t('users.error'), {
                        description: getUserFacingErrorMessage(error),
                      });
                    }
                  }}
                />
              )}
              {viewer?._id !== summary._id && (
                <Button variant="danger" size="sm" onClick={() => setDeleting(true)}>
                  {t('users.delete')}
                </Button>
              )}
            </div>

            {summary.history.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">{t('users.history')}</h3>
                <ul className="space-y-2 text-sm">
                  {summary.history.map((entry) => (
                    <li key={entry._id} className="rounded-lg bg-muted/60 p-2">
                      <span className="font-medium">{MODERATION_ACTION_LABELS[entry.action]}</span>{' '}
                      <span className="text-muted-foreground">
                        {t('users.on', { date: formatDateTime(entry.createdAt) })}
                      </span>
                      {entry.reason && <p className="text-muted-foreground">{entry.reason}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <ModerationActionDialog request={request} onClose={() => setRequest(null)} />
        {deleting && summary && (
          <DeleteUserDialog
            userId={summary._id}
            label={summary.name ?? summary.email ?? t('users.user')}
            isWalkIn={summary.isWalkIn}
            onClose={(deleted) => {
              setDeleting(false);
              if (deleted) onClose();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Deletes an account for good on request, with the checks of the account page (#168). */
function DeleteUserDialog({
  userId,
  label,
  isWalkIn,
  onClose,
}: {
  userId: Id<'users'>;
  label: string;
  isWalkIn: boolean;
  onClose: (deleted: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  const { t: tAccount } = useTranslation('account');
  const info = useQuery(api.users.getAccountDeletionInfo, { userId });
  const deleteUser = useMutation(api.users.deleteUserForAdmin);
  const [exported, setExported] = useState(false);
  const [busy, setBusy] = useState(false);
  const pastEvents = info?.pastOrganizedEvents ?? [];

  const confirm = async () => {
    setBusy(true);
    try {
      await deleteUser({ userId, settlementExported: exported });
      toast.success(t(isWalkIn ? 'users.walkInDeleted' : 'users.deleted'));
      onClose(true);
    } catch (error) {
      toast.error(t('users.error'), {
        description: getUserFacingErrorMessage(error, {
          messageMap: {
            ACCOUNT_IS_ORGANIZER: t('users.deleteIsOrganizer'),
            ACCOUNT_HAS_OPEN_SALES: t('users.deleteHasOpenSales'),
            ACCOUNT_IS_LAST_ADMIN: tAccount('danger.isLastAdmin'),
            ACCOUNT_ORGANIZES_PAST_EVENTS: tAccount('danger.organizesPastEvents'),
          },
        }),
      });
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose(false)}
      title={t('users.deleteTitle', { name: label })}
      description={t(isWalkIn ? 'users.deleteWalkInText' : 'users.deleteText')}
      confirmLabel={t('users.deleteConfirm')}
      onConfirm={(e) => {
        e.preventDefault();
        void confirm();
      }}
      disabled={busy || info === undefined || (pastEvents.length > 0 && !exported)}
      destructive
    >
      <PastEventsHandover events={pastEvents} exported={exported} onExportedChange={setExported} />
    </ConfirmDialog>
  );
}
