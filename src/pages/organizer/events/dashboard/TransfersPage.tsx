import { useState } from 'react';
import { ChevronDown, FileDown, Landmark, MoreHorizontal, RotateCcw, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { BookFileDialog } from '../../../../components/payouts/BookFileDialog';
import { TransferDialog } from '../../../../components/payouts/TransferDialog';
import { UndecidedNotice } from '../../../../components/payouts/UndecidedNotice';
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
import { Notice } from '../../../../components/ui/notice';
import { PageHeader } from '../../../../components/ui/page-header';
import { useChange } from '../../../../hooks/useChange';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { api } from '../../../../lib/api/functions';
import { useMutation, useOptionalQuery } from '../../../../lib/api/react';
import type { FilePayment, Id, TransferFile } from '../../../../lib/api/types';
import { fileStatus, openTransfers, paymentsOf, type FileStatus } from '../../../../lib/payouts';
import { sellerPath } from '../../../../lib/sellerPath';
import { cn, formatDateTimeDE, formatPrice } from '../../../../lib/utils';

const STATUS_BADGE: Record<FileStatus, React.ComponentProps<typeof Badge>['variant']> = {
  open: 'warning',
  partly: 'success',
  booked: 'success',
  discarded: 'outline',
};

/**
 * The money that goes out by bank transfer: what still needs a file, and every file made so
 * far. The bank takes days, so a file is booked later, and everyone in it counts as settled
 * then. Until that they are marked everywhere as "on its way".
 */
export function TransfersPage() {
  const { t } = useTranslation('organizer');
  const eventId = useParams().eventId as Id<'events'>;
  const { isLoading, can } = useEventAccess(eventId);
  const args = can('payout') ? { eventId } : ('skip' as const);
  const overview = useOptionalQuery(api.payouts.getOverview, args);
  const answer = useOptionalQuery(api.payouts.getFiles, args);
  const [creating, setCreating] = useState(false);
  const [booking, setBooking] = useState<TransferFile | null>(null);
  const [discarding, setDiscarding] = useState<TransferFile | null>(null);
  const [reopening, setReopening] = useState<TransferFile | null>(null);
  const discard = useMutation(api.payouts.discardFile);
  const reopen = useMutation(api.payouts.reopenFile);
  const { run, busy } = useChange();

  const header = (actions?: React.ReactNode) => (
    <PageHeader
      trail={[{ label: t('cash.title'), to: `/events/view/${eventId}/cash` }]}
      title={t('transfers.title')}
      description={t('transfers.text')}
      actions={actions}
    />
  );
  if (isLoading || (can('payout') && (!overview || !answer))) {
    return <PageSkeleton className="pb-10" />;
  }
  if (!overview || !answer) {
    return (
      <div className="page-wide space-y-6 pb-10">
        {header()}
        <p className="p-8 text-center text-muted-foreground">{t('sellers.noAccess')}</p>
      </div>
    );
  }
  const waiting = openTransfers(overview, false);
  const { files, mayBook } = answer;

  return (
    <div className="page-wide space-y-6 pb-10">
      {header()}

      <section className="flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Landmark aria-hidden className="mt-1 size-5 shrink-0 text-primary" />
          <div>
            <h2 className="font-semibold">{t('transfers.toDo')}</h2>
            <p className="tabular-nums text-muted-foreground">
              {waiting.count > 0
                ? t('payouts.open', { count: waiting.count, amount: formatPrice(waiting.total) })
                : t('transfers.nothingToDo')}
            </p>
          </div>
        </div>
        <Button
          variant={waiting.count > 0 ? 'default' : 'outline'}
          className="h-auto min-h-10 whitespace-normal"
          onClick={() => setCreating(true)}
        >
          <FileDown className="size-4" /> {t('payouts.transferButton')}
        </Button>
      </section>
      <UndecidedNotice eventId={eventId} overview={overview} />

      <section className="space-y-3" aria-labelledby="transfer-files">
        <h2 id="transfer-files" className="text-lg font-semibold">
          {t('transfers.files')}
        </h2>
        {files.length === 0 ? (
          <EmptyState
            icon={Landmark}
            title={t('transfers.noFiles')}
            text={t('transfers.noFilesText')}
          />
        ) : (
          <>
            {!mayBook && <Notice>{t('transfers.organizerOnly')}</Notice>}
            <ul className="space-y-4" data-testid="transfer-files">
              {files.map((file) => (
                <li key={file._id}>
                  <FileCard
                    eventId={eventId}
                    file={file}
                    mayBook={mayBook}
                    onBook={() => setBooking(file)}
                    onDiscard={() => setDiscarding(file)}
                    onReopen={() => setReopening(file)}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <TransferDialog
        eventId={eventId}
        overview={overview}
        open={creating}
        onOpenChange={setCreating}
      />
      {booking && (
        <BookFileDialog
          key={booking._id}
          eventId={eventId}
          file={booking}
          onClose={() => setBooking(null)}
        />
      )}
      <ConfirmDialog
        open={!!discarding}
        onOpenChange={(open) => !open && !busy && setDiscarding(null)}
        title={t('transfers.discardTitle')}
        description={t('transfers.discardText')}
        confirmLabel={t('transfers.discardConfirm')}
        destructive
        loading={busy}
        onConfirm={(event) => {
          event.preventDefault();
          if (!discarding) return;
          void run(
            () => discard({ eventId, fileId: discarding._id }),
            t('transfers.discarded')
          ).then((done) => done && setDiscarding(null));
        }}
      />
      <ConfirmDialog
        open={!!reopening}
        onOpenChange={(open) => !open && !busy && setReopening(null)}
        title={t('transfers.reopenTitle')}
        description={t('transfers.reopenText', {
          count: reopening ? paymentsOf(reopening, 'booked').count : 0,
        })}
        confirmLabel={t('transfers.reopenConfirm')}
        destructive
        loading={busy}
        onConfirm={(event) => {
          event.preventDefault();
          if (!reopening) return;
          void run(() => reopen({ eventId, fileId: reopening._id }), t('transfers.reopened')).then(
            (done) => done && setReopening(null)
          );
        }}
      />
    </div>
  );
}

function FileCard({
  eventId,
  file,
  mayBook,
  onBook,
  onDiscard,
  onReopen,
}: {
  eventId: Id<'events'>;
  file: TransferFile;
  mayBook: boolean;
  onBook: () => void;
  onDiscard: () => void;
  onReopen: () => void;
}) {
  const { t } = useTranslation('organizer');
  const status = fileStatus(file);
  const open = paymentsOf(file, 'open');
  const booked = paymentsOf(file, 'booked');
  const changed = file.payments.filter((payment) => payment.payoutNow !== undefined);
  return (
    <article className="rounded-xl border bg-card shadow-xs">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">
              {t('transfers.fileOf', { time: formatDateTimeDE(file.createdAt) })}
            </h3>
            <Badge variant={STATUS_BADGE[status]}>{t(`transfers.status.${status}`)}</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {[
              t('payouts.transfer.count', { count: file.payments.length }),
              file.createdBy,
              file.messageId,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
          <span
            className={cn(
              'whitespace-nowrap font-display text-2xl font-bold tabular-nums',
              status === 'discarded' && 'text-muted-foreground line-through'
            )}
          >
            {formatPrice(file.total)} €
          </span>
          {mayBook && (open.count > 0 || booked.count > 0) && (
            <div className="flex items-center gap-2">
              {open.count > 0 && (
                <Button variant="outline" onClick={onBook}>
                  {t('transfers.book')}
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label={t('transfers.more')}>
                    <MoreHorizontal className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {open.count > 0 && (
                    <DropdownMenuItem onSelect={onDiscard}>
                      <Trash2 /> {t('transfers.discard')}
                    </DropdownMenuItem>
                  )}
                  {booked.count > 0 && (
                    <DropdownMenuItem onSelect={onReopen}>
                      <RotateCcw /> {t('transfers.reopen')}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>
      </div>
      {changed.length > 0 && (
        <Notice
          variant="warning"
          className="mx-5 mb-4 w-auto"
          title={t('transfers.changed', { count: changed.length })}
        >
          {t('transfers.changedText')}
        </Notice>
      )}
      <details className="group border-t">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-sm font-medium outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          {t('transfers.sellers')}
          <ChevronDown
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          />
        </summary>
        <ul className="divide-y border-t text-sm">
          {file.payments.map((payment) => (
            <Payment key={payment.sellerId} eventId={eventId} payment={payment} />
          ))}
        </ul>
      </details>
    </article>
  );
}

function Payment({ eventId, payment }: { eventId: Id<'events'>; payment: FilePayment }) {
  const { t } = useTranslation('organizer');
  return (
    <li className="flex items-center justify-between gap-3 px-5 py-2.5">
      <span className="min-w-0">
        <Link
          to={sellerPath(eventId, payment.sellerId, 'settlement')}
          className="font-medium wrap-anywhere hover:text-primary hover:underline"
        >
          {payment.sellerNumber !== undefined &&
            `${t('cash.sellerNumber', { number: payment.sellerNumber })} · `}
          {payment.name}
        </Link>
        <span className="block text-xs text-muted-foreground">
          {t(`transfers.payment.${payment.state}`)}
          {payment.payoutNow !== undefined && (
            <span className="text-warning-soft-foreground">
              {' · '}
              {t('transfers.payoutNow', { amount: formatPrice(payment.payoutNow) })}
            </span>
          )}
        </span>
      </span>
      <span
        className={cn(
          'shrink-0 whitespace-nowrap font-medium tabular-nums',
          payment.state === 'released' && 'text-muted-foreground line-through'
        )}
      >
        {formatPrice(payment.amount)} €
      </span>
    </li>
  );
}
