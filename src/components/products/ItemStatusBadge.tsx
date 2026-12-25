import { getEventProductStatusTitle, isItemStatus } from '../../lib/eventProductStatus';
import { cn } from '../../lib/utils';
import type { ItemStatus } from '../../shared/constants';

const TONE: Record<ItemStatus, string> = {
  announced: 'bg-muted-foreground/50',
  available: 'bg-success',
  reserved: 'bg-tag',
  sold: 'bg-foreground',
  returned: 'bg-warning-soft-foreground',
  rejected: 'bg-destructive',
  donated: 'bg-primary',
};

/**
 * Where an item is, for its seller and the team: a coloured dot and the word. The words are
 * the same everywhere (records.json, `status`); nothing for a status it does not know.
 */
export function ItemStatusBadge({ status, className }: { status?: string; className?: string }) {
  if (!isItemStatus(status)) return null;
  return (
    <span
      data-testid="item-status"
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-foreground',
        className
      )}
    >
      <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', TONE[status])} />
      {getEventProductStatusTitle(status)}
    </span>
  );
}
