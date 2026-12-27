import type { TFunction } from 'i18next';
import { ChevronRight, Receipt, SearchX, ShoppingCart, UserRound, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { Crumb } from '../../../../components/navigation/Breadcrumbs';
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
import { useOptionalQuery, useQuery } from '../../../../lib/api/react';
import type { Id, ReceiptPerson, ReceiptRow } from '../../../../lib/api/types';
import { productIdFromCode } from '../../../../lib/checkout';
import { parseSellerNumber } from '../../../../lib/productSearch';
import { formatPrice } from '../../../../lib/utils';
import { ReceiptView } from './components/ReceiptView';
import { formatMoment } from './components/useProvisional';

/** Pause after typing before the search is asked for and goes into the address */
const SEARCH_DELAY_MS = 300;
const MAX_SUGGESTIONS = 6;

/**
 * The purchases of a bazaar (#433): find one by its receipt number or an item in it, and
 * hand the receipt out once more. Everything stands in the address: the search, whose sales
 * (`cashier`, `seller`, `unassigned`), and the open receipt (`receipt`, or the `item` it is about).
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
        <PageHeader trail={[cashCrumb(t, eventId)]} title={t('receipts.title')} />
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

const cashCrumb = (t: TFunction<'organizer'>, eventId: string): Crumb => ({
  label: t('cash.title'),
  to: `/events/view/${eventId}/cash`,
});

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
  // The arrow leads to where one came from, e.g. the items; after a reload to the list
  const list = new URLSearchParams(params);
  list.delete('receipt');
  list.delete('item');
  const path = `/events/view/${eventId}/receipts`;
  const trail = [
    cashCrumb(t, eventId),
    { label: t('receipts.title'), to: `${path}${list.size > 0 ? `?${list}` : ''}` },
  ];
  if (receipt) return <ReceiptView eventId={eventId} receipt={receipt} trail={trail} />;
  return (
    <>
      <PageHeader trail={trail} title={t('receipts.receipt')} />
      {receipt === undefined ? (
        <Skeleton className="h-96 w-full rounded-xl" />
      ) : (
        <EmptyState
          icon={SearchX}
          title={t('receipts.notFound')}
          text={t('receipts.notFoundText')}
        />
      )}
    </>
  );
}

function ReceiptList({ eventId }: { eventId: Id<'events'> }) {
  const { t } = useTranslation('organizer');
  const [params, setParams] = useSearchParams();
  const search = params.get('q') ?? '';
  const cashierId = params.get('cashier') as Id<'users'> | null;
  const sellerId = params.get('seller') as Id<'users'> | null;
  const unassigned = params.has('unassigned');
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [typed, setTyped] = useState(search);
  const answer = useQuery(api.receipts.list, {
    eventId,
    page,
    ...(search ? { search } : {}),
    ...(cashierId ? { cashierId } : {}),
    ...(sellerId ? { sellerId } : {}),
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
    const here = window.location.href;
    const timer = setTimeout(() => {
      // A receipt opened meanwhile, its page still on the way: do not go back to the list
      if (window.location.href !== here) return;
      // The label of a bought item, from a hand scanner: straight to its receipt
      const item = productIdFromCode(value);
      if (item) change({ item, q: null, page: null }, false);
      else change({ q: value, page: null });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `change` is new on every render
  }, [typed, search, params]);

  const filtered = !!cashierId || !!sellerId || unassigned;
  const people = useOptionalQuery(api.receipts.getPeople, { eventId });
  const cashier = people?.cashiers.find((person) => person._id === cashierId);
  const seller = people?.sellers.find((person) => person._id === sellerId);
  const suggested = useMemo(() => suggestPeople(typed, people), [typed, people]);
  const [open, setOpen] = useState(false);
  const choose = (key: 'cashier' | 'seller', id: string) => {
    setTyped('');
    setOpen(false);
    change({ [key]: id, q: null, unassigned: null, page: null });
  };
  const linkTo = (receipt: ReceiptRow) => {
    const next = new URLSearchParams(params);
    next.set('receipt', receipt._id);
    return `?${next}`;
  };

  return (
    <>
      <PageHeader
        trail={[cashCrumb(t, eventId)]}
        title={t('receipts.title')}
        description={
          shown &&
          (search || filtered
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
        <div
          className="relative min-w-60 flex-1 sm:max-w-md"
          onFocus={() => setOpen(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
          }}
          onKeyDown={(event) => event.key === 'Escape' && setOpen(false)}
        >
          <SearchInput
            type="search"
            value={typed}
            maxLength={200}
            onChange={(event) => {
              setTyped(event.target.value);
              setOpen(true);
            }}
            placeholder={t('receipts.search')}
            aria-label={t('receipts.search')}
            autoComplete="off"
          />
          {open && suggested.length > 0 && (
            <ul
              aria-label={t('receipts.people')}
              className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-lg"
            >
              {suggested.map(({ kind, person }) => (
                <li key={`${kind}-${person._id}`}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    onClick={() => choose(kind, person._id)}
                  >
                    {kind === 'cashier' ? (
                      <ShoppingCart aria-hidden className="size-4 shrink-0 text-primary" />
                    ) : (
                      <UserRound aria-hidden className="size-4 shrink-0 text-primary" />
                    )}
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-medium">{personName(t, person)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {t(kind === 'cashier' ? 'receipts.asCashier' : 'receipts.asSeller')}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <InfoTip>{t('receipts.searchHint')}</InfoTip>
        {unassigned && (
          <FilterChip onClear={() => change({ unassigned: null, page: null })}>
            {t('receipts.unassigned')}
          </FilterChip>
        )}
        {cashierId && (
          <FilterChip onClear={() => change({ cashier: null, page: null })}>
            {t('receipts.cashier', { name: cashier?.name ?? '…' })}
          </FilterChip>
        )}
        {sellerId && (
          <FilterChip onClear={() => change({ seller: null, page: null })}>
            {t('receipts.seller', { name: seller ? personName(t, seller) : '…' })}
          </FilterChip>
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
            <li key={receipt._id} className="relative">
              <Row
                receipt={receipt}
                to={linkTo(receipt)}
                onCashier={
                  receipt.cashierId && receipt.cashierId !== cashierId
                    ? () => choose('cashier', receipt.cashierId!)
                    : undefined
                }
              />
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

const personName = (t: TFunction<'organizer'>, person: ReceiptPerson) =>
  person.number === undefined
    ? person.name
    : `${t('receipts.sellerNumber', { number: person.number })} · ${person.name}`;

type Suggestion = { kind: 'cashier' | 'seller'; person: ReceiptPerson };

/** Cash desks and sellers whose name or number is being typed */
function suggestPeople(
  term: string,
  people: { cashiers: ReceiptPerson[]; sellers: ReceiptPerson[] } | undefined
): Suggestion[] {
  const lower = term.trim().toLowerCase();
  if (!people || lower.length === 0) return [];
  const number = parseSellerNumber(lower);
  const named = (person: ReceiptPerson) => person.name.toLowerCase().includes(lower);
  return [
    ...people.cashiers.filter(named).map((person) => ({ kind: 'cashier' as const, person })),
    ...people.sellers
      .filter((person) => (number === null ? named(person) : person.number === number))
      .map((person) => ({ kind: 'seller' as const, person })),
  ].slice(0, MAX_SUGGESTIONS);
}

function FilterChip({ children, onClear }: { children: ReactNode; onClear: () => void }) {
  const { t } = useTranslation('organizer');
  return (
    <Button variant="soft" className="max-w-full" onClick={onClear}>
      <span className="truncate">{children}</span>
      <X className="size-4 shrink-0" aria-hidden />
      <span className="sr-only">{t('receipts.clearFilter')}</span>
    </Button>
  );
}

/** The whole row leads to the receipt; the name of the cash desk in it filters by it */
function Row({
  receipt,
  to,
  onCashier,
}: {
  receipt: ReceiptRow;
  to: string;
  onCashier?: () => void;
}) {
  const { t } = useTranslation('organizer');
  const { titles, items, cancelled, single } = receipt;
  const count = items + cancelled;
  const gone = items === 0;
  return (
    <div className="flex items-center gap-3 px-4 py-3 hover:bg-muted/50">
      <div className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link
            to={to}
            className="line-clamp-2 font-medium wrap-anywhere after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
          >
            {count > titles.length
              ? t('receipts.more', { titles: titles.join(', '), count: count - titles.length })
              : titles.join(', ')}
          </Link>
          {gone ? (
            <Badge variant="outline">{t('receipts.cancelledBadge')}</Badge>
          ) : (
            cancelled > 0 && (
              <Badge variant="outline">{t('receipts.partly', { count: cancelled })}</Badge>
            )
          )}
          {single && <Badge variant="outline">{t('receipts.singleBadge')}</Badge>}
        </span>
        <span className="mt-0.5 block text-sm text-muted-foreground wrap-anywhere">
          {[
            formatMoment(receipt.soldAt),
            t('receipts.items', { count: items || count }),
            receipt.number,
          ].join(' · ')}
          {receipt.cashier && ' · '}
          {receipt.cashier &&
            (onCashier ? (
              <button
                type="button"
                title={t('receipts.onlyCashier', { name: receipt.cashier })}
                className="relative z-10 rounded-sm underline decoration-dotted underline-offset-4 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={onCashier}
              >
                {receipt.cashier}
              </button>
            ) : (
              receipt.cashier
            ))}
        </span>
      </div>
      <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">
        {formatPrice(receipt.total)} €
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </div>
  );
}
