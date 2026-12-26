import { Check, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Id } from '../../lib/api/types';
import { toggleInBasket, useReservationBasket } from '../../lib/reservationBasket';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';

/** Puts an item into the selection to reserve, or takes it out again. */
export function ReserveButton({
  eventId,
  product,
  reserved,
  compact = false,
  explained = false,
  className,
}: {
  eventId: Id<'events'>;
  product: { _id: Id<'products'>; title: string };
  /** Somebody holds it already */
  reserved: boolean;
  /** In a row of the list: only the icon on phones */
  compact?: boolean;
  /** On its own, without the text above the list that says what choosing is for */
  explained?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('reservations');
  const chosen = useReservationBasket(eventId).includes(product._id);

  if (reserved) {
    return (
      <span
        className={cn(
          'flex h-9 items-center justify-center px-2 text-sm font-medium text-muted-foreground',
          className
        )}
      >
        {t('card.reserved')}
      </span>
    );
  }
  const Icon = chosen ? Check : Plus;
  return (
    <Button
      type="button"
      variant={chosen ? 'default' : 'outline'}
      className={className}
      aria-pressed={chosen}
      aria-label={t(chosen ? 'card.removeLabel' : 'card.addLabel', { title: product.title })}
      onClick={() => toggleInBasket(eventId, product._id)}
    >
      <Icon aria-hidden />
      <span className={compact ? 'max-sm:hidden' : undefined}>
        {t(chosen ? 'card.added' : explained ? 'card.addExplained' : 'card.add')}
      </span>
    </Button>
  );
}
