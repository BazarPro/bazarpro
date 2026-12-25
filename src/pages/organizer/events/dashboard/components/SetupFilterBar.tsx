import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '../../../../../components/ui/button';
import { categoryName } from '../../../../../i18n/categories';
import type { Doc } from '../../../../../lib/api/types';
import type { SetupFilter } from '../../../../../lib/setupCounts';

/** Above the item list: which number of the plan for the set-up (#424) it shows right now. */
export function SetupFilterBar({
  eventId,
  filter,
  categories,
  onClear,
}: {
  eventId: string;
  filter: SetupFilter;
  categories: readonly Doc<'categories'>[] | undefined;
  onClear: () => void;
}) {
  const { t } = useTranslation('organizer');
  const plan = `/events/view/${eventId}/products/setup`;
  const category = categories?.find(({ _id }) => _id === filter.categoryId);
  const parts = [
    t(`setupPlan.counted.${filter.mode}`),
    category && categoryName(category),
    filter.size === undefined
      ? undefined
      : filter.size
        ? t('setupPlan.size', { size: filter.size })
        : t('setupPlan.withoutSize'),
  ];
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2">
      <p className="text-sm font-medium" role="status">
        {parts.filter(Boolean).join(' · ')}
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" asChild>
          <Link to={`${plan}?count=${filter.mode}`}>{t('setupPlan.back')}</Link>
        </Button>
        <Button variant="ghost" size="sm" onClick={onClear}>
          <X className="size-4" aria-hidden />
          {t('setupPlan.clear')}
        </Button>
      </div>
    </div>
  );
}
