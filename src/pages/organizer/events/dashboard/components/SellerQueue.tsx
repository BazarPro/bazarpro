import { ChevronDown, UserPlus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../../../components/ui/button';
import { LinkList, LinkRow } from '../../../../../components/ui/link-list';
import { SearchInput } from '../../../../../components/ui/search-input';
import { dateLocale } from '../../../../../i18n/format';
import type { VendorWithCalculations } from '../../../../../lib/api/types';
import { matchingVendors } from '../../../../../lib/productSearch';
import { sellerPath, type SellerView } from '../../../../../lib/sellerPath';

/** Rows of each list until all are wanted */
const SHORT = 5;

export type QueueRow = { vendor: VendorWithCalculations; text: string; trailing?: ReactNode };

/**
 * The sellers of a desk (taking in, settling): find one by name or number, below who is still
 * to come and who is done, the latest first and only the first few.
 */
export function SellerQueue({
  eventId,
  view,
  open,
  done,
  others = [],
  openTitle,
  doneTitle,
  openEmpty,
  onCreate,
}: {
  eventId: string;
  view: SellerView;
  open: QueueRow[];
  done: QueueRow[];
  /** Nothing to do for them at this desk, only found by the search */
  others?: QueueRow[];
  openTitle: string;
  doneTitle: string;
  openEmpty: string;
  /** Nobody of that name: somebody without an account at the table */
  onCreate?: (name: string) => void;
}) {
  const { t } = useTranslation('organizer');
  const [search, setSearch] = useState('');
  const term = search.trim();
  const rows = [...open, ...done, ...others];
  const byId = new Map(rows.map((row) => [row.vendor._id, row]));
  const found = matchingVendors(
    term,
    rows.map((row) => row.vendor)
  ).flatMap((vendor) => byId.get(vendor._id) ?? []);
  return (
    <div className="space-y-8">
      <SearchInput
        className="w-full sm:max-w-md"
        inputClassName="h-12 text-base"
        placeholder={t('queue.search')}
        aria-label={t('queue.search')}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      {term ? (
        <section aria-label={t('queue.results')} role="status">
          {found.length > 0 ? (
            <Rows eventId={eventId} view={view} rows={found} />
          ) : (
            <div className="space-y-3 border-y py-5">
              <p className="text-muted-foreground">{t('queue.nobody', { name: term })}</p>
              {onCreate && /^[^\d]{2,}$/u.test(term) && (
                <Button variant="outline" onClick={() => onCreate(term)}>
                  <UserPlus /> {t('walkIn.createNamed', { name: term })}
                </Button>
              )}
            </div>
          )}
        </section>
      ) : (
        <div className="grid items-start gap-8 lg:grid-cols-2 lg:gap-10">
          <Part eventId={eventId} view={view} title={openTitle} rows={open} empty={openEmpty} />
          {done.length > 0 && <Part eventId={eventId} view={view} title={doneTitle} rows={done} />}
        </div>
      )}
    </div>
  );
}

function Part({
  title,
  rows,
  empty,
  ...list
}: {
  eventId: string;
  view: SellerView;
  title: string;
  rows: QueueRow[];
  empty?: string;
}) {
  const { t } = useTranslation('organizer');
  const [all, setAll] = useState(false);
  return (
    <section aria-label={title} className="min-w-0">
      <h2 className="mb-2 flex items-baseline gap-2 text-xl font-extrabold">
        {title}
        <span className="text-base font-semibold tabular-nums text-muted-foreground">
          {rows.length.toLocaleString(dateLocale())}
        </span>
      </h2>
      {rows.length === 0 ? (
        <p className="border-y py-4 text-muted-foreground">{empty}</p>
      ) : (
        <Rows rows={all ? rows : rows.slice(0, SHORT)} {...list} />
      )}
      {!all && rows.length > SHORT && (
        <Button variant="ghost" size="sm" className="mt-1" onClick={() => setAll(true)}>
          {t('queue.all', { count: rows.length })} <ChevronDown />
        </Button>
      )}
    </section>
  );
}

function Rows({ eventId, view, rows }: { eventId: string; view: SellerView; rows: QueueRow[] }) {
  return (
    <LinkList>
      {rows.map(({ vendor, text, trailing }) => (
        <LinkRow
          key={vendor._id}
          to={sellerPath(eventId, vendor._id, view)}
          leading={
            <span
              aria-hidden
              className="flex h-10 min-w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 px-1.5 font-display font-extrabold tabular-nums text-primary dark:bg-primary/20 dark:text-foreground"
            >
              {vendor.sellerNumber ?? '–'}
            </span>
          }
          title={vendor.name ?? '-'}
          text={text}
          trailing={trailing}
        />
      ))}
    </LinkList>
  );
}
