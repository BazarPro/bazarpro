import { Gift, PackageOpen, SearchX } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';

const MAX_LISTED_ITEMS = 6;

export type ItemBack = {
  _id: string;
  title: string;
  donationReleased?: boolean;
  missing?: boolean;
};

/** The items that go back, or stay as a donation */
export function ItemsBack({
  name,
  itemsToReturn,
  donations,
}: {
  name: string;
  itemsToReturn: ItemBack[];
  donations: ItemBack[];
}) {
  const { t } = useTranslation('organizer');
  const returnCount = itemsToReturn.length;
  return (
    <>
      {returnCount === 0 ? (
        <p className="text-sm text-muted-foreground">{t('settle.nothingToReturn')}</p>
      ) : (
        <>
          <p className="text-sm">
            <Trans
              i18nKey="settle.goBack"
              ns="organizer"
              count={returnCount}
              values={{ count: returnCount, name }}
              components={{ b: <b /> }}
            />
          </p>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {itemsToReturn.slice(0, MAX_LISTED_ITEMS).map((item) => (
              <li key={item._id} className="flex items-center gap-2">
                {item.missing ? (
                  <SearchX className="h-3.5 w-3.5 shrink-0 text-warning-soft-foreground" />
                ) : (
                  <PackageOpen className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">{item.title}</span>
                {item.missing && (
                  <span className="shrink-0 text-warning-soft-foreground">
                    {t('missing.short')}
                  </span>
                )}
              </li>
            ))}
            {returnCount > MAX_LISTED_ITEMS && (
              <li>{t('settle.more', { count: returnCount - MAX_LISTED_ITEMS })}</li>
            )}
          </ul>
        </>
      )}
      {donations.length > 0 && (
        <div className="mt-3 border-t pt-3" data-testid="settle-donations">
          <p className="text-sm">
            <Trans
              i18nKey="team.settleStay"
              ns="leftovers"
              count={donations.length}
              values={{ count: donations.length }}
              components={{ b: <b /> }}
            />
          </p>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {donations.slice(0, MAX_LISTED_ITEMS).map((item) => (
              <li key={item._id} className="flex items-center gap-2">
                <Gift className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{item.title}</span>
              </li>
            ))}
            {donations.length > MAX_LISTED_ITEMS && (
              <li>{t('settle.more', { count: donations.length - MAX_LISTED_ITEMS })}</li>
            )}
          </ul>
        </div>
      )}
    </>
  );
}
