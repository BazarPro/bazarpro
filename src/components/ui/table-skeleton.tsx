import { useTranslation } from 'react-i18next';

import { cn } from '../../lib/utils';
import { Skeleton } from './skeleton';
import { TableCell, TableRow } from './table';

/** Rows for a table that is still loading; the table keeps its header. */
export function TableRowsSkeleton({ columns, rows = 5 }: { columns: number; rows?: number }) {
  const { t } = useTranslation();
  return Array.from({ length: rows }, (_, row) => (
    <TableRow key={row} aria-busy="true" className="loading-appear hover:bg-transparent">
      {Array.from({ length: columns }, (_, column) => (
        <TableCell key={column}>
          {row === 0 && column === 0 && <span className="sr-only">{t('actions.loading')}</span>}
          <Skeleton className={cn('h-4', column === 0 ? 'w-3/4' : 'w-1/2')} />
        </TableCell>
      ))}
    </TableRow>
  ));
}
