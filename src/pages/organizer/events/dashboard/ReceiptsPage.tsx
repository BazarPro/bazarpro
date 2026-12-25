import { ArrowLeft, ChevronRight, Receipt, SearchX, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Badge } from '../../../../components/ui/badge';
import { Button } from '../../../../components/ui/button';
import { EmptyState } from '../../../../components/ui/empty-state';
import { InfoTip } from '../../../../components/ui/info-tip';
import { PageSkeleton } from '../../../../components/ui/loading';
import { PageHeader } from '../../../../components/ui/page-header';
import { Pagination } from '../../../../components/ui/pagination';
import { SearchInput } from '../../../../components/ui/search-input';
import { Skeleton } from '../../../../components/ui/skeleton';
import { useEventAccess } from '../../../../hooks/useEventAccess';
import { api } from '../../../../lib/api/functions';
import { useQuery } from '../../../../lib/api/react';
import type { Id, ReceiptRow } from '../../../../lib/api/types';
import { productIdFromCode } from '../../../../lib/checkout';
import { formatPrice } from '../../../../lib/utils';
import { ReceiptView } from './components/ReceiptView';
import { formatMoment } from './components/useProvisional';

/** Pause after typing before the search is asked for and goes into the address */
const SEARCH_DELAY_MS = 300;

/**
 * The purchases of a bazaar (#433): find one by its receipt number or an item in it, and
 * hand the receipt out once more. Everything stands in the address: the search, whose sales
 * (`cashier`, `unassigned`), and the open receipt (`receipt`, or the `item` it is about).
 */
export function ReceiptsPage() {
  const { t } = useTranslation('organizer');
  const eventId = useParams().eventId as Id<'events'>;
  const { isLoading, can } = useEventAccess(eventId);
  const [params] = useSearchParams();

  if (isLoading) return <PageSkeleton className="pb-10" />;
  if (!can('sale') && !can('cashSummary')) {
    return (
      <div className="page-wide space-y-6 pb-10">
        <PageHeader title={t('receipts.title')} />
        <p className="p-8 text-center text-muted-foreground">{t('receipts.noAccess')}</p>
      </div>
    );
  }
  const receiptId = params.get('receipt');
  const productId = params.get('item');
  return (
    <div className="page-wide space-y-6 pb-10">
      {receiptId || productId ? (
        <OneReceipt eventId={eventId} receiptId={receiptId} productId={productId} />
      ) : (
        <ReceiptList eventId={eventId} />
      )}
    </div>
  );
}

function OneReceipt({
  eventId,
  receiptId,
  productId,
}: {
  eventId: Id<'events'>;
  receiptId: string | null;
  productId: string | null;
}) {
  const { t } = useTranslation('organizer');
  const [params] = useSearchParams();
  const receipt = useQuery(api.receipts.get, {
    eventId,
    ...(receiptId ? { receiptId } : { productId: productId as Id<'products'> }),
  });
  // Back to the list as it was, with its search and page
  const back = new URLSearchParams(params);
  back.delete('receipt');
  back.delete('item');
  const search = back.toString();
  return (
    <>
      <Button asChild variant="ghost" className="-ml-3">
        <Link to={{ search: search && `?${search}` }}>
          <ArrowLeft className="size-4" /> {t('receipts.back')}
        </Link>
      </Button>
      {receipt === undefined ? (
        <Skeleton className="h-96 w-full max-w-2xl rounded-xl" />
      ) : receipt === null ? (
        <EmptyState
          icon={SearchX}
          title={t('receipts.notFound')}
          text={t('receipts.notFoundText')}
        />
      ) : (
        <ReceiptView receipt={receipt} />
      )}
    </>
  );
}

function ReceiptList({ eventId }: { eventId: Id<'events'> }) {
  const { t } = useTranslation('organizer');
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const cashierId = params.get('cashier') as Id<'users'> | null;
  const unassigned = params.has('unassigned');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [typed, setTyped] = useState(search);
  const answer = useQuery(api.receipts.list, {
    eventId,
    page,
    ...(search ? { search } : {}),
    ...(cashierId ? { cashierId } : {}),
    ...(unassigned ? { unassigned } : {}),
  });
  // The list stays while the next answer is on its way
  const [shown, setShown] = useState(answer);
  if (answer && answer !== shown) setShown(answer);

  const change = (changes: Record<string, string | null>, replace = true) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace }
    );

  useEffect(() => {
    const value = typed.trim();
    if (value === search) return;
    const timer = setTimeout(() => {
      // The label of a bought item, from a hand scanner: straight to its receipt
      const item = productIdFromCode(value);
      if (item) change({ item, q: null, page: null }, false);
      else change({ q: value, page: null });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `change` is new on every render
  }, [typed, search]);

  const filtered = !!cashierId || unassigned;
  const cashier = shown?.receipts.find((receipt) => receipt.cashier)?.cashier;
  const linkTo = (receipt: ReceiptRow) => {
    const next = new URLSearchParams(params);
    next.set('receipt', receipt._id);
    return `?${next}`;
  };

  return (
    <>
      <PageHeader
        title={t('receipts.title')}
        description={
          shown &&
          (search || unassigned
            ? t('receipts.found', { count: shown.total })
            : // Undone purchases stay in the list, so the count names them
              [
                t('receipts.count', { count: shown.purchases }),
                shown.total > shown.purchases &&
                  t('receipts.cancelledCount', { count: shown.total - shown.purchases }),
              ]
                .filter(Boolean)
                .join(' · '))
        }
      />
      <div className="flex flex-wrap items-center gap-2" id="receipt-list-top">
        <SearchInput
          type="search"
          className="min-w-60 flex-1 sm:max-w-md"
          value={typed}
          maxLength={200}
          onChange={(event) => setTyped(event.target.value)}
          placeholder={t('receipts.search')}
          aria-label={t('receipts.search')}
          autoComplete="off"
        />
        <InfoTip>{t('receipts.searchHint')}</InfoTip>
        {filtered && (
          <Button
            variant="soft"
            className="max-w-full"
            onClick={() => change({ cashier: null, unassigned: null, page: null })}
          >
            <span className="truncate">
              {unassigned
                ? t('receipts.unassigned')
                : t('receipts.cashier', { name: cashier ?? '…' })}
            </span>
            <X className="size-4 shrink-0" aria-hidden />
            <span className="sr-only">{t('receipts.clearFilter')}</span>
          </Button>
        )}
      </div>
      {!shown ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : shown.receipts.length === 0 ? (
        search || filtered ? (
          <EmptyState
            icon={SearchX}
            title={t('receipts.emptySearch')}
            text={t('receipts.emptySearchText')}
          />
        ) : (
          <EmptyState icon={Receipt} title={t('receipts.empty')} />
        )
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-xs" data-testid="receipts">
          {shown.receipts.map((receipt) => (
            <li key={receipt._id}>
              <Link
                to={linkTo(receipt)}
                className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <Row receipt={receipt} />
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {shown && (
        <Pagination
          currentPage={page}
          totalPages={Math.ceil(shown.total / shown.pageSize)}
          onPageChange={(next) => change({ page: next > 1 ? String(next) : null }, false)}
          scrollRefId="receipt-list-top"
        />
      )}
    </>
  );
}

function Row({ receipt }: { receipt: ReceiptRow }) {
  const { t } = useTranslation('organizer');
  const { titles, items, cancelled, single } = receipt;
  const count = items + cancelled;
  const gone = items === 0;
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="line-clamp-2 font-medium wrap-anywhere">
            {count > titles.length
              ? t('receipts.more', { titles: titles.join(', '), count: count - titles.length })
              : titles.join(', ')}
          </span>
          {gone ? (
            <Badge variant="outline">{t('receipts.cancelledBadge')}</Badge>
          ) : (
            cancelled > 0 && (
              <Badge variant="outline">{t('receipts.partly', { count: cancelled })}</Badge>
            )
          )}
          {single && <Badge variant="outline">{t('receipts.singleBadge')}</Badge>}
        </span>
        <span className="mt-0.5 block text-sm text-muted-foreground">
          {[
            formatMoment(receipt.soldAt),
            t('receipts.items', { count: items || count }),
            receipt.number,
            receipt.cashier,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">
        {formatPrice(receipt.total)} €
      </span>
    </>
  );
}
