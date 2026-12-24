import { useTranslation } from 'react-i18next';
import type { CsvTable } from '../../lib/csvImport';
import { NativeSelect } from '../ui/native-select';

/** What each column of an imported file means, with its first value as an example. */
export function ColumnMapping<Target extends string>({
  table,
  targets,
  options,
  onChange,
}: {
  table: CsvTable;
  targets: Target[];
  options: { value: Target; label: string }[];
  onChange: (column: number, target: Target) => void;
}) {
  const { t } = useTranslation('organizer');
  // The first row may have a gap where others have not
  const example = (column: number) =>
    table.rows.find((row) => row[column]?.trim())?.[column].trim() ?? '';
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left">
          <tr>
            <th className="px-3 py-2 font-medium">{t('walkIn.import.column')}</th>
            {/* On phones the example goes under the column name */}
            <th className="hidden px-3 py-2 font-medium sm:table-cell">
              {t('walkIn.import.example')}
            </th>
            <th className="px-3 py-2 font-medium">{t('walkIn.import.meaning')}</th>
          </tr>
        </thead>
        <tbody>
          {table.header.map((name, column) => (
            <tr key={column} className="border-t">
              <td className="px-3 py-2">
                {name || `#${column + 1}`}
                <span className="block max-w-[10rem] truncate text-xs text-muted-foreground sm:hidden">
                  {example(column)}
                </span>
              </td>
              <td className="hidden max-w-[14rem] truncate px-3 py-2 text-muted-foreground sm:table-cell">
                {example(column)}
              </td>
              <td className="w-1/2 px-3 py-1 sm:w-auto">
                <NativeSelect
                  aria-label={name || `#${column + 1}`}
                  value={targets[column]}
                  onChange={(e) => onChange(column, e.target.value as Target)}
                >
                  {options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </NativeSelect>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
