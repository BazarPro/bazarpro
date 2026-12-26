import { AlertTriangle, HandCoins, Loader2, StickyNote, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '../../../../../components/ui/button';
import { ConfirmDialog } from '../../../../../components/ui/confirm-dialog';
import { ImageWithFallback } from '../../../../../components/ui/image-with-fallback';
import { InfoTip } from '../../../../../components/ui/info-tip';
import { Input } from '../../../../../components/ui/input';
import { Notice } from '../../../../../components/ui/notice';
import { dateLocale } from '../../../../../i18n/format';
import { categoryFieldText } from '../../../../../i18n/categoryFields';
import type { Id } from '../../../../../lib/api/types';
import type { CartEntry, PriceChoice } from '../../../../../lib/checkout';
import { formatItemPrice } from '../../../../../lib/productDisplay';
import { cn, formatPrice } from '../../../../../lib/utils';
import { commissionOf, leastCommissionApplies } from '../../../../../shared/commission';
import type { Desk, ResolvedLine } from './desk';

/** Why an item that is not on sale cannot be sold (#480) */
const PROBLEM_OF_STATUS = {
  announced: 'notAccepted',
  sold: 'sold',
  returned: 'returned',
  donated: 'donated',
  rejected: 'rejected',
} as const;

/** The commission of a direct-sale line; below its full amount the seller's fee cap is reached. */
function DirectCommission({
  full,
  taken = full,
  least,
}: {
  full: number;
  taken?: number;
  /** The least commission per item, not the percentage (#362) */
  least: boolean;
}) {
  const { t } = useTranslation('organizer');
  const capped = taken < full;
  return (
    <span
      className={cn(
        // On a phone it wraps, so it leaves the title its room
        'max-w-28 text-right text-xs tabular-nums sm:max-w-none sm:whitespace-nowrap',
        capped ? 'text-success-soft-foreground' : 'text-muted-foreground'
      )}
      data-testid="checkout-commission"
    >
      {least && !capped ? (
        <span className="inline-flex items-center gap-1">
          <span className="lg:hidden">
            {t('checkout.direct.leastShort', { amount: formatPrice(taken) })}
          </span>
          <span className="max-lg:hidden">
            {t('checkout.direct.commissionLeast', { amount: formatPrice(taken) })}
          </span>
          <InfoTip label={t('checkout.direct.commissionLeast', { amount: formatPrice(taken) })}>
            {t('checkout.direct.leastHint')}
          </InfoTip>
        </span>
      ) : capped && taken === 0 ? (
        t('checkout.direct.capReached')
      ) : (
        t(capped ? 'checkout.direct.commissionCapped' : 'checkout.direct.commission', {
          amount: formatPrice(taken),
        })
      )}
    </span>
  );
}

/** One scanned item: live data (offline: the copy on the device), price choice and its problems. */
export function CartLine({
  useItem,
  linked,
  entry,
  flash,
  directSale,
  commissionPercent,
  commission,
  onChange,
  onRemove,
  onResolved,
  onCallUp,
  returnFocus,
}: {
  /** Looks the item up; stays the same hook while the desk is open */
  useItem: Desk['useItem'];
  /** To the item's page; the items of a training run have none */
  linked: boolean;
  entry: CartEntry;
  /** When it was scanned (again): lights up for a moment */
  flash?: number;
  /** The buyer paid the seller: the desk enters the agreed price, takes the commission */
  directSale: boolean;
  commissionPercent: number;
  /** What the desk takes for it at a direct sale, after the seller's fee cap */
  commission?: number;
  onChange: (change: Partial<CartEntry>) => void;
  onRemove: () => void;
  onResolved: (productId: Id<'products'>, line: ResolvedLine | undefined) => void;
  /** Adds the other items of the reservation that holds this one */
  onCallUp: (reservation: Id<'reservations'>) => void;
  /** With a hand scanner: where the focus goes after a question */
  returnFocus?: () => void;
}) {
  const { t } = useTranslation('organizer');
  const { item, offers, noCopy, waits } = useItem(entry.productId);

  // Held for somebody (#430): sold with their reservation, or on purpose to somebody else
  const held = item?.reservation;
  const pickedUp = !!held && held._id === entry.pickup?.id;
  const released = !!held && held._id === entry.releaseFrom;
  const heldForOther = !!held && !pickedUp && !released && held.until > Date.now();
  const holdProblem = !held
    ? ''
    : held.number === undefined
      ? t('checkout.reservation.pending', {
          time: new Date(held.until).toLocaleTimeString(dateLocale(), {
            hour: '2-digit',
            minute: '2-digit',
          }),
        })
      : t('checkout.reservation.held', { number: held.number, name: held.name });

  // A price agreed with somebody (#474): the desk asks who buys before it takes any money
  const agreed = offers?.find(({ _id }) => _id !== entry.choice && _id !== entry.releaseOffer);
  const releasedOffer = offers?.find(
    ({ _id }) => _id !== entry.choice && _id === entry.releaseOffer
  );
  const agreedPrice = formatPrice(Math.min(agreed?.amount ?? 0, item?.listPrice ?? 0));
  const agreedQuestion =
    agreed &&
    (agreed.code
      ? t('checkout.agreed.question', {
          name: agreed.buyerName,
          price: agreedPrice,
          code: agreed.code,
        })
      : t('checkout.agreed.questionNoCode', { name: agreed.buyerName, price: agreedPrice }));
  const releaseOfferId = releasedOffer?._id;

  const negotiated = Number(entry.negotiatedInput.replace(',', '.'));
  const line = useMemo<ResolvedLine | undefined>(() => {
    const problem = (text: string, outside?: boolean): ResolvedLine => ({
      ok: false,
      problem: text,
      title: item?.title,
      outside,
    });
    if (noCopy) return problem(t('checkout.problem.noOfflineCopy'));
    if (item === undefined) return undefined;
    if (item === null) return problem(t('checkout.problem.otherEvent'));
    if (item.sellerPaidOut) return problem(t('checkout.problem.sellerPaid'), true);
    if (item.status !== 'available') {
      return problem(t(`checkout.problem.${PROBLEM_OF_STATUS[item.status]}`), true);
    }
    if (heldForOther) return problem(holdProblem, true);
    // Not sellable before it is known whether a price is agreed
    if (offers === undefined) return undefined;
    if (agreedQuestion) return problem(agreedQuestion);
    const request = {
      eventProductId: item.eventProductId,
      ...(pickedUp && { reservationId: item.reservation?._id }),
      ...(released && { releaseReservationId: item.reservation?._id }),
      ...(releaseOfferId && { releaseOfferId }),
    };
    const sale = {
      title: item.title,
      productId: entry.productId,
      sellerId: item.sellerId,
      feeCapLeft: item.feeCapLeft,
      commissionPercent: item.commissionPercent,
      minCommission: item.minCommission,
      categoryId: item.categoryId,
    };
    if (entry.choice === 'negotiated') {
      // At a direct sale any price up to the label counts, seller and buyer agreed on it
      const min = directSale ? 0.01 : item.minimumPrice;
      if (min === undefined) return problem(t('checkout.problem.noNegotiation'));
      if (!Number.isFinite(negotiated) || negotiated < min || negotiated > item.listPrice) {
        return problem(
          t('checkout.problem.priceRange', {
            min: formatPrice(min),
            max: formatPrice(item.listPrice),
          })
        );
      }
      const price = Math.round(negotiated * 100) / 100;
      return {
        ok: true,
        price,
        ...sale,
        source: 'negotiated',
        request: { ...request, negotiatedPrice: price },
      };
    }
    if (entry.choice !== 'list') {
      const offer = offers.find((candidate) => candidate._id === entry.choice);
      if (!offer) return problem(t('checkout.problem.offerGone'));
      return {
        ok: true,
        price: Math.min(offer.amount, item.listPrice),
        ...sale,
        source: 'offer',
        request: { ...request, offerId: offer._id },
      };
    }
    return { ok: true, price: item.listPrice, ...sale, source: 'list', request };
  }, [
    item,
    offers,
    entry.choice,
    entry.productId,
    negotiated,
    noCopy,
    directSale,
    heldForOther,
    holdProblem,
    pickedUp,
    released,
    agreedQuestion,
    releaseOfferId,
    t,
  ]);

  useEffect(() => onResolved(entry.productId, line), [entry.productId, line, onResolved]);

  /** Nothing is wrong with the item, there is just something to ask */
  const asksWho = !!agreedQuestion && line?.ok === false && line.problem === agreedQuestion;

  const [expanded, setExpanded] = useState(false);
  const hasOptions =
    !!item && (directSale || (offers?.length ?? 0) > 0 || item.minimumPrice !== undefined);

  const pictureClass = 'size-10 lg:size-14 shrink-0 overflow-hidden rounded-md bg-muted';
  const picture = item && (
    <ImageWithFallback
      storageId={item.image ?? undefined}
      alt=""
      className="h-full w-full object-cover"
    />
  );
  const title = item ? item.title : t('checkout.unknown');

  return (
    <li
      className={cn(
        'relative flex gap-2 p-2 first:rounded-t-xl last:rounded-b-xl lg:gap-3 lg:p-3',
        line && !line.ok && !asksWho && 'bg-destructive/5'
      )}
      data-testid="checkout-line"
    >
      {flash !== undefined && (
        <span
          key={flash}
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-0 animate-scanned rounded-[inherit]',
            line && !line.ok && !asksWho ? 'bg-destructive/25' : 'bg-primary/25'
          )}
        />
      )}
      {linked ? (
        <Link
          to={`/products/view/${entry.productId}`}
          className={cn(pictureClass, 'transition-opacity hover:opacity-80')}
          aria-label={item ? item.title : t('checkout.details')}
        >
          {picture}
        </Link>
      ) : (
        <span className={pictureClass}>{picture}</span>
      )}
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start justify-between gap-2 max-[360px]:flex-wrap">
          <div className="min-w-0">
            {item === undefined && waits ? (
              <p className="text-sm text-muted-foreground">{t('checkout.offline.itemWaits')}</p>
            ) : item === undefined ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {t('checkout.checking')}
              </p>
            ) : (
              <p className="line-clamp-2 break-words font-medium">
                {linked ? (
                  <Link
                    to={`/products/view/${entry.productId}`}
                    className="text-foreground hover:underline"
                  >
                    {title}
                  </Link>
                ) : (
                  title
                )}
              </p>
            )}
            {item && item.attributes.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 lg:block">
                <ul className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  {item.attributes.map((attribute, index) => (
                    <li
                      key={attribute.label}
                      className={cn(
                        '[overflow-wrap:anywhere]',
                        index > 0 && !expanded && 'max-lg:hidden'
                      )}
                    >
                      {categoryFieldText(attribute, 'label') ?? attribute.label}: {attribute.value}
                    </li>
                  ))}
                </ul>
                {item.attributes.length > 1 && (
                  <button
                    type="button"
                    aria-expanded={expanded}
                    className="min-h-7 text-xs font-medium text-primary lg:hidden"
                    onClick={() => setExpanded(!expanded)}
                  >
                    {expanded
                      ? t('checkout.less')
                      : t('checkout.more', { count: item.attributes.length - 1 })}
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {line?.ok && (
              <span className="flex flex-col items-end">
                <span className="whitespace-nowrap font-semibold tabular-nums">
                  {formatPrice(line.price)} €
                </span>
                {directSale && (
                  <DirectCommission
                    full={commissionOf(
                      line.price,
                      line.commissionPercent ?? commissionPercent,
                      line.minCommission
                    )}
                    least={leastCommissionApplies(
                      line.price,
                      line.commissionPercent ?? commissionPercent,
                      line.minCommission
                    )}
                    taken={commission}
                  />
                )}
              </span>
            )}
            {/* Nothing to sell before it is known whether a price is agreed */}
            {!line && item && !waits && (
              <Loader2
                role="status"
                aria-label={t('checkout.checking')}
                className="size-4 animate-spin text-muted-foreground"
              />
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={onRemove}
              aria-label={t('checkout.remove')}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {item?.internalNote && (
          <p className="flex items-start gap-1 text-sm text-warning-soft-foreground">
            <StickyNote className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{item.internalNote}</span>
          </p>
        )}

        {item?.discountPercent ? (
          // The discount as a yellow tag, as on the product page and the cards
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="line-through tabular-nums">{formatItemPrice(item.price)}</span>
            <span className="rounded-md bg-tag px-1.5 py-0.5 font-bold text-tag-foreground">
              −{item.discountPercent} %
            </span>
          </p>
        ) : null}

        {hasOptions && item && !asksWho && (
          <div
            className={cn(
              'flex flex-wrap items-center gap-2 text-sm',
              directSale &&
                entry.choice === 'negotiated' &&
                'max-[380px]:-ml-12 max-[380px]:flex-nowrap'
            )}
          >
            <select
              className="min-w-0 max-w-full rounded-md border bg-background px-2 py-1 max-lg:min-h-10"
              value={entry.choice}
              aria-label={t('checkout.price')}
              onChange={(e) => onChange({ choice: e.target.value as PriceChoice })}
            >
              <option value="list">
                {t('checkout.labelPrice', { price: formatPrice(item.listPrice) })}
              </option>
              {offers?.map((offer) => (
                <option key={offer._id} value={offer._id}>
                  {t('checkout.agreed.option', {
                    name: offer.buyerName,
                    price: formatPrice(Math.min(offer.amount, item.listPrice)),
                  })}
                </option>
              ))}
              {directSale ? (
                <option value="negotiated">{t('checkout.direct.agreed')}</option>
              ) : (
                item.minimumPrice !== undefined && (
                  <option value="negotiated">
                    {t('checkout.negotiated', { min: formatPrice(item.minimumPrice) })}
                  </option>
                )
              )}
            </select>
            {entry.choice === 'negotiated' && (
              <Input
                className="h-10 w-24 shrink-0 max-[380px]:w-20 lg:h-8 lg:w-28"
                inputMode="decimal"
                value={entry.negotiatedInput}
                onChange={(e) => onChange({ negotiatedInput: e.target.value })}
                aria-label={
                  directSale ? t('checkout.direct.agreedPrice') : t('checkout.negotiatedPrice')
                }
                placeholder={t('checkout.price')}
              />
            )}
          </div>
        )}

        {asksWho && item && agreed && (
          <Notice variant="warning" icon={HandCoins} data-testid="checkout-agreed">
            <p className="font-medium">{agreedQuestion}</p>
            <div className="mt-2 flex flex-wrap gap-2 text-foreground">
              <Button
                size="sm"
                onClick={() => {
                  onChange({ choice: agreed._id });
                  returnFocus?.();
                }}
              >
                {t('checkout.agreed.yes', { price: agreedPrice })}
              </Button>
              <ConfirmDialog
                trigger={
                  <Button size="sm" variant="outline">
                    {t('checkout.agreed.no')}
                  </Button>
                }
                title={t('checkout.agreed.sellAnywayTitle')}
                description={t('checkout.agreed.sellAnywayText', {
                  title: item.title,
                  name: agreed.buyerName,
                  price: agreedPrice,
                })}
                confirmLabel={t('checkout.reservation.sellAnyway')}
                destructive
                onConfirm={() =>
                  onChange({
                    releaseOffer: agreed._id,
                    ...(entry.choice !== 'negotiated' && { choice: 'list' as const }),
                  })
                }
                onCloseAutoFocus={(event) => {
                  if (!returnFocus) return;
                  event.preventDefault();
                  returnFocus();
                }}
              />
            </div>
          </Notice>
        )}
        {line && !line.ok && !asksWho && (
          <p className="flex items-center gap-1 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {line.problem}
          </p>
        )}
        {heldForOther && line && !line.ok && item.status === 'available' && (
          <div className="flex flex-wrap gap-2 pt-1">
            {held.number !== undefined && (
              <Button size="sm" onClick={() => onCallUp(held._id)}>
                {t('checkout.reservation.callUpNumber', { number: held.number })}
              </Button>
            )}
            <ConfirmDialog
              trigger={
                <Button size="sm" variant="outline">
                  {t('checkout.reservation.sellAnyway')}
                </Button>
              }
              title={t('checkout.reservation.sellAnywayTitle')}
              description={t(
                held.number === undefined
                  ? 'checkout.reservation.sellAnywayPending'
                  : 'checkout.reservation.sellAnywayText',
                { title: item.title, name: held.name }
              )}
              confirmLabel={t('checkout.reservation.sellAnyway')}
              destructive
              onConfirm={() => onChange({ releaseFrom: held._id })}
              onCloseAutoFocus={(event) => {
                if (!returnFocus) return;
                event.preventDefault();
                returnFocus();
              }}
            />
          </div>
        )}
        {released && line?.ok && (
          <p className="text-sm text-warning-soft-foreground">
            {t('checkout.reservation.released', { name: held.name })}
          </p>
        )}
        {releasedOffer && line?.ok && (
          <p className="text-sm text-warning-soft-foreground">
            {t('checkout.agreed.released', { name: releasedOffer.buyerName })}
          </p>
        )}
      </div>
    </li>
  );
}
