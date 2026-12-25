import { Calendar } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { VendorWithCalculations } from '../../lib/api/types';
import { cn } from '../../lib/utils';
import { HELPER_PERMISSIONS } from '../../shared/constants';
import { Badge } from '../ui/badge';
import { isShiftRight, rightsOf } from './volunteerNames';

/** What a helper does: their rights in the app, then their tasks in the volunteer plan */
export function HelperRoles({
  vendor,
  tasks,
  className,
}: {
  vendor?: VendorWithCalculations;
  tasks?: string[];
  className?: string;
}) {
  const { t } = useTranslation('organizer');
  const rights = vendor ? rightsOf(vendor) : [];
  return (
    <div className={cn('space-y-1 text-xs text-muted-foreground', className)}>
      {rights.length > 0 && (
        <div>
          {rights.length === HELPER_PERMISSIONS.length
            ? t('sellers.allRights')
            : rights
                .map((right) =>
                  vendor && isShiftRight(vendor, right)
                    ? t('sellers.byShift', { right: t(`sellers.roleShort.${right}`) })
                    : t(`sellers.roleShort.${right}`)
                )
                .join(', ')}
        </div>
      )}
      {!!tasks?.length && (
        <ul
          className="flex flex-wrap gap-1 [justify-content:inherit]"
          aria-label={t('sellers.roleTasks')}
        >
          {tasks.map((title) => (
            <li key={title}>
              <Badge variant="outline" title={t('sellers.roleTasks')}>
                <Calendar /> {title}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
