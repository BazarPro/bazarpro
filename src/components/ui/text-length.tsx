import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { TEXT_LIMITS, type TextLimit } from '../../shared/textLimits';

/**
 * "72 von 80 Zeichen" under a field, once the text nears its limit (src/shared/textLimits).
 * Quiet until then: most texts stay far below it.
 */
export function TextLength({
  value,
  limit,
  className,
}: {
  value: string | undefined;
  limit: TextLimit;
  className?: string;
}) {
  const { t } = useTranslation('common');
  const max = TEXT_LIMITS[limit];
  const length = value?.length ?? 0;
  if (length < max * 0.8) return null;
  return (
    <p
      aria-live="polite"
      className={cn(
        'text-right text-xs tabular-nums',
        length >= max ? 'font-medium text-warning-soft-foreground' : 'text-muted-foreground',
        className
      )}
    >
      {t('textLength', { length, max })}
    </p>
  );
}
