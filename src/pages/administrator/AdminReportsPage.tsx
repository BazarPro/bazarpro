import { PageHeader } from '../../components/ui/page-header';
import { EmptyState } from '../../components/ui/empty-state';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '../../lib/api/react';
import { toast } from 'sonner';
import { ExternalLink } from 'lucide-react';
import { api } from '../../lib/api/functions';
import type { Id } from '../../lib/api/types';
import type { ReportStatus } from '../../shared/constants';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import {
  ModerationActionDialog,
  type ModerationRequest,
} from '../../components/moderation/ModerationActionDialog';
import { REPORT_REASON_LABELS, REPORT_TARGET_LABELS, formatDateTime } from '../../lib/moderation';
import { getUserFacingErrorMessage } from '../../lib/errors';
import { FilterTabs } from './components/AdminShared';
import { useTranslation } from 'react-i18next';
import { ListSkeleton, Loading } from '../../components/ui/loading';

/** What the reported target gets, when it is still there and not restricted yet. */
const RESTRICT = {
  product: { kind: 'hideProduct', label: 'reports.hideProduct' },
  event: { kind: 'hideEvent', label: 'reports.hideEvent' },
  question: { kind: 'deleteQuestion', label: 'reports.deleteQuestion' },
  user: { kind: 'banUser', label: 'reports.banUser' },
} as const;

export function AdminReportsPage() {
  const { t } = useTranslation('admin');
  const [status, setStatus] = useState<ReportStatus>('open');
  const reports = useQuery(api.moderation.listReports, { status });
  const counts = useQuery(api.moderation.getMenuCounts, {});
  const restoreProduct = useMutation(api.moderation.restoreProduct);
  const restoreEvent = useMutation(api.moderation.restoreEvent);
  const unbanUser = useMutation(api.moderation.unbanUser);
  const resolveReport = useMutation(api.moderation.resolveReport);
  const [request, setRequest] = useState<ModerationRequest | null>(null);

  const attempt = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action();
      toast.success(success);
    } catch (error) {
      toast.error(t('reports.error'), { description: getUserFacingErrorMessage(error) });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('reports.title')} />

      <FilterTabs
        value={status}
        onChange={setStatus}
        options={[
          { value: 'open', label: t('reports.open'), count: counts?.openReports },
          { value: 'resolved', label: t('reports.resolved') },
          { value: 'dismissed', label: t('reports.dismissed') },
        ]}
      />

      {reports === undefined ? (
        <Loading>
          <ListSkeleton rows={4} />
        </Loading>
      ) : reports.length === 0 ? (
        <EmptyState title={status === 'open' ? t('reports.noneOpen') : t('reports.none')} />
      ) : (
        <ul className="space-y-4">
          {reports.map((report) => {
            const { target } = report;
            const label = target.label;
            return (
              <li
                key={report._id}
                className="space-y-4 rounded-xl border bg-card p-5 shadow-xs"
                data-testid="admin-report"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{REPORT_TARGET_LABELS[report.targetType]}</Badge>
                      <Badge variant="secondary">{REPORT_REASON_LABELS[report.reason]}</Badge>
                      {report.reportCount > 1 && (
                        <Badge variant="warning">
                          {t('reports.count', { count: report.reportCount })}
                        </Badge>
                      )}
                      {target.isRestricted && target.exists && (
                        <Badge variant="danger">{t('reports.restricted')}</Badge>
                      )}
                    </div>
                    <p className="break-words text-lg font-semibold">
                      {target.path ? (
                        <Link to={target.path} className="hover:underline" target="_blank">
                          {label}
                          <ExternalLink className="ml-1 inline h-4 w-4 text-muted-foreground" />
                        </Link>
                      ) : (
                        label
                      )}
                    </p>
                    {target.productTitle && (
                      <p className="break-words text-sm text-muted-foreground">
                        {t('reports.onItem', { title: target.productTitle })}
                      </p>
                    )}
                    {target.ownerName && (
                      <p className="text-sm text-muted-foreground">
                        {t('reports.responsible')}{' '}
                        {target.ownerId ? (
                          <Link to={`/admin/users?user=${target.ownerId}`} className="underline">
                            {target.ownerName}
                          </Link>
                        ) : (
                          target.ownerName
                        )}
                      </p>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground sm:text-right">
                    <div>{formatDateTime(report.createdAt)}</div>
                    <div>{t('reports.from', { name: report.reporterLabel })}</div>
                  </div>
                </div>

                <blockquote className="whitespace-pre-wrap rounded-lg bg-muted/60 p-3 text-sm">
                  {report.details}
                </blockquote>

                {report.status !== 'open' ? (
                  <div className="space-y-1 break-words text-sm text-muted-foreground">
                    <p>
                      {report.status === 'resolved'
                        ? t('reports.resolved')
                        : t('reports.dismissed')}
                      {report.resolvedAt
                        ? t('reports.on', { date: formatDateTime(report.resolvedAt) })
                        : ''}
                      {report.resolverName ? t('reports.by', { name: report.resolverName }) : ''}
                      {report.resolutionNote ? `: ${report.resolutionNote}` : ''}
                    </p>
                    {report.reporterMessage && (
                      <p>{t('reports.toReporter', { text: report.reporterMessage })}</p>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {target.exists && !target.isRestricted && (
                      <>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() =>
                            setRequest({
                              kind: RESTRICT[report.targetType].kind,
                              id: report.targetId,
                              label,
                              reportId: report._id,
                            } as ModerationRequest)
                          }
                        >
                          {t(RESTRICT[report.targetType].label)}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setRequest({ kind: 'resolveReport', id: report._id, label })
                          }
                        >
                          {t('reports.handledOtherwise')}
                        </Button>
                      </>
                    )}
                    {target.exists && target.isRestricted && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            attempt(
                              () =>
                                resolveReport({
                                  reportId: report._id,
                                  status: 'resolved',
                                  note: t('reports.alreadyRestricted'),
                                }),
                              t('reports.markedDone')
                            )
                          }
                        >
                          {t('reports.markDone')}
                        </Button>
                        {/* A question hidden with the ban of its account has no switch of its own */}
                        {report.targetType !== 'question' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              attempt(async () => {
                                const id = report.targetId;
                                if (report.targetType === 'product') {
                                  await restoreProduct({ productId: id as Id<'products'> });
                                } else if (report.targetType === 'event') {
                                  await restoreEvent({ eventId: id as Id<'events'> });
                                } else if (report.targetType === 'user') {
                                  await unbanUser({ userId: id as Id<'users'> });
                                }
                              }, t('reports.restrictionLifted'))
                            }
                          >
                            {t('reports.liftRestriction')}
                          </Button>
                        )}
                      </>
                    )}
                    {!target.exists && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          attempt(
                            () =>
                              resolveReport({
                                reportId: report._id,
                                status: 'resolved',
                                note: t('reports.deletedMeanwhile'),
                              }),
                            t('reports.markedDone')
                          )
                        }
                      >
                        {t('reports.markDone')}
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setRequest({ kind: 'dismissReport', id: report._id, label })}
                    >
                      {t('reports.noViolation')}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ModerationActionDialog request={request} onClose={() => setRequest(null)} />
    </div>
  );
}
